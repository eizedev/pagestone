// Drawing diagrams in Chromium for the tests: one engine per test file, whose browser sends its
// traffic to the trap, so a request that got through would show there and nothing leaves the
// machine.
import assert from "node:assert/strict";
import { after, before } from "node:test";
import {
  DiagramError,
  renderDiagramBlock,
  type ChromiumEngine,
  type DiagramBlock,
  type DiagramBlockOptions,
  type DiagramErrorCode,
} from "../../../src/engine/index.ts";
import { launchInto, startTrap, testEngine, type Trap } from "../pdf/trap.ts";

/** The place of the block in the report, which a DiagramError names. */
export const PATH = "/sections/0/blocks/2";

/** A Mermaid block of `content`. */
export const mermaid = (content: string): DiagramBlock => ({
  type: "diagram",
  format: "mermaid",
  content,
});

/** The SVG inside an image a block became. */
export function svgOf(image: string): string {
  const data = /^<img src="data:image\/svg\+xml;base64,([^"]+)" alt="[^"]*">$/.exec(image)?.[1];
  assert.ok(data, "an <img> with a data: SVG");
  return Buffer.from(data, "base64").toString("utf8");
}

/** The engine and trap of the test file, with `draw`, set up before its tests and closed after. */
export interface Drawing {
  readonly trap: Trap;
  readonly engine: ChromiumEngine;
  /** The block's image, checked to reach nothing on the way. */
  readonly draw: (content: string, options?: DiagramBlockOptions) => Promise<string>;
}

/** A Drawing for the tests of the calling file. */
export function drawing(): Drawing {
  let trap: Trap | undefined;
  let engine: ChromiumEngine | undefined;
  before(async () => {
    trap = await startTrap();
    engine = testEngine({ launch: launchInto(trap) });
  });
  after(async () => {
    await engine?.close();
    await trap?.close();
  });
  const ready = <T>(value: T | undefined): T => {
    assert.ok(value !== undefined, "used before the tests started");
    return value;
  };
  return {
    get trap() {
      return ready(trap);
    },
    get engine() {
      return ready(engine);
    },
    draw: async (content, options = {}) => {
      const caught = ready(trap);
      const start = { requests: caught.requests.length, connections: caught.connections() };
      try {
        return await renderDiagramBlock(ready(engine), mermaid(content), {
          path: PATH,
          ...options,
        });
      } finally {
        assert.deepEqual(caught.requests.slice(start.requests), []);
        assert.equal(caught.connections(), start.connections);
      }
    },
  };
}

/** Whether `promise` rejects with a DiagramError of `code` at the block's path. */
export async function failsWith(
  promise: Promise<unknown>,
  code: DiagramErrorCode,
): Promise<DiagramError> {
  let caught: unknown;
  await assert.rejects(promise, (error) => {
    caught = error;
    return error instanceof DiagramError && error.code === code && error.path === PATH;
  });
  return caught as DiagramError;
}
