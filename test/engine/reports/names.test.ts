// The names a problem of a report on the server may name: every field of the schema that holds a
// column's name is among those reports/folder.ts collects, so a new one cannot be forgotten.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sealed } from "../../../src/engine/reports/description.ts";
import { isColumnName } from "../../../src/engine/schema/blocks/values.ts";
import { DESCRIPTION_SCHEMA } from "../../../src/engine/schema/schemas.ts";
import { reportSchema } from "../../../src/engine/schema/report.ts";

interface Field {
  readonly key: string;
  /** The type of the block the field is of, if it is a block's own. */
  readonly type: string | undefined;
  readonly list: boolean;
}

/** Every field in `node` that holds a column's name, or a list of them. */
function columnFields(node: unknown, seen = new Set<unknown>()): Field[] {
  if (typeof node !== "object" || node === null || seen.has(node)) return [];
  seen.add(node);
  const { properties = {} } = node as { properties?: Record<string, object> };
  const { const: type } = (properties["type"] ?? {}) as { const?: string };
  const own = Object.entries(properties).flatMap(([key, field]) => {
    const { items } = field as { items?: object };
    const list = items !== undefined && isColumnName(items);
    return list || isColumnName(field) ? [{ key, type, list }] : [];
  });
  return [...own, ...Object.values(node).flatMap((inner) => columnFields(inner, seen))];
}

test("collects the name in every field of the schema that holds a column's name", () => {
  const fields = [reportSchema, DESCRIPTION_SCHEMA].flatMap((schema) => columnFields(schema));
  const keys = new Set(fields.map(({ key }) => key));
  // the walk finds the fields: a list of them, a chart's own and those of the data sets
  for (const key of ["column", "columns", "category", "value", "x", "y"]) assert.ok(keys.has(key));
  for (const { key, type, list } of fields) {
    const node = { ...(type && { type }), [key]: list ? ["probe"] : "probe" };
    assert.ok(sealed(node).has("probe"), `${type ?? "a part"}: ${key}`);
  }
});
