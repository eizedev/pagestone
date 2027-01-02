// Reading a file an operator names, such as the configuration file, the logo or a template's file:
// only a regular file, and never more bytes than the caller allows, so a named pipe, a device or a
// huge file never holds a start up.
import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";

/** A path that names something other than a regular file, such as a folder, a pipe or a device. */
export class NotRegularFileError extends Error {
  constructor() {
    super("not a regular file");
    this.name = "NotRegularFileError";
  }
}

/** The system's errors that stay until someone changes the file or its folder; any other may pass. */
const LASTING = new Set(["ENOENT", "EACCES", "EPERM", "ELOOP", "ENOTDIR", "ENAMETOOLONG"]);

/** Whether the cause of `error`, met when a file was read, may be gone at the next try. */
export const passes = (error: unknown): boolean =>
  !(error instanceof NotRegularFileError) &&
  !LASTING.has((error as NodeJS.ErrnoException).code ?? "");

// O_NONBLOCK: a file swapped for a named pipe after the check below opens without waiting for a
// writer, and the handle's own check refuses it. O_NOFOLLOW, where asked: a path whose links were
// resolved before does not open a link put in its place. Windows has neither flag.
const WINDOWS = process.platform === "win32";
const OPEN_FLAGS = WINDOWS ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;
const NO_FOLLOW = WINDOWS ? 0 : constants.O_NOFOLLOW;

/**
 * At most `bytes` bytes from the start of the regular file `path`: all of it when it is shorter.
 * A caller that must tell a file over its limit asks for one byte more than the limit. With
 * `follow` false, a link at `path` is refused, for a path its caller resolved itself. Throws a
 * NotRegularFileError for anything but a regular file, and the system's error, such as ENOENT or
 * ELOOP, for one that cannot be opened or read.
 */
export async function readAtMost(
  path: string,
  bytes: number,
  { follow = true }: { follow?: boolean } = {},
): Promise<Uint8Array> {
  // checked before it is opened, as opening a named pipe waits for a writer
  if (!(await stat(path)).isFile()) throw new NotRegularFileError();
  const handle = await open(path, OPEN_FLAGS | (follow ? 0 : NO_FOLLOW));
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new NotRegularFileError();
    // no larger than the file: a high limit allocates nothing it does not need
    const buffer = new Uint8Array(Math.min(stats.size + 1, bytes));
    let size = 0;
    // a read may return fewer bytes than asked, so read until the end or the limit
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    // more than its size said, below the limit: it grew while it was read, so the bytes may be cut
    if (size === buffer.length && size < bytes) throw new Error("the file grew while it was read");
    return buffer.subarray(0, size);
  } finally {
    await handle.close();
  }
}
