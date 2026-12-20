// What runs when a response closes, through one listener per response that every step shares:
// Node's pipeline adds seven listeners of its own to a streamed answer, and Node warns past ten
// with a line on standard error that is no JSON (#554).
import type { ServerResponse } from "node:http";

/** The steps each response runs when it closes, in the order they were added. */
const steps = new WeakMap<ServerResponse, (() => void)[]>();

/** Runs `step` once `response` closes, after the steps added before it. */
export function onClose(response: ServerResponse, step: () => void): void {
  let list = steps.get(response);
  if (list === undefined) {
    const added: (() => void)[] = [];
    response.once("close", () => {
      for (const each of added) each();
    });
    steps.set(response, added);
    list = added;
  }
  list.push(step);
}
