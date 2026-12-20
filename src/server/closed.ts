// What runs when a response closes, through one listener per response that every step shares.
// Node's pipeline adds about seven listeners of its own to a streamed answer, and Node warns past
// ten with a line on standard error that is no JSON (#554): so no other code of the server adds a
// close listener to a response.
import type { ServerResponse } from "node:http";

/** The steps each response runs when it closes, in the order they were added. */
const steps = new WeakMap<ServerResponse, (() => void)[]>();

/**
 * Runs `step` once `response` closes, after the steps added before it; at once when it has closed
 * already, as when a caller left while its request was signed in, so nothing counted stays counted.
 */
export function onClose(response: ServerResponse, step: () => void): void {
  if (response.closed) {
    step();
    return;
  }
  const list = steps.get(response);
  if (list !== undefined) {
    list.push(step);
    return;
  }
  const first = [step];
  steps.set(response, first);
  response.once("close", () => {
    for (const each of first) each();
  });
}
