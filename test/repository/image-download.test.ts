// The download step of the image build (docker/download.mjs) against a server on this machine: it
// asks again for a file that arrives with other content, and never lets one through unchecked.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const DOWNLOAD = fileURLToPath(new URL("../../docker/download.mjs", import.meta.url));
const TRIES = 3;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

type Answer = (response: ServerResponse) => void;
const sends =
  (body: string, status = 200): Answer =>
  (response) =>
    response.writeHead(status, { "content-type": "text/plain" }).end(body);
const breaks: Answer = (response) => response.destroy();

/**
 * Runs the step for `files` against a server that gives each file its answers in turn, the last one
 * again and again.
 */
async function download(
  t: TestContext,
  files: Record<string, { pin: string; answers: Answer[] }>,
  settings: Record<string, string> = {},
) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const file = (request.url ?? "").slice("/docs-site/".length);
    const answers = files[file]?.answers ?? [];
    const answer = answers[asked.filter((name) => name === file).length] ?? answers.at(-1);
    asked.push(file);
    (answer ?? sends("unknown", 404))(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const folder = mkdtempSync(join(tmpdir(), "pagestone-download-"));
  t.after(() => {
    server.close();
    rmSync(folder, { recursive: true });
  });
  const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/docs-site`;
  const pinned = Object.entries(files).flatMap(([file, { pin }]) => [pin, file]);
  const env = { DOWNLOAD_TRIES: String(TRIES), DOWNLOAD_PAUSE_MS: "1", ...settings };
  const { code, stderr } = await new Promise<{ code: number; stderr: string }>((resolve) => {
    execFile(
      process.execPath,
      [DOWNLOAD, address, folder, ...pinned],
      { env },
      (error, _, text) => {
        resolve({ code: error === null ? 0 : Number(error.code), stderr: text });
      },
    );
  });
  const read = (file: string) =>
    existsSync(join(folder, file)) ? readFileSync(join(folder, file), "utf8") : undefined;
  return { code, stderr, asked, read };
}

test("a file that arrives wrong first and right after that is taken", async (t) => {
  const { code, stderr, asked, read } = await download(t, {
    "site.css": { pin: sha256("right"), answers: [sends("wrong"), sends("right")] },
    "partials/copyright.html": {
      pin: sha256("footer"),
      answers: [breaks, sends("busy", 503), sends("footer")],
    },
  });
  assert.equal(code, 0, stderr);
  assert.equal(read("site.css"), "right");
  assert.equal(read("partials/copyright.html"), "footer");
  assert.equal(asked.length, 5);
  assert.match(stderr, /site\.css: try 1 of 3: status 200, 5 bytes, text\/plain, SHA-256 /);
});

test("a file that always arrives wrong stops the build after the last try and is named", async (t) => {
  const { code, stderr, asked, read } = await download(t, {
    "requirements.txt": { pin: sha256("list"), answers: [sends("list")] },
    "site.css": { pin: sha256("right"), answers: [sends("wrong")] },
  });
  assert.equal(code, 1);
  assert.deepEqual(asked, ["requirements.txt", "site.css", "site.css", "site.css"]);
  assert.match(stderr, /download failed: http:\S+\/site\.css did not arrive as pinned\n$/);
  assert.equal(read("site.css"), undefined);
});

test("the right content with an error status is not taken", async (t) => {
  const { code } = await download(t, {
    "site.css": { pin: sha256("right"), answers: [sends("right", 500)] },
  });
  assert.equal(code, 1);
});

test("tries or a pause that are no whole number stop the step before it asks", async (t) => {
  const files = { "site.css": { pin: sha256("right"), answers: [sends("right")] } };
  const refused = [
    ...["five", "0", "-1", "2.5", "1e3", " "].map((value) => ["DOWNLOAD_TRIES", value, "1"]),
    ...["5s", "-1", "0.5"].map((value) => ["DOWNLOAD_PAUSE_MS", value, "0"]),
  ] as [string, string, string][];
  for (const [name, value, least] of refused) {
    const { code, stderr, asked } = await download(t, files, { [name]: value });
    assert.equal(code, 1, `${name}=${value}`);
    assert.deepEqual(asked, []);
    const expected = `download failed: ${name} must be a whole number of at least ${least}, not "${value}"\n`;
    assert.equal(stderr, expected);
  }
});

test("an empty build argument means the default, and a pause of 0 is one", async (t) => {
  const files = { "site.css": { pin: sha256("right"), answers: [sends("wrong"), sends("right")] } };
  const { code, stderr } = await download(t, files, {
    DOWNLOAD_TRIES: "",
    DOWNLOAD_PAUSE_MS: "0",
  });
  assert.equal(code, 0, stderr);
  assert.match(stderr, /try 1 of 5: /);
});
