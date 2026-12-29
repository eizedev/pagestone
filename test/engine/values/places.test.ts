// Every free text of the report schema is one a named value can stand in, or stands here with the
// reason why not, so a new text field of a block cannot be left out unseen. Fields of the report and
// its sections, and texts with a pattern, are outside this test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOCK_RULES } from "../../../src/engine/schema/blocks/index.ts";
import type { Block, DecimalValue, Report } from "../../../src/engine/schema/types.ts";
import { inReport } from "../../../src/engine/values/texts.ts";
import { textBlocks } from "./request.ts";

/** Texts that take no value: the names of columns, and the source of a diagram and a drawing. */
const NO_VALUE: readonly string[] = [
  ...["chart/category", "chart/series/*/column", "chart/value", "chart/x", "chart/y"],
  ...["table/columns/*/column", "table/sort/*/column", "table/total/columns/*"],
  ...["diagram/content", "svg/content"],
];

type Node = Record<string, unknown>;

const typeOf = (block: Node) =>
  (block as { properties: { type: { const: string } } }).properties.type.const;

/** The paths of the texts below a schema that is no list of fixed words and no name with a pattern. */
function freeTexts(node: Node, at: string): string[] {
  const { properties, items, anyOf, patternProperties, additionalProperties } = node as Record<
    string,
    Node | undefined
  >;
  const below = [
    ...Object.entries(properties ?? {}).map(([name, value]) => [value, `${at}/${name}`]),
    ...(items ? [[items, `${at}/*`]] : []),
    ...Object.values(anyOf ?? {}).map((form) => [form, at]),
    ...Object.values(patternProperties ?? {}).map((value) => [value, `${at}/*`]),
    ...(typeof additionalProperties === "object" ? [[additionalProperties, `${at}/*`]] : []),
  ] as [Node, string][];
  const own = node["type"] === "string" && !node["enum"] && !node["pattern"] ? [at] : [];
  return [...own, ...below.flatMap(([value, path]) => freeTexts(value, path))];
}

/** The places in every block type the walk fills, by type, such as `kpi/target/label`. */
function filledPlaces(): Set<string> {
  const blocks = textBlocks("{{x}}") as Block[];
  const places = new Set<string>();
  const seen = <T>(value: T, at: string): T => {
    const [, , , , index, ...path] = at.split("/");
    const names = path.map((name) => (/^\d+$/.test(name) ? "*" : name));
    places.add([blocks[Number(index)]?.type, ...names].join("/"));
    return value;
  };
  const figure = (value: DecimalValue, at: string) => ({ value: seen(value, at) });
  const report: Report = { schemaVersion: 1, sections: [{ blocks }] };
  inReport(report, { text: seen, formatted: seen, content: seen, figure });
  return places;
}

test("each free text of a block takes a value, or stands above with those that take none", () => {
  const filled = filledPlaces();
  const left = BLOCK_RULES.map(({ then }) => then as unknown as Node)
    .flatMap((block) => freeTexts(block, typeOf(block)))
    // a choice of texts is given to the walk as one
    .map((place) => place.replace("content/texts/*", "content"))
    .filter((place) => !filled.has(place));
  assert.deepEqual([...new Set(left)].sort(), [...NO_VALUE].sort());
});
