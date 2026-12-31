// What becomes of a render_report's PDF whose caller left before it got the link
// (src/server/mcp/service.ts): it is removed at once, or the log says why it is still there.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { httpService } from "../../src/server/mcp/service.ts";
import { invoice, linesOf, started, type Started } from "./helpers.ts";

/**
 * Renders the invoice for a caller that leaves once its PDF is kept, before it gets the link:
 * `before` runs between the two. The log's lines about the job's removal, and its id.
 */
async function leftBeforeTheLink(running: Started, before: () => void) {
  const { routes } = running;
  const leaving = new AbortController();
  const keep = routes.jobs.keep.bind(routes.jobs);
  routes.jobs.keep = async (...args) => {
    const record = await keep(...args);
    before();
    leaving.abort(new Error("The caller went away."));
    return record;
  };
  let jobId = "";
  const service = httpService(routes, {
    owner: "anyone",
    reports: {
      owner: "anyone",
      scopes: new Set(["render"]),
      byToken: false,
      onLeft: () => undefined,
      onOver: () => undefined,
    },
    caller: "anyone",
    origin: running.server.url,
    signal: leaving.signal,
    during: (work) => work(),
    failed: () => undefined,
    reached: (id) => (jobId = id),
    named: () => undefined,
    warned: () => undefined,
  });
  const answer = await service.render(invoice(), new AbortController().signal);
  assert.ok("problem" in answer, "nobody gets the link");
  return { jobId, lines: linesOf(running).filter((line) => line.event === "job_not_removed") };
}

test("removes the PDF of a caller that left before its link, without a line", async () => {
  const parent = mkdtempSync(join(tmpdir(), "pagestone-test-"));
  const dir = join(parent, "jobs");
  const running = await started({ PAGESTONE_JOBS_DIR: dir, PAGESTONE_LOG_FORMAT: "json" });
  try {
    const { lines } = await leftBeforeTheLink(running, () => {
      assert.equal(readdirSync(dir).length, 1, "the PDF was kept");
    });
    assert.deepEqual(lines, []);
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    await running.server.close();
    rmSync(parent, { recursive: true, force: true });
  }
});

test(
  "warns when it cannot remove the PDF of a caller that left before its link",
  // root removes files from a folder without write permission, so the folder could not refuse it
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), "pagestone-test-"));
    const dir = join(parent, "jobs");
    const running = await started({ PAGESTONE_JOBS_DIR: dir, PAGESTONE_LOG_FORMAT: "json" });
    try {
      const { jobId, lines } = await leftBeforeTheLink(running, () => {
        chmodSync(dir, 0o500);
      });
      assert.deepEqual(
        lines.map(({ level, jobId: id, outcome, code, error }) => [
          level,
          id,
          outcome,
          code,
          error,
        ]),
        [["warn", jobId, "error", undefined, "EACCES"]],
      );
      assert.deepEqual(readdirSync(dir), [`${jobId}.pdf`], "the PDF is still there");
      assert.ok(String(lines[0]?.["msg"]).includes(`${jobId}.pdf`), "the line names the file");
      assert.equal(running.stderr.includes(parent), false, "no line names the folder");
    } finally {
      // writable again first, so that the stop can remove what the server wrote there
      chmodSync(dir, 0o700);
      await running.server.close();
      assert.deepEqual(readdirSync(dir), [], "the stop removes it");
      rmSync(parent, { recursive: true, force: true });
    }
  },
);
