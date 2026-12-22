// The files the command line reads and writes. It is the only part of Pagestone that reads files,
// and only those it is given (AGENTS.md, rendering rules): the request, and the files a request
// refers to, which must lie under one root folder. A path is resolved with its links and checked
// against the root; the resolved file is then opened once, without following a link in its last
// part, and checked on the open handle: a regular file, not a device or a pipe, and not over its
// size limit, before a byte is read. A folder on the path swapped for a link between the check and
// the open is not seen: Node.js has no openat(). Only someone who can write under the root at that
// moment could do it, and the command runs with its user's rights.
import { constants, existsSync, type Stats } from "node:fs";
import { open, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileError, type CliError } from "./problems.ts";

/** The folder every file a request refers to must lie in: as given, and with links resolved. */
export interface Root {
  readonly given: string;
  readonly real: string;
}

// O_NONBLOCK: opening a named pipe does not wait for a writer, so the check below can refuse it.
// O_NOFOLLOW: the path was resolved before, so a link in its place now is refused. Windows has
// neither flag, and Node.js leaves them undefined there.
const OPEN_FLAGS =
  process.platform === "win32"
    ? constants.O_RDONLY
    : constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW;

/** The file system's error code, such as ENOENT. */
const codeOf = (error: unknown) =>
  error instanceof Error && "code" in error ? String(error.code) : "";

/**
 * A file error for a failed open or resolve, from the file system's code. An error without one is
 * no file system error and passes on.
 */
function notReadable(error: unknown, shown: string): never {
  const code = codeOf(error);
  if (code === "ENOENT" || code === "ENOTDIR") {
    throw fileError("file-not-found", `${shown} does not exist.`);
  }
  if (code === "ELOOP") {
    // from realpath: a loop of links; from open with O_NOFOLLOW: a link swapped in after realpath
    throw fileError(
      "file-unreadable",
      `${shown} cannot be read: it leads through a loop of symbolic links, or a link was swapped in while it was read.`,
    );
  }
  if (/^E[A-Z]+$/.test(code))
    throw fileError("file-unreadable", `${shown} cannot be read (${code}).`);
  throw error;
}

/** Whether `path` is `folder` itself or lies inside it. */
function inside(folder: string, path: string): boolean {
  const rest = relative(folder, path);
  return !isAbsolute(rest) && rest !== ".." && !rest.startsWith(`..${sep}`);
}

/** Refuses anything but a regular file within the limit. */
function checkFile(info: Stats, maxBytes: number, shown: string): void {
  if (!info.isFile()) {
    throw fileError(
      "file-not-regular",
      `${shown} is not a regular file.`,
      "Give a file, not a folder, a device or a pipe.",
    );
  }
  if (info.size > maxBytes) {
    throw fileError(
      "file-too-large",
      `${shown} has ${String(info.size)} bytes; the limit is ${String(maxBytes)}. Nothing was read.`,
    );
  }
}

/**
 * The bytes of a regular file at a resolved path, at most `maxBytes`, read from the handle that
 * was checked. A file that grows while it is read is refused when it passes the limit.
 */
async function readChecked(path: string, maxBytes: number, shown: string): Promise<Uint8Array> {
  // refused before it is opened: opening some devices has effects of its own
  checkFile(await stat(path).catch((error: unknown) => notReadable(error, shown)), maxBytes, shown);
  const handle = await open(path, OPEN_FLAGS).catch((error: unknown) => notReadable(error, shown));
  try {
    checkFile(await handle.stat(), maxBytes, shown);
    return await readLimited(handle.createReadStream({ autoClose: false }), maxBytes, shown);
  } finally {
    await handle.close();
  }
}

/** Every chunk of a stream, refused once they pass `maxBytes`. */
export async function readLimited(
  stream: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
  shown: string,
): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) {
      throw fileError(
        "file-too-large",
        `${shown} has more than ${String(maxBytes)} bytes, the limit.`,
      );
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

/** A file the user named on the command line, such as the request, read as it is. */
export async function readGivenFile(path: string, maxBytes: number): Promise<Uint8Array> {
  const real = await realpath(path).catch((error: unknown) => notReadable(error, path));
  return readChecked(real, maxBytes, path);
}

/** The root folder: it must exist and be a folder. */
export async function openRoot(folder: string): Promise<Root> {
  const given = resolve(folder);
  const real = await realpath(given).catch((error: unknown) => notReadable(error, folder));
  const info = await stat(real).catch((error: unknown) => notReadable(error, folder));
  if (!info.isDirectory()) {
    throw fileError("file-not-folder", `The root ${folder} is not a folder.`);
  }
  return { given, real };
}

/**
 * A file a request refers to, read only when it lies under the root once its links are resolved.
 * The path is taken from the current folder, as a shell completes it. A path with `..` is refused
 * before anything is looked up.
 */
export async function readUnderRoot(
  root: Root,
  path: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const outside = (why: string) =>
    fileError(
      "file-outside-root",
      `${path} ${why}`,
      "Put the file in the root folder, or give another root with --root. A path is taken from the current folder.",
    );
  if (path.split(/[\\/]/).includes("..")) throw outside('uses "..", which is not allowed.');
  const absolute = resolve(path);
  const written = inside(root.given, absolute) || inside(root.real, absolute);
  const real = await realpath(absolute).catch((error: unknown) => {
    // a missing file outside the root is refused as outside, not reported as missing
    if (!written) throw outside("is outside the root folder.");
    return notReadable(error, path);
  });
  if (!inside(root.real, real)) {
    throw outside(
      written
        ? "is a symbolic link, or lies in a folder that is one, that leads outside the root folder."
        : "is outside the root folder.",
    );
  }
  return readChecked(real, maxBytes, path);
}

/**
 * Writes the PDF to the file the user named, as a shell redirection would: through a link, to a
 * device such as /dev/stdout, and keeping an existing file's owner and mode. A write that fails
 * part-way can leave a partial file, as a redirection does; it removes nothing, since a file it
 * could not open is not its own to remove.
 */
export async function writeOutput(path: string, bytes: Uint8Array): Promise<void> {
  await writeFile(path, bytes).catch((error: unknown) => {
    throw unwritable(path, error);
  });
}

/** The file error for a write that failed with `error`: in words, or with the file system's code. */
export function unwritable(path: string, error: unknown): CliError {
  const code = codeOf(error);
  // "folder/" names a folder, which a file cannot be written to
  const folder = /[\\/]$/.test(path) ? path : dirname(path);
  if (code === "ENOENT" && !existsSync(folder)) {
    return fileError(
      "file-unwritable",
      `${path} cannot be written: its folder does not exist.`,
      "Create the folder, or name a file in one that exists.",
    );
  }
  const why = /^E[A-Z]+$/.test(code) ? ` (${code})` : "";
  return fileError("file-unwritable", `${path} cannot be written${why}.`);
}

/**
 * Writes to standard output and waits until it is written. A reader that went away, such as
 * `head`, fails the write with EPIPE: that is a file error, not a crash with a stack trace.
 */
export function writeStream(stream: NodeJS.WritableStream, bytes: Uint8Array): Promise<void> {
  return new Promise((done, fail) => {
    const failed = () => {
      fail(fileError("file-unwritable", "Standard output was closed before the PDF was written."));
    };
    stream.once("error", failed);
    stream.write(bytes, (error) => {
      stream.off("error", failed);
      if (error === null || error === undefined) done();
      else failed();
    });
  });
}
