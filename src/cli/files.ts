// The files the command line reads and writes. It is the only part of Pagestone that reads files,
// and only those it is given (AGENTS.md, rendering rules): the request, and the files a request
// refers to, which must lie under one root folder. Every file is opened once and checked on the
// open handle: a regular file, not a device or a pipe, and not over its size limit, before a byte
// is read.
import { constants, type Stats } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileError } from "./problems.ts";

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

/** A file error for a failed open or resolve; anything else passes on. */
function notReadable(error: unknown, shown: string): never {
  const code = codeOf(error);
  if (code === "ENOENT" || code === "ENOTDIR") {
    throw fileError("file-not-found", `${shown} does not exist.`);
  }
  if (code === "ELOOP") {
    throw fileError(
      "file-refused",
      `${shown} is a symbolic link that was swapped in while it was read.`,
    );
  }
  if (code === "EACCES" || code === "EPERM" || code === "EISDIR") {
    throw fileError("file-unreadable", `${shown} cannot be read.`);
  }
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
      "Put the file in the root folder, or give another root with --root.",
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
