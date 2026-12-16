// The entry of a template worker (host.ts starts it): the render of setup.ts, with nothing added.
// Imported on the main thread, by mistake or by a tool that loads every module, it does nothing.
import { isMainThread } from "node:worker_threads";
import { runWorker } from "./setup.ts";

if (!isMainThread) runWorker();
