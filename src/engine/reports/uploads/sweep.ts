// The regular clean-up of the uploaded reports: it empties the trash of what has been there long
// enough, and removes what a server left that stopped in the middle of a change. Several servers may
// do it at the same time. A file is only removed as left behind once it is a day old by the
// volume's own clock, long after any change that could still need it has ended.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { discard, writeSynced } from "./disk.ts";
import { unusedName } from "./state.ts";
import {
  namesOf,
  ReportConflict,
  stateFile,
  stateNumbers,
  type Found,
  type UploadStore,
} from "./store.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The volume's time now, in ms: another machine's clock may differ from this one's. */
async function volumeTime(store: UploadStore): Promise<number> {
  const probe = join(store.passage, `${unusedName()}.part`);
  await writeSynced(probe, "");
  try {
    return (await stat(probe)).mtimeMs;
  } finally {
    await discard(probe);
  }
}

/** Removes the files `names` of `folder` that are a day old at `now`. */
async function removeOld(folder: string, names: readonly string[], now: number): Promise<void> {
  for (const name of names) {
    const path = join(folder, name);
    const written = await stat(path).catch(() => undefined);
    if (written && now - written.mtimeMs > DAY_MS) await discard(path);
  }
}

/**
 * Removes what no longer counts in the folder of `found`. The state that says that a name is free
 * stays for good: without it the numbers would begin again, and a writer who knew the name before
 * could get a higher one than whoever took it since, and so replace a report he never saw.
 */
async function tidyFolder(store: UploadStore, found: Found, now: number): Promise<void> {
  const folder = store.folder(found.name);
  const names = await namesOf(folder);
  const needed = new Set(found.report?.versions.map(({ file }) => file));
  const contents = names.filter((name) => name.startsWith("c-") && !needed.has(name));
  // left when a server stopped right after it wrote that the report is gone
  const states = found.report === undefined ? stateNumbers(names).slice(1).map(stateFile) : [];
  await removeOld(folder, [...contents, ...states], now);
}

/** What a sweep did, for the log. */
export interface Swept {
  /** The reports it removed from the trash for good. */
  readonly removed: readonly string[];
  /** Those it could not tidy up, with the error; the next sweep tries again. */
  readonly failed: readonly { readonly name: string; readonly error: unknown }[];
}

/**
 * Removes for good what has been in the trash for `trashMs` at `now`, and what a stopped server left.
 * A report whose newest state is damaged stays as it is: somebody may still want to rescue it. So
 * does one brought back from the trash that was damaged before.
 */
export async function sweep(store: UploadStore, trashMs: number, now: Date): Promise<Swept> {
  const removed: string[] = [];
  const failed: { name: string; error: unknown }[] = [];
  const time = await volumeTime(store);
  await removeOld(store.passage, await namesOf(store.passage), time);
  for (const name of await store.names()) {
    let found: Found;
    try {
      found = await store.find(name);
    } catch (error) {
      failed.push({ name, error });
      continue;
    }
    if (found.unread !== undefined && found.id === "") continue;
    const since = found.report?.trashedAt;
    try {
      if (since !== undefined && now.getTime() - Date.parse(since) >= trashMs) {
        await store.commit(found, undefined);
        removed.push(found.name);
      } else if (found.unread === undefined) {
        await tidyFolder(store, found, time);
      }
    } catch (error) {
      // a conflict: brought back, or removed by another server, meanwhile
      if (!(error instanceof ReportConflict)) failed.push({ name: found.name, error });
    }
  }
  return { removed, failed };
}
