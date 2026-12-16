// Helpers for the validation tests: documents to send and the errors that come back.
import assert from "node:assert/strict";
import type { SchemaError } from "../../src/engine/schema/errors.ts";

/** The errors of a document that must fail. */
export function errors(result: { valid: boolean; errors?: SchemaError[] }): SchemaError[] {
  assert.equal(result.valid, false);
  return result.errors ?? [];
}

export const brief = (list: SchemaError[]) => list.map(({ path, code }) => `${path} ${code}`);

export const report = (...blocks: unknown[]) => ({ schemaVersion: 1, sections: [{ blocks }] });
export const tokens = (tree: unknown) => ({ schemaVersion: 1, tokens: tree });
