// Errors hold no data: for every error code, a value and a column name from the data appear neither
// in the message nor in any property of the error. Messages reach logs and answers, and the data can
// be customer data.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCsvReader,
  createJsonReader,
  csvReader,
  DataError,
  jsonReader,
  readDataSets,
  type DataErrorCode,
} from "../../../src/engine/index.ts";

const SECRET = "Secret7f3a";
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const asOptions = (json: string): object => JSON.parse(json) as object;

/** For every code (the type fails when one is missing), inputs that end in that code. */
const CASES: Record<DataErrorCode, (() => unknown)[]> = {
  "data-too-large": [() => createCsvReader({ bytes: 8 }).read(`${SECRET}\n${SECRET}\n`)],
  "data-too-many-rows": [
    () => createCsvReader({ rows: 1 }).read(`${SECRET}\n${SECRET}\n${SECRET}\n`),
    () => createJsonReader({ rows: 1 }).read(`[{"${SECRET}":"${SECRET}"},{"a":1}]`),
  ],
  "data-too-many-columns": [
    () => createCsvReader({ columns: 1 }).read(`${SECRET},${SECRET}x\n`),
    () => createJsonReader({ columns: 1 }).read(`[{"${SECRET}":1,"${SECRET}x":2}]`),
  ],
  "data-too-many-cells": [() => createCsvReader({ cells: 1 }).read(`${SECRET},b\n${SECRET},2\n`)],
  "data-encoding": [() => csvReader.read(new Uint8Array([...bytes(SECRET), 0xfc]))],
  "data-syntax": [
    () => csvReader.read(`a\n"${SECRET}`),
    () => csvReader.read(`a\n"${SECRET}"${SECRET}\n`),
    () => csvReader.read(`a\n${SECRET}"\n`),
    () => jsonReader.read(`[{"a":"${SECRET}" "b":1}]`),
    () => jsonReader.read(`[{"a":${SECRET}}]`),
  ],
  "data-shape": [
    () => csvReader.read(`${SECRET},b\n${SECRET}\n`),
    () => jsonReader.read(`[{"${SECRET}":{"${SECRET}":"${SECRET}"}}]`),
    () => jsonReader.read(`{"${SECRET}":[]}`),
  ],
  "data-header": [
    () => csvReader.read(`${SECRET},${SECRET}\n1,2\n`),
    () => csvReader.read(`${SECRET},\n`),
  ],
  "data-value": [
    () => csvReader.read(`${SECRET}\n${SECRET}\n`, { types: { [SECRET]: "number" } }),
    () => csvReader.read(`${SECRET}\n${SECRET}\n`, { types: { [SECRET]: "datetime" } }),
    () => jsonReader.read(`[{"${SECRET}":"${SECRET}"}]`, { types: { [SECRET]: "date" } }),
  ],
  "data-value-missing": [
    () => csvReader.read(`${SECRET},b\n,${SECRET}\n`, { required: [SECRET] }),
    () => jsonReader.read(`[{"${SECRET}":null,"b":"${SECRET}"}]`, { required: [SECRET] }),
  ],
  "data-too-few-rows": [
    () =>
      readDataSets([{ name: "a", format: "csv", minRows: 2, content: `${SECRET}\n${SECRET}\n` }], {
        timeZone: "UTC",
      }),
  ],
  "data-option": [
    () => csvReader.read(`${SECRET}\n`, asOptions(`{"delimiter":"${SECRET}"}`)),
    () => csvReader.read(`${SECRET}\n`, { timeZone: SECRET }),
    () => csvReader.read(`${SECRET}\n`, asOptions(`{"decimal":"${SECRET}"}`)),
    () => csvReader.read(`${SECRET}\n`, asOptions(`{"header":"${SECRET}"}`)),
    () =>
      jsonReader.read(
        `[{"${SECRET}":"${SECRET}"}]`,
        asOptions(`{"types":{"${SECRET}":"${SECRET}"}}`),
      ),
    () => jsonReader.read("[]", asOptions(`"${SECRET}"`)),
    () =>
      readDataSets(
        [{ name: "a", format: "csv", content: "x\n", types: [{ column: SECRET, type: "date" }] }],
        { timeZone: "UTC" },
      ),
  ],
  "data-content": [
    () => readDataSets([{ name: "a", format: "csv" }], { timeZone: "UTC" }),
    () =>
      readDataSets([{ name: "a", format: "csv", content: SECRET }], {
        timeZone: "UTC",
        contents: new Map([["a", SECRET]]),
      }),
    () => readDataSets([], { timeZone: "UTC", contents: new Map([["a", SECRET]]) }),
  ],
};

test("no error code carries a value or a column name from the data", () => {
  for (const [code, runs] of Object.entries(CASES)) {
    for (const run of runs) {
      assert.throws(run, (error: unknown) => {
        assert.ok(error instanceof DataError, `${code}: a DataError`);
        assert.equal(error.code, code);
        assert.equal(error.cause, undefined, `${code}: no cause`);
        const seen = [
          error.message,
          String(error.stack),
          JSON.stringify(Object.fromEntries(Object.entries(error))),
        ];
        for (const text of seen) assert.ok(!text.includes(SECRET), `${code}: ${text}`);
        return true;
      });
    }
  }
});
