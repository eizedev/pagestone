// What the print tests watch with: a trap server that records every connection Chromium makes, a
// launcher that sends all of Chromium's traffic to it, and a reader for what a PDF holds.
//
// The trap listens on 127.0.0.1. Chromium reaches it in two ways: directly, for an address on the
// loopback interface, and as its proxy, for every other address. So a request to a cloud metadata
// address or to a font host lands here too, and nothing leaves the machine even when a layer fails.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, LaunchOptions } from "playwright-core";
import { chromium } from "playwright-core";

export interface Trap {
  /** The trap's own address, such as `http://127.0.0.1:1234`. */
  origin: string;
  /** Every request, `METHOD target`, and the number of TCP connections, also those without one. */
  requests: string[];
  connections: () => number;
  close: () => Promise<void>;
}

/** A 1 by 1 PNG: if the trap's answer reaches the page, the PDF holds an image. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export async function startTrap(): Promise<Trap> {
  const requests: string[] = [];
  let connections = 0;
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? ""} ${request.url ?? ""}`);
    response.setHeader("Content-Type", "image/png");
    response.end(PNG);
  });
  server.on("connection", () => (connections += 1));
  server.on("connect", (request, socket) => {
    requests.push(`CONNECT ${request.url ?? ""}`);
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    connections: () => connections,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

/** Launches Chromium as the engine asks, with every request that leaves it sent to the trap. */
export function launchInto(trap: Trap, launched: Browser[] = []) {
  return async (options: LaunchOptions): Promise<Browser> => {
    const browser = await chromium.launch({ ...options, proxy: { server: trap.origin } });
    launched.push(browser);
    return browser;
  };
}

/** The images and link targets of a PDF, read from its object dictionaries, which are not packed. */
export function pdfFacts(pdf: Uint8Array): { images: number; links: string[] } {
  const text = Buffer.from(pdf).toString("latin1");
  return {
    images: text.match(/\/Subtype\s*\/Image\b/g)?.length ?? 0,
    links: [...text.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1] ?? ""),
  };
}

/** A temporary folder with files, removed by `remove`. */
export function tempFiles(files: Record<string, string | Buffer>) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-test-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
