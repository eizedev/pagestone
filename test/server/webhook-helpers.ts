// A webhook receiver for the tests: a local plain-http server that records what it gets and
// answers as a test says, the means that make a webhook reach it (send.ts's SendMeans), and the
// lookup they resolve every name with.
import { createServer, request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { SendMeans } from "../../src/server/webhooks/send.ts";

/** One request the receiver got. */
export interface Received {
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
  readonly path: string;
}

/** How the receiver answers: a status and a body, not at all, or a body that never ends. */
export interface Answer {
  status: number;
  body?: string;
  never?: boolean;
  endless?: boolean;
}

export interface Receiver {
  readonly received: Received[];
  /** How many connections reached it. */
  readonly connections: () => number;
  /** Sets how it answers the requests that come. */
  answer: Answer;
  /**
   * Means that reach it: plain http in place of https, as a test has no certificate, with
   * `addresses` as what every name resolves to, and loopback allowed unless `strict`.
   */
  means(addresses?: string[], strict?: boolean): SendMeans;
  readonly port: number;
  close(): void;
}

/** A lookup in place of the system's that resolves every name to `addresses`. */
export function lookupOf(addresses: string[]): NonNullable<SendMeans["lookup"]> {
  return ((_name: string, _options: unknown, callback: (...args: unknown[]) => void) => {
    const family = (address: string) => (address.includes(":") ? 6 : 4);
    callback(
      null,
      addresses.map((address) => ({ address, family: family(address) })),
    );
  }) as unknown as NonNullable<SendMeans["lookup"]>;
}

/** Starts a receiver on loopback. */
export async function receiver(): Promise<Receiver> {
  const received: Received[] = [];
  let connections = 0;
  const state: { answer: Answer } = { answer: { status: 204 } };
  const server = createServer((message, response) => {
    let body = "";
    message.setEncoding("utf8");
    message.on("data", (chunk: string) => (body += chunk));
    message.on("end", () => {
      received.push({ headers: message.headers, body, path: message.url ?? "" });
      if (state.answer.never === true) return;
      response.writeHead(state.answer.status, { location: "https://elsewhere.example/" });
      if (state.answer.endless === true) response.write("the start of an answer");
      else response.end(state.answer.body ?? "");
    });
  });
  server.on("connection", () => (connections += 1));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const means = (addresses = ["127.0.0.1"], strict = false): SendMeans => ({
    request: (url, options, callback) =>
      request({ ...options, host: url.hostname, port, path: url.pathname + url.search }, callback),
    lookup: lookupOf(addresses),
    ...(strict ? {} : { allowed: () => true }),
    connectMs: 1000,
    totalMs: 300,
  });
  return {
    received,
    connections: () => connections,
    get answer() {
      return state.answer;
    },
    set answer(answer: Answer) {
      state.answer = answer;
    },
    means,
    port,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
