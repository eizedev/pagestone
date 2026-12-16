// The checks of a request's data sets beyond its schema, which need the whole request: each data
// set has a name of its own and declares each column once, and every data set a block names is in
// the request. They run after the schema passed. A message names fields, never a value.
import type { SchemaError } from "./errors.ts";
import type { RenderRequest } from "./types.ts";

function error(path: string, code: string, message: string, hint: string): SchemaError {
  return { path, schemaPath: "", code, message, hint };
}

/** The data sets' names and columns, each once. */
function duplicates(request: RenderRequest): SchemaError[] {
  const errors: SchemaError[] = [];
  const names = new Set<string>();
  request.data?.forEach(({ name, columns }, index) => {
    const at = `/data/${String(index)}`;
    if (names.has(name)) {
      errors.push(
        error(
          `${at}/name`,
          "duplicateName",
          "Is the name of an earlier data set.",
          "Give each data set a name of its own.",
        ),
      );
    }
    names.add(name);
    const seen = new Set<string>();
    columns?.forEach(({ column }, position) => {
      if (seen.has(column)) {
        errors.push(
          error(
            `${at}/columns/${String(position)}/column`,
            "duplicateColumn",
            "Names a column an earlier entry names.",
            "Declare each column's type once.",
          ),
        );
      }
      seen.add(column);
    });
  });
  return errors;
}

/** One error per block that names a data set the request does not have. */
function missing(request: RenderRequest): SchemaError[] {
  const names = new Set(request.data?.map(({ name }) => name));
  const errors: SchemaError[] = [];
  request.report.sections.forEach(({ blocks }, section) => {
    blocks.forEach((block, index) => {
      // every block that shows a data set names it in `data`
      if (!("data" in block) || names.has(block.data)) return;
      errors.push(
        error(
          `/report/sections/${String(section)}/blocks/${String(index)}/data`,
          "block-data-missing",
          "Names a data set the request does not have.",
          "Add the data set to the request's data, or name one it has.",
        ),
      );
    });
  });
  return errors;
}

/** The errors of a request that passed its schema, beyond the schema, about its data sets. */
export function dataErrors(request: RenderRequest): SchemaError[] {
  return [...duplicates(request), ...missing(request)];
}
