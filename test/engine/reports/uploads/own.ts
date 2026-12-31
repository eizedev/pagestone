// What the tests of the store of uploaded reports share: a store in a folder of its own, short ways to
// make each change, and a check that everything a store holds is whole.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changed, created } from "../../../../src/engine/reports/uploads/changes.ts";
import { newContent } from "../../../../src/engine/reports/uploads/state.ts";
import { UploadStore, type Found } from "../../../../src/engine/reports/uploads/store.ts";

export const LIMITS = { bytes: 1024 * 1024, reports: 100 };
export const ANNA = { key: "token:anna", name: "Anna" };
export const NAME = "monitoring/sla-report";

/** A folder for a store, removed after `work`. */
export async function inFolder(work: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-uploads-"));
  try {
    await work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A store in a folder of its own. */
export const withStore = (
  work: (store: UploadStore, dir: string) => Promise<void>,
  limits = LIMITS,
): Promise<void> => inFolder(async (dir) => work(await UploadStore.open(dir, limits), dir));

export const bytes = (text: string) => new TextEncoder().encode(text);

/** What a list shows of `text`: far less than a long one holds. */
const summary = (text: string) => ({ text: text.slice(0, 20) });

/** Uploads `text` as a new private report of Anna's. */
export async function upload(store: UploadStore, name: string, text: string): Promise<Found> {
  const content = newContent(bytes(text));
  const found = await store.find(name);
  return store.commit(
    found,
    created(found, ANNA, false, content, summary(text), new Date()),
    content,
  );
}

/** Uploads `text` as the next version of what `found` holds. */
export function change(store: UploadStore, found: Found, text: string, keep = 20): Promise<Found> {
  const content = newContent(bytes(text));
  const next = changed(found, content, summary(text), { now: new Date(), keep });
  return store.commit(found, next, content);
}

/** The text of a version, the newest without `version`. */
export async function textOf(store: UploadStore, found: Found, version?: number) {
  const versions = found.report?.versions ?? [];
  const wanted = versions.find((each) => each.version === version) ?? versions.at(-1);
  assert.ok(wanted);
  const body = await store.content(found.name, wanted);
  return body && new TextDecoder().decode(body);
}

/** The files in the folder of the report `name`. */
export const filesOf = (store: UploadStore, name = NAME): string[] =>
  readdirSync(store.folder(name)).sort();
