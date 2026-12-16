// A template worker for the tests: the production setup with five filters registered, each
// reaching what a template must not. Pagestone's own worker registers no filter.
import { getHeapStatistics } from "node:v8";
import { runWorker } from "../../../src/engine/templates/setup.ts";

runWorker((liquid) => {
  // runs past every limit of LiquidJS, which checks only between the parts of a template
  liquid.registerFilter("slow", (value: unknown) => {
    for (;;) Math.random();
    return value;
  });
  // write to Object.prototype and Array.prototype, which the worker froze before the render
  liquid.registerFilter("pollute", (value: unknown) => {
    (Object.prototype as Record<string, unknown>).polluted = true;
    return value;
  });
  liquid.registerFilter("pollute_array", (value: unknown) => {
    (Array.prototype as unknown as Record<string, unknown>).polluted = true;
    return value;
  });
  // counts the environment variables the worker can see
  liquid.registerFilter("environment", () => Object.keys(process.env).length);
  // the heap the worker may use, in MiB
  liquid.registerFilter("heap", () => Math.round(getHeapStatistics().heap_size_limit / 2 ** 20));
});
