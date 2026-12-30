// Downloads files for the docs stage of docker/Dockerfile and checks each against its SHA-256. Now
// and then GitHub's file server answers with other content than the file, so a wrong or failed
// answer is asked for again after a pause. After the last try the build stops, and the message names
// the file and what came instead. The image has no curl, so Node.js asks.
//
//   node download.mjs <address> <folder> <SHA-256> <file> [<SHA-256> <file> ...]
//
// Each file is loaded from <address>/<file> into <folder>/<file>. DOWNLOAD_TRIES and
// DOWNLOAD_PAUSE_MS set how often it asks and the first pause, which grows with each try. A value that
// is no whole number stops the step before it asks.
// Node.js globals; this file stands outside the TypeScript project
/* global AbortSignal, Buffer, console, fetch, process, setTimeout */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The most one answer may take: the files are a few KiB. */
const ANSWER_MS = 30_000;

/** The whole number in the variable `name`, at least `least`; `usual` where it is unset or empty. */
function wholeNumber(name, least, usual) {
  const text = process.env[name] || String(usual);
  const number = Number(text);
  if (/^\d+$/.test(text) && Number.isSafeInteger(number) && number >= least) return number;
  throw new Error(
    `${name} must be a whole number of at least ${least}, not ${JSON.stringify(text)}`,
  );
}

/** The file's bytes, or an error that says what came instead. */
async function load(url, sha256) {
  const response = await fetch(url, { signal: AbortSignal.timeout(ANSWER_MS) });
  const body = Buffer.from(await response.arrayBuffer());
  const came = createHash("sha256").update(body).digest("hex");
  if (response.ok && came === sha256) return body;
  const type = response.headers.get("content-type") ?? "no content type";
  throw new Error(
    `status ${response.status}, ${body.length} bytes, ${type}, SHA-256 ${came} instead of ${sha256}`,
  );
}

/** The file's bytes after as many tries as it takes, or the error of the last one. */
async function loadAgain(url, sha256, { tries, pauseMs }) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await load(url, sha256);
    } catch (error) {
      const reason = error.cause?.message ?? error.message;
      console.error(`${url}: try ${attempt} of ${tries}: ${reason}`);
      if (attempt >= tries) throw new Error(`${url} did not arrive as pinned`, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, pauseMs * attempt));
    }
  }
}

const [address, folder, ...pinned] = process.argv.slice(2);
try {
  if (pinned.length === 0 || pinned.length % 2 !== 0) throw new Error("Give a SHA-256 and a file.");
  const again = {
    tries: wholeNumber("DOWNLOAD_TRIES", 1, 5),
    pauseMs: wholeNumber("DOWNLOAD_PAUSE_MS", 0, 5000),
  };
  for (let i = 0; i < pinned.length; i += 2) {
    const [sha256, file] = pinned.slice(i, i + 2);
    const body = await loadAgain(`${address}/${file}`, sha256, again);
    const target = join(folder, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, body);
  }
} catch (error) {
  console.error(`download failed: ${error.message}`);
  process.exitCode = 1;
}
