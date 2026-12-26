// The command line reads a file a request refers to only from under the root folder: never through
// "..", an absolute path outside, or a symbolic link that leads out, and never a device, a pipe, a
// folder or a file over its limit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import {
  openRoot,
  readGivenFile,
  readLimited,
  readUnderRoot,
  writeOutput,
  type Root,
} from "../../src/cli/files.ts";
import { CliError, EXIT_CODES } from "../../src/cli/problems.ts";
import { scratch } from "./run.ts";

const posix = process.platform !== "win32";

/** Fails unless `promise` rejects with the command line's file error of `code`. */
async function refused(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof CliError, String(error));
    assert.equal(error.problem.code, code);
    assert.equal(error.exit, EXIT_CODES.file);
    return true;
  });
}

let base: ReturnType<typeof scratch>;
let root: Root;
let rootDir: string;
let outside: string;

beforeEach(async () => {
  base = scratch();
  rootDir = join(base.dir, "root");
  outside = join(base.dir, "root-outside");
  mkdirSync(join(rootDir, "sub"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(rootDir, "data.csv"), "a,b\n1,2\n");
  writeFileSync(join(rootDir, "sub", "inner.csv"), "a\n1\n");
  writeFileSync(join(outside, "secret.csv"), "secret\n");
  root = await openRoot(rootDir);
});

afterEach(() => {
  base.remove();
});

test("reads a file under the root, by a path from the current folder or an absolute one", async () => {
  const cwd = process.cwd();
  process.chdir(base.dir);
  try {
    const inner = await readUnderRoot(root, join("root", "sub", "inner.csv"), 100);
    assert.equal(Buffer.from(inner).toString(), "a\n1\n");
  } finally {
    process.chdir(cwd);
  }
  const absolute = join(rootDir, "data.csv");
  assert.equal(Buffer.from(await readUnderRoot(root, absolute, 100)).toString(), "a,b\n1,2\n");
});

test('refuses a path with "..", also one that stays under the root', async () => {
  await refused(readUnderRoot(root, `${rootDir}/sub/../data.csv`, 100), "file-outside-root");
  await refused(
    readUnderRoot(root, `${rootDir}/../root-outside/secret.csv`, 100),
    "file-outside-root",
  );
});

test("refuses an absolute path outside the root, also one whose folder starts like the root", async () => {
  await refused(readUnderRoot(root, join(outside, "secret.csv"), 100), "file-outside-root");
  await refused(readUnderRoot(root, "/etc/hosts", 100), "file-outside-root");
  await refused(readUnderRoot(root, join(outside, "missing.csv"), 100), "file-outside-root");
});

test(
  "refuses a symbolic link that leads outside, as a file or as a folder",
  { skip: !posix },
  async () => {
    symlinkSync(join(outside, "secret.csv"), join(rootDir, "link.csv"));
    symlinkSync(outside, join(rootDir, "linked"));
    await refused(readUnderRoot(root, join(rootDir, "link.csv"), 100), "file-outside-root");
    await refused(
      readUnderRoot(root, join(rootDir, "linked", "secret.csv"), 100),
      "file-outside-root",
    );
  },
);

test(
  "follows a symbolic link that stays under the root, and a root that is a link",
  { skip: !posix },
  async () => {
    symlinkSync(join(rootDir, "data.csv"), join(rootDir, "sub", "alias.csv"));
    assert.equal((await readUnderRoot(root, join(rootDir, "sub", "alias.csv"), 100)).byteLength, 8);
    const linkedRoot = join(base.dir, "root-link");
    symlinkSync(rootDir, linkedRoot);
    const viaLink = await openRoot(linkedRoot);
    assert.equal((await readUnderRoot(viaLink, join(linkedRoot, "data.csv"), 100)).byteLength, 8);
    assert.equal((await readUnderRoot(viaLink, join(rootDir, "data.csv"), 100)).byteLength, 8);
  },
);

test(
  "refuses a device, a named pipe and a folder, without waiting on them",
  { skip: !posix },
  async () => {
    const dev = await openRoot("/dev");
    await refused(readUnderRoot(dev, "/dev/zero", 100), "file-not-regular");
    await refused(readGivenFile("/dev/zero", 100), "file-not-regular");
    execFileSync("mkfifo", [join(rootDir, "pipe")]);
    await refused(readUnderRoot(root, join(rootDir, "pipe"), 100), "file-not-regular");
    await refused(readUnderRoot(root, join(rootDir, "sub"), 100), "file-not-regular");
  },
);

test("refuses a file over its limit before reading it, and a stream once it passes the limit", async () => {
  writeFileSync(join(rootDir, "large.csv"), "x".repeat(101));
  await refused(readUnderRoot(root, join(rootDir, "large.csv"), 100), "file-too-large");
  assert.equal((await readUnderRoot(root, join(rootDir, "large.csv"), 101)).byteLength, 101);
  await refused(
    readLimited(Readable.from(["x".repeat(60), "x".repeat(60)]), 100, "input"),
    "file-too-large",
  );
});

/** Runs `change` right after the command looked at a file and before it opens it, and counts opens. */
function betweenLookAndOpen(t: TestContext, change: () => void): { opened: () => number } {
  const look = fsPromises.stat;
  t.mock.method(fsPromises, "stat", async (path: string) => {
    const info = await look(path);
    change();
    return info;
  });
  const open = t.mock.method(fsPromises, "open");
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return { opened: () => open.mock.callCount() };
}

test(
  "a link put in a file's place while it is read is not followed",
  { skip: !posix },
  async (t) => {
    const path = join(rootDir, "data.csv");
    betweenLookAndOpen(t, () => {
      rmSync(path);
      symlinkSync(join(outside, "secret.csv"), path);
    });
    await refused(readUnderRoot(root, path, 100), "file-unreadable");
  },
);

test("a file over its limit is not opened, and one that grew before it opened is not read", async (t) => {
  const path = join(rootDir, "data.csv");
  const { opened } = betweenLookAndOpen(t, () => {
    writeFileSync(path, "x".repeat(200));
  });
  await assert.rejects(
    readUnderRoot(root, path, 5),
    /has 8 bytes; the limit is 5\. Nothing was read/,
  );
  assert.equal(opened(), 0);
  writeFileSync(path, "a,b\n1,2\n");
  await assert.rejects(readUnderRoot(root, path, 100), /has 200 bytes; the limit is 100\. Nothing/);
  assert.equal(opened(), 1);
});

test("says a file does not exist, and a root that is no folder", async () => {
  await refused(readUnderRoot(root, join(rootDir, "missing.csv"), 100), "file-not-found");
  await refused(readGivenFile(join(rootDir, "missing.json"), 100), "file-not-found");
  await refused(openRoot(join(rootDir, "data.csv")), "file-not-folder");
  await refused(openRoot(join(rootDir, "missing")), "file-not-found");
});

test(
  "says a file cannot be read for a loop of links and any other file system error",
  { skip: !posix },
  async () => {
    symlinkSync(join(rootDir, "loop-b"), join(rootDir, "loop-a"));
    symlinkSync(join(rootDir, "loop-a"), join(rootDir, "loop-b"));
    await refused(readUnderRoot(root, join(rootDir, "loop-a"), 100), "file-unreadable");
    // a name over the file system's limit fails with ENAMETOOLONG
    await refused(readUnderRoot(root, join(rootDir, "x".repeat(300)), 100), "file-unreadable");
    await refused(readGivenFile(join(rootDir, "x".repeat(300)), 100), "file-unreadable");
  },
);

test("writes an output file, keeps an existing file's mode and says when it cannot", async () => {
  const output = join(rootDir, "out.pdf");
  await writeOutput(output, Buffer.from("%PDF-1"));
  assert.equal(readFileSync(output, "utf8"), "%PDF-1");
  const missing = writeOutput(join(rootDir, "missing", "out.pdf"), Buffer.from("x"));
  await refused(missing, "file-unwritable");
  await assert.rejects(missing, /cannot be written: its folder does not exist\.$/);
  await assert.rejects(
    writeOutput(`${join(rootDir, "missing")}/`, Buffer.from("x")),
    /cannot be written/,
  );
  if (posix) {
    chmodSync(output, 0o600);
    await writeOutput(output, Buffer.from("%PDF-2"));
    assert.equal(statSync(output).mode & 0o777, 0o600);
    await writeOutput("/dev/null", Buffer.from("x"));
    // a file it cannot open stays as it is (root may open it anyway)
    if (process.getuid?.() === 0) return;
    chmodSync(output, 0o444);
    await refused(writeOutput(output, Buffer.from("%PDF-3")), "file-unwritable");
    assert.equal(readFileSync(output, "utf8"), "%PDF-2");
  }
});
