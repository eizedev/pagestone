// What a render leaves on the server's disk (docs/security.md): one that /v1/render answers nothing, a
// job its PDF until it expires. This file puts the temporary folder, the home folder and jobs.dir into a
// folder of its own and searches that for files left behind. It does not see a file that Chromium holds
// open without a name while it prints; the system frees that one by itself.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { designOf, colour } from "../engine/operator-design.ts";
import { testEngine } from "../engine/pdf/trap.ts";
import { waitFor } from "../wait.ts";
import { invoice, postJson, started, type Started } from "./helpers.ts";

// Windows names the temporary folder TEMP and TMP, and the home folder USERPROFILE
const FOLDERS = ["TMPDIR", "TEMP", "TMP", "HOME", "USERPROFILE"] as const;
const saved = FOLDERS.map((name) => process.env[name]);
const temp = mkdtempSync(join(tmpdir(), "pagestone-nothing-kept-"));
const MARKER = "Kept-Nowhere-4711";

let running: Started;
before(async () => {
  // before the browser starts: os.tmpdir() reads TMPDIR on every call, and the browser gets HOME
  for (const name of FOLDERS) process.env[name] = mkdtempSync(join(temp, `${name}-`));
  const env = { PAGESTONE_JOBS_DIR: mkdtempSync(join(temp, "jobs-")) };
  running = await started(env, Object.assign(testEngine(), { closed: false }));
});
after(async () => {
  await running.server.close();
  await running.engine.close();
  FOLDERS.forEach((name, index) => {
    const value = saved[index];
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  });
  rmSync(temp, { recursive: true, force: true });
});

/** Every path under the folder; again from the start when the browser removes a folder meanwhile. */
function paths(): string[] {
  for (let attempt = 1; ; attempt++) {
    try {
      return readdirSync(temp, { recursive: true, encoding: "utf8" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || attempt === 20) throw error;
    }
  }
}

/** The files under the folder that hold the request's text, or are a PDF. */
function kept(): string[] {
  return paths().filter((name) => {
    const path = join(temp, name);
    try {
      if (!statSync(path).isFile()) return false; // such as one of the browser's sockets
      const bytes = readFileSync(path);
      return bytes.includes(MARKER) || bytes.subarray(0, 5).toString() === "%PDF-";
    } catch (error) {
      // the browser may remove a file of its own at any moment
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  });
}

function marked() {
  const request = invoice();
  request.report.title = MARKER;
  // a design the caller sends stays nowhere either, and nor does a name in it, which warns
  request.template = { design: designOf({ color: { [MARKER]: colour(1, 0, 0) } }) };
  return request;
}

test("a render answered at once leaves neither its request nor its PDF on the disk", async () => {
  const control = join(temp, "control");
  writeFileSync(control, `before ${MARKER} after`);
  assert.deepEqual(kept(), ["control"], "the search finds the marker");
  rmSync(control);

  const response = await postJson(running.server, "/v1/render", marked());
  assert.equal(response.status, 200);
  assert.ok((await response.arrayBuffer()).byteLength > 0);
  // the browser closes its copy of the PDF on its own time
  await waitFor(
    () => `an empty folder, there is ${kept().join(", ")}`,
    () => kept().length === 0,
  );
  assert.ok(!running.stderr.includes(MARKER), "the log names nothing of it");
});

test("a job keeps its PDF, which the same search finds", async () => {
  const response = await postJson(running.server, "/v1/jobs", marked());
  assert.equal(response.status, 202);
  const files = await waitFor("the job's PDF", () => {
    const found = kept();
    return found.some((name) => name.endsWith(".pdf")) ? found : undefined;
  });
  assert.equal(files.length, 1, files.join(", "));
});
