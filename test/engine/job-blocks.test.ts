// Blocks render on the main thread, one at a time (templates/document.ts): a report of many slow
// blocks stops at the render's time limit at the next block, in a section and in a column.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  resolveLocale,
  runJob,
  type ColumnsBlock,
  type Report,
  type Table,
  type TableBlock,
} from "../../src/engine/index.ts";
import { renderDocument } from "../../src/engine/templates/document.ts";
import { timesOut } from "./job-timeout.ts";

suite("slow blocks", () => {
  // 50,000 rows that every table sorts again: each block takes tens of milliseconds on a laptop,
  // the 400 blocks together far longer than the limit and its margin
  const rows: Table = {
    columns: ["service", "value"],
    rows: Array.from({ length: 50_000 }, (_, i) => [`S${String((i * 7919) % 50_000)}`, i]),
  };
  const table: TableBlock = {
    type: "table",
    data: "rows",
    sort: [{ column: "service" }, { column: "value", order: "descending" }],
    limit: 1,
  };
  const context = { locale: resolveLocale(), data: () => rows };
  /**
   * Renders `report` and expects it to end at the limit. The time counts from the start: blocks
   * that held the thread would do all their work before the render returns its promise.
   */
  async function endsInTime(report: Report): Promise<void> {
    const started = performance.now();
    const job = runJob((job) => renderDocument({ report }, context, { job }), { timeoutMs: 300 });
    await timesOut(job, "blocks", 300);
    assert.ok(performance.now() - started < 300 + 2_000, "the blocks ended late");
  }

  test("end at the job's limit, at the next block of a section", async () => {
    const blocks = Array.from({ length: 400 }, () => table);
    await endsInTime({ schemaVersion: 1, sections: [{ blocks }] });
  });

  test("end at the job's limit, at the next block of a column", async () => {
    const column = { blocks: Array.from({ length: 200 }, () => table) };
    const columns: ColumnsBlock = { type: "columns", columns: [column, column] };
    await endsInTime({ schemaVersion: 1, sections: [{ blocks: [columns] }] });
  });
});
