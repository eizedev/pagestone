// Reading the docs pages in tests: their examples must stay what the code does.
import { readFile } from "node:fs/promises";

const root = new URL("../../", import.meta.url);

/** A file of the repository, by its path from the root. */
export const read = (path: string) => readFile(new URL(path, root), "utf8");

/** The fenced JSON blocks of a docs page. */
export async function jsonBlocks(page: string): Promise<unknown[]> {
  const blocks = [...(await read(page)).matchAll(/```json\n([\s\S]*?)```/g)];
  return blocks.map(([, body]) => JSON.parse(body ?? "") as unknown);
}
