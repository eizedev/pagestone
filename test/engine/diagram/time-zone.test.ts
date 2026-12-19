// A Gantt chart's dates are wall clock, so the machine's time zone must not move them (#506). Each
// browser here runs in a zone with summer time, as a machine's could; its chart spans the night the
// clocks go forward there, and must still show each hour as written.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import { drawMermaid, withDrawingPage } from "../../../src/engine/pdf/chromium/mermaid-page.ts";
import { launchInto, startTrap } from "../pdf/trap.ts";

/** Zones whose clocks go from 02:00 to 03:00 on the night of their date. */
const SPRING_NIGHTS = { "Europe/Berlin": "2026-03-29", "America/New_York": "2026-03-08" };

/** A chart of seven hours from midnight of `date`. */
const gantt = (date: string) => `gantt
  dateFormat YYYY-MM-DD HH:mm
  axisFormat %H:%M
  section Night
  First :a1, ${date} 00:00, 4h
  Second :after a1, 3h`;

/** The zone of the page `open` runs its work on. */
const zoneOfPage = (open: (work: (page: Page) => Promise<string>) => Promise<string>) =>
  open((page) => page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone));

/** Runs `work` on a Chromium whose machine zone is `zone`, as Chromium reads it from TZ. */
async function inMachineZone(zone: string, work: (browser: Browser) => Promise<void>) {
  const trap = await startTrap();
  const launch = launchInto(trap);
  const browser = await startChromium((profile, options) =>
    launch(profile, { ...options, env: { ...options.env, TZ: zone } }),
  );
  try {
    await work(browser);
  } finally {
    await closeChromium(browser);
    await trap.close();
  }
}

suite("a Gantt chart shows its hours as written, whatever the machine's time zone", () => {
  // seven hours from midnight in half hours, 02:00 included
  const hours = Array.from(
    { length: 15 },
    (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 === 0 ? "00" : "30"}`,
  );
  for (const [zone, date] of Object.entries(SPRING_NIGHTS)) {
    test(zone, () =>
      inMachineZone(zone, async (browser) => {
        // first, that the test reads what it means to: a page without the drawing page's settings
        // runs in the machine's zone. The drawing page runs in UTC, so today is UTC's date too
        const plain = await zoneOfPage(async (work) => {
          const context = await browser.newContext();
          try {
            return await work(await context.newPage());
          } finally {
            await context.close();
          }
        });
        assert.equal(plain, zone);
        assert.equal(await zoneOfPage((work) => withDrawingPage(browser, 10_000, work)), "UTC");
        const svg = await drawMermaid(browser, gantt(date), DIAGRAM_LIMITS);
        const ticks = [...svg.matchAll(/>(\d\d:\d\d)</g)].map((match) => match[1]);
        assert.deepEqual(ticks, hours);
      }),
    );
  }
});
