// A Gantt chart's dates are wall clock, so the machine's time zone must not move them (#506). The
// browser here runs in a zone with summer time, as a machine's could; the chart spans the night
// the clocks go forward there, and must still show each hour as written.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import { drawMermaid } from "../../../src/engine/pdf/chromium/mermaid-page.ts";
import { launchInto, startTrap, type Trap } from "../pdf/trap.ts";

/** A zone whose clocks go from 02:00 to 03:00 on 2026-03-29. */
const MACHINE_ZONE = "Europe/Berlin";

const GANTT = `gantt
  dateFormat YYYY-MM-DD HH:mm
  axisFormat %H:%M
  section Night
  First :a1, 2026-03-29 00:00, 4h
  Second :after a1, 3h`;

let trap: Trap;
let browser: Browser;

before(async () => {
  trap = await startTrap();
  // the machine's zone, as Chromium reads it from TZ where the system sets none of its own
  const launch = launchInto(trap);
  browser = await startChromium((profile, options) =>
    launch(profile, { ...options, env: { ...options.env, TZ: MACHINE_ZONE } }),
  );
});
after(async () => {
  await closeChromium(browser);
  await trap.close();
});

test("a Gantt chart shows its hours as written, whatever the machine's time zone", async () => {
  // the test reads what it means to: a page of this browser without the drawing page's settings
  // runs in the machine's zone
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
    assert.equal(zone, MACHINE_ZONE);
  } finally {
    await context.close();
  }
  const svg = await drawMermaid(browser, GANTT, DIAGRAM_LIMITS);
  const ticks = [...svg.matchAll(/>(\d\d:\d\d)</g)].map((match) => match[1]);
  // seven hours from midnight in half hours, 02:00 included
  const hours = Array.from(
    { length: 15 },
    (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 === 0 ? "00" : "30"}`,
  );
  assert.deepEqual(ticks, hours);
});
