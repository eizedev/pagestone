// The checks of a request's data sets beyond its schema, which need the whole request: each data
// set has a name of its own and declares each column once, and every data set a block names is in
// the request. They run after the schema passed. A message names fields, never a value; the data
// set and the column only with the setting render.namesInProblems (problem-names.ts).
import { namesSuffix } from "../problem-names.ts";
import type { StoredReports } from "../reports/stored.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";
import type { SchemaError } from "./errors.ts";
import type { Block, ContentBlock, RenderRequest, TokenDocument } from "./types.ts";

/** How a request is checked: whether a problem names its data set and column, as renderPdf's does. */
export interface ValidateOptions {
  readonly namesInProblems?: boolean;
  /** Set by the check of a request that names its report, for the hints (values/check.ts). */
  readonly onServer?: boolean;
  /** The operator's reports a request may name, as loadSettings reads them from reports.dir. */
  readonly reports?: StoredReports;
  /** The files of reports.dir that are no reports, whose names fail with what is wrong in them. */
  readonly broken?: readonly BrokenEntry[];
  /** The operator's design, over which the request's prints: the page has to have room with both. */
  readonly design?: TokenDocument;
}

/** The names an error is about, as the end of its message, when the options let it name them. */
type Named = (columns: readonly string[], dataSet: string) => string;

function error(path: string, code: string, message: string, hint: string): SchemaError {
  return { path, schemaPath: "", code, message, hint };
}

/** The data sets' names and columns, each once. */
function duplicates(request: RenderRequest, named: Named): SchemaError[] {
  const errors: SchemaError[] = [];
  const names = new Set<string>();
  request.data?.forEach(({ name, types }, index) => {
    const at = `/data/${String(index)}`;
    if (names.has(name)) {
      errors.push(
        error(
          `${at}/name`,
          "duplicateName",
          `Is the name of an earlier data set.${named([], name)}`,
          "Give each data set a name of its own.",
        ),
      );
    }
    names.add(name);
    const seen = new Set<string>();
    types?.forEach(({ column }, position) => {
      if (seen.has(column)) {
        errors.push(
          error(
            `${at}/types/${String(position)}/column`,
            "duplicateColumn",
            `Names a column an earlier entry names.${named([column], name)}`,
            "Declare each column's type once.",
          ),
        );
      }
      seen.add(column);
    });
  });
  return errors;
}

/** Each block of the report with its path, the blocks in the columns of a columns block too. */
function* blocksOf(request: RenderRequest): Generator<[Block | ContentBlock, string]> {
  for (const [section, { blocks }] of request.report.sections.entries()) {
    for (const [index, block] of blocks.entries()) {
      const at = `/report/sections/${String(section)}/blocks/${String(index)}`;
      yield [block, at];
      if (block.type !== "columns") continue;
      for (const [column, { blocks: inner }] of block.columns.entries()) {
        for (const [row, nested] of inner.entries()) {
          yield [nested, `${at}/columns/${String(column)}/blocks/${String(row)}`];
        }
      }
    }
  }
}

/** One error per block that names a data set the request does not have. */
function missing(request: RenderRequest, named: Named, source: string): SchemaError[] {
  const names = new Set(request.data?.map(({ name }) => name));
  const errors: SchemaError[] = [];
  for (const [block, at] of blocksOf(request)) {
    // every block that shows a data set names it in `data`
    if (!("data" in block) || names.has(block.data)) continue;
    errors.push(
      error(
        `${at}/data`,
        "block-data-missing",
        `Names a data set the ${source} does not have.${named([], block.data)}`,
        `Add the data set to the ${source}'s data, or name one it has.`,
      ),
    );
  }
  return errors;
}

/** The errors of a request, or of a description, that passed its schema, about its data sets. */
export function dataErrors(
  request: RenderRequest,
  options: ValidateOptions = {},
  source: "request" | "description" = "request",
): SchemaError[] {
  const named: Named = (columns, dataSet) => namesSuffix(options.namesInProblems, columns, dataSet);
  return [...duplicates(request, named), ...missing(request, named, source)];
}
