// Renders the charts it is given and answers with the elements of each. In a worker, so that a test can
// end a render that does not come back: beside one on the test's own thread, no timer runs.
import { parentPort, workerData } from "node:worker_threads";
import { render } from "./fixtures.ts";
import { elements } from "./svg-tree.ts";

const drawn = [];
for (const chart of workerData as unknown[]) drawn.push(elements(await render(chart)));
parentPort?.postMessage(drawn);
