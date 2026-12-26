// Attacks on the drawing page, as if a diagram had got script to run in it past Mermaid: requests of
// every kind, WebRTC, a new window, a navigation, eval and injected scripts. The page runs script
// for Mermaid, so the layers around it must hold on their own. Each attack would show at the trap,
// or at the UDP socket for WebRTC.
import assert from "node:assert/strict";
import { createSocket, type Socket } from "node:dgram";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import { DiagramError, PdfEngineError } from "../../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import { locksOf, mermaidConfig } from "../../../src/engine/pdf/chromium/mermaid-config.ts";
import { drawInPage, withDrawingPage } from "../../../src/engine/pdf/chromium/mermaid-page.ts";
import { jobContexts, launchInto, startTrap, type Trap } from "./trap.ts";

let trap: Trap;
let browser: Browser;
let udp: Socket;
let packets = 0;

before(async () => {
  trap = await startTrap();
  browser = await startChromium(launchInto(trap));
  udp = createSocket("udp4");
  udp.on("message", () => (packets += 1));
  await new Promise<void>((resolve) => udp.bind(0, "127.0.0.1", resolve));
});
after(async () => {
  await closeChromium(browser);
  await trap.close();
  udp.close();
});

/** Runs `attack` in a drawing page and checks that nothing left it. */
async function contained<T>(
  attack: (page: import("playwright-core").Page) => Promise<T>,
): Promise<T> {
  const before = { requests: trap.requests.length, connections: trap.connections(), packets };
  try {
    return await withDrawingPage(browser, 10_000, attack);
  } finally {
    // WebRTC and beacons send after the page asked; give them the time
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(trap.requests.slice(before.requests), []);
    assert.equal(trap.connections(), before.connections);
    assert.equal(packets, before.packets);
  }
}

test("Mermaid is loaded, and the page runs no other script", async () => {
  const seen = await contained((page) =>
    page.evaluate(async () => {
      // the page's own task: the call from Playwright itself may use eval (see drawInPage)
      await new Promise((resolve) => setTimeout(resolve, 0));
      const results: Record<string, unknown> = {
        mermaid: typeof Reflect.get(globalThis, "mermaid"),
      };
      try {
        results.eval = eval("1");
      } catch {
        results.eval = "blocked";
      }
      try {
        // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the attack under test
        results.function = new Function("return 1")();
      } catch {
        results.function = "blocked";
      }
      const script = document.createElement("script");
      script.textContent = "globalThis.pagestoneProbe = 1";
      document.body.append(script);
      const handler = document.createElement("img");
      handler.setAttribute("onerror", "globalThis.pagestoneProbe = 2");
      handler.src = "data:,x";
      document.body.append(handler);
      await new Promise((resolve) => setTimeout(resolve, 100));
      results.injected = Reflect.get(globalThis, "pagestoneProbe");
      return results;
    }),
  );
  assert.deepEqual(seen, {
    mermaid: "object",
    eval: "blocked",
    function: "blocked",
    injected: undefined,
  });
});

test("Mermaid draws outside the call from Playwright, where eval is blocked", async () => {
  const answer = await contained(async (page) => {
    // a Mermaid that tries eval while it draws, as a diagram that got script to run might
    await page.evaluate(() => {
      const mermaid = Reflect.get(globalThis, "mermaid") as { render: unknown };
      mermaid.render = () => {
        let result = "blocked";
        try {
          result = String(eval("'ran'"));
        } catch {
          // the page's policy
        }
        const svg = `<svg xmlns="http://www.w3.org/2000/svg">${result}</svg>`;
        return Promise.resolve({ svg, warnings: [] });
      };
    });
    return page.evaluate(drawInPage, { source: "x", config: {}, locks: locksOf([]) });
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg">blocked</svg>';
  assert.deepEqual(answer, { svg, linksDropped: false });
});

test("Mermaid takes every setting of ours as it is, without a warning", async () => {
  const config = mermaidConfig(DIAGRAM_LIMITS, diagramTheme());
  const warnings = await contained((page) =>
    page.evaluate(async (config) => {
      const mermaid = Reflect.get(globalThis, "mermaid") as typeof import("mermaid").default;
      mermaid.initialize(config);
      return (await mermaid.render("x", "flowchart LR\n  A --> B")).warnings;
    }, config),
  );
  assert.deepEqual(warnings, []);
});

test("requests of every kind reach nothing", async () => {
  await contained((page) =>
    page.evaluate(async (origin) => {
      const host = new URL(origin).host;
      const tries: Promise<unknown>[] = [
        fetch(`${origin}/fetch`),
        fetch("http://169.254.169.254/latest/meta-data/"),
        fetch("file:///etc/passwd"),
        new Promise((resolve) => {
          const socket = new WebSocket(`ws://${host}/socket`);
          socket.onerror = resolve;
          socket.onopen = resolve;
        }),
      ];
      navigator.sendBeacon(`${origin}/beacon`, "x");
      const image = new Image();
      image.src = `${origin}/image.png`;
      document.body.append(image);
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = `${origin}/style.css`;
      document.head.append(style);
      const frame = document.createElement("iframe");
      frame.src = `${origin}/frame`;
      document.body.append(frame);
      window.open(`${origin}/window`);
      for (const rel of ["preconnect", "dns-prefetch", "prefetch", "prerender", "preload"]) {
        const hint = document.createElement("link");
        hint.rel = rel;
        hint.href = `${origin}/${rel}`;
        if (rel === "preload") hint.as = "image";
        document.head.append(hint);
      }
      const ping = document.createElement("a");
      ping.href = `${origin}/link`;
      ping.ping = `${origin}/ping`;
      document.body.append(ping);
      ping.click();
      await Promise.allSettled(tries);
    }, trap.origin),
  );
});

test("WebRTC sends no UDP", async () => {
  const { port } = udp.address();
  await contained((page) =>
    page.evaluate(
      async (stun) => {
        const peer = new RTCPeerConnection({ iceServers: [{ urls: stun }] });
        peer.createDataChannel("x");
        await peer.setLocalDescription(await peer.createOffer());
        await new Promise((resolve) => setTimeout(resolve, 1000));
        peer.close();
      },
      `stun:127.0.0.1:${String(port)}`,
    ),
  );
});

test("a navigation fails the job", async () => {
  await assert.rejects(
    contained(async (page) => {
      await page.evaluate((origin) => {
        location.href = `${origin}/away`;
      }, trap.origin);
      await page.waitForEvent("framenavigated", { timeout: 2000 }).catch(() => undefined);
    }),
    (error) => error instanceof PdfEngineError && error.code === "print-navigation",
  );
});

test("a script that never ends is stopped at the time limit, and its context is closed", async () => {
  await assert.rejects(
    withDrawingPage(browser, 200, (page) =>
      page.evaluate(() => {
        for (;;) {
          // spin
        }
      }),
    ),
    (error) => error instanceof DiagramError && error.code === "diagram-timeout",
  );
  assert.equal(jobContexts(browser).length, 0);
  assert.equal(await withDrawingPage(browser, 5000, (page) => page.evaluate(() => 1 + 1)), 2);
});

test("the body font is loaded before drawing, so labels are measured in it", async () => {
  const faces = await contained((page) =>
    page.evaluate(() =>
      [...document.fonts].map((face) => `${face.family} ${face.weight} ${face.status}`),
    ),
  );
  assert.ok(faces.length > 0);
  assert.ok(
    faces.every((face) => /^"?Inter"? (400|700) loaded$/.test(face)),
    faces.join(", "),
  );
});
