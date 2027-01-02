// The one list of the places in a report that take named values, by block type: every text a report
// prints from its description, the value and the target of a key figure, and a chart's target.
// Checking a report's placeholders and filling them both walk it, so what is checked is what is
// filled.
//
// Not among them: the source of a diagram, where Mermaid reads `{{text}}` as a shape, and a drawing,
// which are source and not text; names, such as a data set's or a column's; and the data itself.
import type { DateFormatSpec, NumberFormatSpec } from "../locale/format.ts";
import type {
  Block,
  ChartBlock,
  ContentBlock,
  DecimalValue,
  KeyValuePair,
  KpiBlock,
  LineItemsBlock,
  PivotBlock,
  Report,
  TableBlock,
  TextBlock,
} from "../schema/types.ts";
import { isPlainObject } from "../util/plain-object.ts";

/** A text block's text, or the texts a named value picks one of. */
type TextContent = TextBlock["content"];

/** A key figure's value or a target, and the format its named value declares. */
interface Figure {
  readonly value: DecimalValue;
  readonly number?: NumberFormatSpec | undefined;
}

/** What to put in each kind of place; `at` is the place in the report, as a JSON Pointer. */
export interface Fill {
  /** A text that prints as it is, such as a title. */
  readonly text: (text: string, at: string) => string;
  /** The value or the target of a key figure, or the target of a chart, which stays a number. */
  readonly figure: (value: DecimalValue, at: string) => Figure;
  /** The value of a pair with a format of its own, which reads the value as it was sent. */
  readonly formatted: (
    value: string,
    at: string,
    format: { number?: NumberFormatSpec; date?: DateFormatSpec },
  ) => string | number;
  /** The Markdown or HTML of a text block. */
  readonly content: (content: TextContent, at: string) => TextContent;
}

/** `object` with the texts in its fields `keys` filled; a field that is no text stays. */
function inFields<T extends object>(
  object: T,
  keys: readonly (keyof T & string)[],
  at: string,
  fill: Fill,
): T {
  const filled = { ...object };
  for (const key of keys) {
    const text = object[key];
    if (typeof text === "string") filled[key] = fill.text(text, `${at}/${key}`) as T[typeof key];
  }
  return filled;
}

/** The labels of a block, every field of them a text. */
const inLabels = <T extends object>(labels: T, at: string, fill: Fill): T =>
  inFields(labels, Object.keys(labels) as (keyof T & string)[], at, fill);

/** Each item of a list with its own place. */
const each = <T>(items: readonly T[], at: string, work: (item: T, at: string) => T): T[] =>
  items.map((item, index) => work(item, `${at}/${String(index)}`));

function inPair(pair: KeyValuePair, at: string, fill: Fill): KeyValuePair {
  const { value, number, date } = pair;
  if (typeof value !== "string" || (number === undefined && date === undefined)) {
    return inFields(pair, ["label", "value"], at, fill);
  }
  return {
    ...inFields(pair, ["label"], at, fill),
    value: fill.formatted(value, `${at}/value`, pair),
  };
}

/**
 * A key figure. Its own format wins, then the one its value declares, then its target's: the
 * value, the target and the deviation print in one format.
 */
function inKpi(block: KpiBlock, at: string, fill: Fill): KpiBlock {
  const value = fill.figure(block.value, `${at}/value`);
  const target = block.target && fill.figure(block.target.value, `${at}/target/value`);
  const number = block.number ?? value.number ?? target?.number;
  return {
    ...inFields(block, ["label"], at, fill),
    value: value.value,
    ...(number && { number }),
    ...(block.target &&
      target && {
        target: { ...inFields(block.target, ["label"], `${at}/target`, fill), value: target.value },
      }),
  };
}

function inTable(block: TableBlock, at: string, fill: Fill): TableBlock {
  const { columns, total } = block;
  return {
    ...block,
    ...(columns && {
      columns: each(columns, `${at}/columns`, (column, place) =>
        inFields(column, ["label"], place, fill),
      ),
    }),
    ...(total && { total: inFields(total, ["label"], `${at}/total`, fill) }),
  };
}

/**
 * A pivot's own labels, and in its view the labels of the values and of the fields: the texts of a
 * view that print. The view is not checked yet (blocks/pivot/view.ts), so nothing is taken for given.
 */
