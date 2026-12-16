// Chromium's own background services stay off: from the start of the browser, through jobs, to a
// few seconds of idling, it contacts nobody. Every request that leaves Chromium goes to the trap,
// as its proxy or directly; print-page.test.ts shows that the trap sees outside addresses. The
// headless shell has fewer services than full Chromium, so this test also guards a later switch
// to another build. launch.ts names what full Chromium contacts without the switches.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createChromiumEngine } from "../../../src/engine/index.ts";
import { launchInto, startTrap } from "./trap.ts";

const IDLE_MS = 5000;

test("Chromium contacts nobody while it starts, prints and idles", async () => {
  const trap = await startTrap();
  const engine = createChromiumEngine({ launch: launchInto(trap) });
  try {
    await engine.start();
    for (let job = 0; job < 3; job += 1) {
      await engine.print("<!doctype html><html lang=en><title>T</title><p>Report");
    }
    await new Promise((resolve) => setTimeout(resolve, IDLE_MS));
    assert.deepEqual(trap.requests, []);
    assert.equal(trap.connections(), 0);
  } finally {
    await engine.close();
    await trap.close();
  }
});
