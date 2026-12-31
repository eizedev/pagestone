// What runs when a response closes, and what runs once its request is over, through one listener per
// response that every step shares. Node's pipeline adds about seven listeners of its own to a streamed
// answer, and Node warns past ten with a line on standard error that is no JSON (#554): so no other
// code of the server adds a close listener to a response.
//
// A caller may leave while the work for them runs on, such as the reading of a file. What bounds the
// work, a place or a count, is therefore given back once the request is over: the response has closed
// and all the work for it has ended (onOver), never at the close alone.
import type { ServerResponse } from "node:http";

/** What is known of a response: the steps still to run, in the order they were added, and its work. */
interface Request {
  readonly atClose: (() => void)[];
  readonly atEnd: (() => void)[];
  closed: boolean;
  /** How many pieces of work for it run now. */
  running: number;
}

const requests = new WeakMap<ServerResponse, Request>();

/** Runs the steps in `list`, each once. */
function runAll(list: (() => void)[]): void {
  for (const step of list.splice(0)) step();
}

function endIfOver({ atEnd, closed, running }: Request): void {
  if (closed && running === 0) runAll(atEnd);
}

function requestOf(response: ServerResponse): Request {
  const known = requests.get(response);
  if (known !== undefined) return known;
  const request: Request = { atClose: [], atEnd: [], closed: response.closed, running: 0 };
  requests.set(response, request);
  response.once("close", () => {
    request.closed = true;
    runAll(request.atClose);
    endIfOver(request);
  });
  return request;
}

/**
 * Runs `step` once `response` closes, after the steps added before it; at once when it has closed
 * already, as when a caller left while its request was signed in. What bounds the work for the request
 * is given back with onOver instead.
 */
export function onClose(response: ServerResponse, step: () => void): void {
  const request = requestOf(response);
  request.atClose.push(step);
  if (request.closed) runAll(request.atClose);
}

/** What aborts when the caller goes away before the answer is written. */
export function abortedWhenGone(response: ServerResponse): AbortController {
  const controller = new AbortController();
  onClose(response, () => {
    if (!response.writableFinished) controller.abort(new Error("The caller went away."));
  });
  return controller;
}

/** Runs `step` once `response` has closed and all the work for it (working) has ended. */
export function onOver(response: ServerResponse, step: () => void): void {
  const request = requestOf(response);
  request.atEnd.push(step);
  endIfOver(request);
}

/**
 * Does `work` for the request `response` answers, which is not over before it ends, well or not. The
 * server does so for every request (routes.ts), and for each call of an MCP tool, which may run on
 * after the endpoint has answered (mcp/service.ts); no other code needs to.
 */
export async function working<T>(response: ServerResponse, work: () => Promise<T>): Promise<T> {
  const request = requestOf(response);
  request.running += 1;
  try {
    return await work();
  } finally {
    request.running -= 1;
    endIfOver(request);
  }
}
