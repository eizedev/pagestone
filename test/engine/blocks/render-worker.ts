// Renders the block it is given over one data set and posts the code of its error, or "" for none,
// so a test can give the render a small memory of its own. With `turns`, it renders as a report does.
import { parentPort, workerData } from "node:worker_threads";
import {
  BlockError,
  jsonReader,
  renderBlock,
  resolveLocale,
  type Block,
} from "../../../src/engine/index.ts";
import { renderBlockInTurns } from "../../../src/engine/blocks/render.ts";

const { block, rows, turns } = workerData as { block: Block; rows: object[]; turns: boolean };
const table = jsonReader.read(JSON.stringify(rows));
try {
  const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => table };
  if (turns) await renderBlockInTurns(block, context, () => Promise.resolve());
  else renderBlock(block, context);
  parentPort?.postMessage("");
} catch (error) {
  if (!(error instanceof BlockError)) throw error;
  parentPort?.postMessage(error.code);
}
