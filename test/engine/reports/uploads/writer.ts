// A server of its own for the tests of the store: it changes one report again and again, and writes
// what it did to standard output once it is confirmed. A test kills it, or runs two.
//   node writer.ts <folder> <who> <versions>   uploads that many versions, and writes the text of each
//   node writer.ts <folder> cycle              for ever: uploads a report, puts it in the trash and
//                                              lets a sweep remove it, under a new name and then under
//                                              the same again; writes "<name> <text>", then "<name>"
import { writeSync } from "node:fs";
import { trashed } from "../../../../src/engine/reports/uploads/changes.ts";
import { ReportConflict, UploadStore } from "../../../../src/engine/reports/uploads/store.ts";
import { sweep } from "../../../../src/engine/reports/uploads/sweep.ts";
import { change, LIMITS, NAME, upload } from "./own.ts";

const [dir = "", who = "", count = "0"] = process.argv.slice(2);
const store = await UploadStore.open(dir, LIMITS);

async function cycle(): Promise<never> {
  for (let round = 0; ; round += 1) {
    const name = `${String(process.pid)}-${String(Math.floor(round / 2))}`;
    const text = `text-${String(round)}`;
    const found = await upload(store, name, text);
    writeSync(1, `${name} ${text}\n`);
    await store.commit(found, trashed(found, new Date(0)));
    await sweep(store, 0, new Date());
    writeSync(1, `${name}\n`);
  }
}

async function versions(): Promise<void> {
  for (let done = 0; done < Number(count);) {
    const text = `${who}-${String(done)}`;
    try {
      await change(store, await store.find(NAME), text, Infinity);
      writeSync(1, `${text}\n`);
      done += 1;
    } catch (error) {
      if (!(error instanceof ReportConflict)) throw error;
    }
  }
}

await (who === "cycle" ? cycle() : versions());
