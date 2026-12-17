// What the tests of the print budget share: a data set, a report in two sections, the context of
// a render, and the check of a ReportTooLargeError.
import assert from "node:assert/strict";
import {
  ReportTooLargeError,
  resolveLocale,
  type Block,
  type BudgetSetting,
  type Table,
} from "../../src/engine/index.ts";

/** A data set of `rows` rows and two columns. */
export const table = (rows: number): Table => ({
  columns: ["service", "uptime"],
  rows: Array.from({ length: rows }, (_, i) => [`Service ${String(i)}`, 99 + i / 1000]),
});

export const SERVICES = table(10);

export const context = (data: Table = SERVICES) => ({
  locale: resolveLocale({ tag: "en-GB" }),
  data: (name: string) => new Map([["services", data]]).get(name),
});

export const report = (...blocks: Block[]) => ({
  report: {
    schemaVersion: 1 as const,
    sections: [{ blocks: [{ type: "heading", text: "Report" } as Block] }, { blocks }],
  },
});

/** Fails unless `run` rejects with a ReportTooLargeError of these fields. */
export async function over(
  run: Promise<unknown>,
  expected: { setting: BudgetSetting; limit: number; counted: number; path?: string },
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof ReportTooLargeError, String(error));
    assert.equal(error.code, "report-too-large");
    const { setting, limit, counted, path } = error;
    assert.deepEqual({ setting, limit, counted, path }, { path: "", ...expected });
    return true;
  });
}
