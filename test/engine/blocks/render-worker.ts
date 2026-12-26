// Renders the block it is given over one data set and posts the code of its error, or "" for none,
// so a test can give the render a small memory of its own.
import { parentPort, workerData } from "node:worker_threads";
import {
  BlockError,
  jsonReader,
  renderBlock,
  resolveLocale,
  type Block,
} from "../../../src/engine/index.ts";

const { block, rows } = workerData as { block: Block; rows: object[] };
const table = jsonReader.read(JSON.stringify(rows));
try {
  renderBlock(block, { locale: resolveLocale({ tag: "en-GB" }), data: () => table });
  parentPort?.postMessage("");
} catch (error) {
  if (!(error instanceof BlockError)) throw error;
  parentPort?.postMessage(error.code);
}
