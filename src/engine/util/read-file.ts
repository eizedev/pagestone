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

// O_NONBLOCK: a file swapped for a named pipe after the check below opens without waiting for a
// writer, and the handle's own check refuses it. Windows has no such flag.
const OPEN_FLAGS =
  process.platform === "win32" ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;

/**
 * At most `bytes` bytes from the start of the regular file `path`: all of it when it is shorter.
 * A caller that must tell a file over its limit asks for one byte more than the limit. Throws a
 * NotRegularFileError for anything but a regular file, and the system's error, such as ENOENT,
 * for one that cannot be opened or read.
 */
export async function readAtMost(path: string, bytes: number): Promise<Uint8Array> {
  // checked before it is opened, as opening a named pipe waits for a writer
  if (!(await stat(path)).isFile()) throw new NotRegularFileError();
  const handle = await open(path, OPEN_FLAGS);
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