function inPivot(block: PivotBlock, at: string, fill: Fill): PivotBlock {
  const { labels, view } = block;
  const { values, fieldLabels } = view;
  return {
    ...block,
    ...(labels && { labels: inLabels(labels, `${at}/labels`, fill) }),
    view: {
      ...view,
      ...(Array.isArray(values) && {
        values: each(values as unknown[], `${at}/view/values`, (value, place) =>
          isPlainObject(value) ? inFields(value, ["label"], place, fill) : value,
        ),
      }),
      ...(isPlainObject(fieldLabels) && {
        fieldLabels: inLabels(fieldLabels, `${at}/view/fieldLabels`, fill),
      }),
    },
  };
}

function inLineItems(block: LineItemsBlock, at: string, fill: Fill): LineItemsBlock {
  return {
    ...block,
    labels: inLabels(block.labels, `${at}/labels`, fill),
    items: each(block.items, `${at}/items`, (item, place) =>
      inFields(item, ["description", "unit"], place, fill),
    ),
  };
}

/** A chart. Its own number format wins over the one its target's value declares, as in a key figure. */
function inChart(block: ChartBlock, at: string, fill: Fill): ChartBlock {
  const { series, target, valueAxis, categoryAxis } = block;
  const figure = target && fill.figure(target.value, `${at}/target/value`);
  const number = block.number ?? figure?.number;
  return {
    ...inFields(block, ["title", "label"], at, fill),
    ...(series && {
      series: each(series, `${at}/series`, (one, place) => inFields(one, ["label"], place, fill)),
    }),
    ...(number && { number }),
    ...(target &&
      figure && {
        target: { ...inFields(target, ["label"], `${at}/target`, fill), value: figure.value },
      }),
    ...(valueAxis && { valueAxis: inFields(valueAxis, ["title"], `${at}/valueAxis`, fill) }),
    ...(categoryAxis && {
      categoryAxis: inFields(categoryAxis, ["title"], `${at}/categoryAxis`, fill),
    }),
  };
}

type Walkers = {
  [T in Block["type"]]: (
    block: Extract<Block, { type: T }>,
    at: string,
    fill: Fill,
  ) => Extract<Block, { type: T }>;
};

/** Every type is named, so a new block type cannot leave its texts out unseen. */
const WALKERS: Walkers = {
  heading: (block, at, fill) => inFields(block, ["text"], at, fill),
  text: (block, at, fill) => ({ ...block, content: fill.content(block.content, `${at}/content`) }),
  kpi: inKpi,
  table: inTable,
  pivot: inPivot,
  image: (block, at, fill) => inFields(block, ["alt"], at, fill),
  svg: (block, at, fill) => inFields(block, ["alt"], at, fill),
  address: (block, at, fill) => ({
    ...inFields(block, ["label"], at, fill),
    lines: each(block.lines, `${at}/lines`, fill.text),
  }),
  keyvalue: (block, at, fill) => ({
    ...block,
    items: each(block.items, `${at}/items`, (pair, place) => inPair(pair, place, fill)),
  }),
  lineitems: inLineItems,
  diagram: (block) => block,
  chart: inChart,
  columns: (block, at, fill) => ({
    ...block,
    columns: each(block.columns, `${at}/columns`, (column, place) => ({
      ...column,
      blocks: each(column.blocks, `${place}/blocks`, (inner, spot) => inBlock(inner, spot, fill)),
    })),
  }),
  pagebreak: (block) => block,
  cover: (block, at, fill) => ({
    ...inFields(block, ["title", "subtitle"], at, fill),
    ...(block.details && {
      details: each(block.details, `${at}/details`, (pair, place) => inPair(pair, place, fill)),
    }),
    ...(block.logo && { logo: inFields(block.logo, ["alt"], `${at}/logo`, fill) }),
  }),
};

function inBlock<T extends Block | ContentBlock>(block: T, at: string, fill: Fill): T {
  const walk = WALKERS[block.type] as (block: Block, at: string, fill: Fill) => Block;
  return walk(block, at, fill) as T;
}

/** A copy of `report`, which passed its schema, with every place that takes values filled. */
export function inReport(report: Report, fill: Fill): Report {
  return {
    ...inFields(report, ["title"], "", fill),
    sections: each(report.sections, "/sections", (section, at) => ({
      ...inFields(section, ["title"], at, fill),
      blocks: each(section.blocks, `${at}/blocks`, (block, place) => inBlock(block, place, fill)),
    })),
  };
}
