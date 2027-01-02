// The page colour of a design in print (#445): the whole sheet takes `color.surface.page`, its
// margins with the header and the page number too, not only the box of the content inside them.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import type { RenderRequest, TokenDocument } from "../../../src/engine/schema/types.ts";
import { drawPages, openDrawingPage } from "../../golden/draw.ts";
import { testEngine } from "../pdf/trap.ts";
import { examples } from "./examples.ts";
import { wearing } from "../operator-design.ts";

type Rgb = readonly [number, number, number];

/** The dark page colour, as red, green and blue. */
const DARK: Rgb = [11, 18, 32];

const colour = ([r, g, b]: Rgb) => ({
  $type: "color" as const,
  $value: { colorSpace: "srgb" as const, components: [r / 255, g / 255, b / 255] as const },
});

/** A design with a dark page and light text, as the design tokens page describes one. */
const darkDesign: TokenDocument = {
  schemaVersion: 1,
  tokens: {
    color: {
      surface: { page: colour(DARK), subtle: colour([22, 33, 58]) },
      text: { default: colour([230, 237, 247]), muted: colour([169, 182, 204]) },
    },
  },
};

/**
 * The colour of a drawn page (PNG, base64) at each point, as red, green and blue. Runs in the
 * page that drew it.
 */
async function coloursInPage(input: {
  png: string;
  points: (readonly [number, number])[];
}): Promise<number[][]> {
  const bytes = Uint8Array.from(atob(input.png), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d canvas");
  context.drawImage(image, 0, 0);
  return input.points.map(([x, y]) => {
    const fraction = (share: number, size: number) => Math.round(share * (size - 1));
    const [r = 0, g = 0, b = 0] = context.getImageData(
      fraction(x, image.width),
      fraction(y, image.height),
      1,
      1,
    ).data;
    return [r, g, b];
  });
}

/**
 * Points in the margins, as shares of the sheet's width and height: near each corner, and in the
 * top and bottom margins beside the header and the page number, clear of their text.
 */
const MARGIN_POINTS = [
  [0.01, 0.01],
  [0.99, 0.01],
  [0.01, 0.99],
  [0.99, 0.99],
  [0.7, 0.05],
  [0.7, 0.975],
] as const;

let engine: ChromiumEngine;
let browser: Browser;
let page: Page;
before(async () => {
  engine = testEngine();
  browser = await startChromium();
  page = await openDrawingPage(browser);
});
after(async () => {
  await engine.close();
  await closeChromium(browser);
});

/** The colours in the margins of every page of a request printed with the dark design. */
async function marginColours(request: RenderRequest): Promise<number[][][]> {
  const pdf = await renderPdf(request, { engine, ...wearing(darkDesign) });
  const drawn = await drawPages(page, pdf, [], { scale: 1, threshold: 0 });
  return Promise.all(
    drawn.map(({ png }) => page.evaluate(coloursInPage, { png, points: [...MARGIN_POINTS] })),
  );
}

suite("the page colour in print", () => {
  // sla has a cover and pages with the header and the number; report-landscape turns the page
  for (const name of ["sla", "report-landscape"]) {
    test(`${name}: the margins of every page take the design's page colour`, async () => {
      const request = examples().get(name);
      assert.ok(request, name);
      for (const [index, colours] of (await marginColours(request)).entries()) {
        for (const rgb of colours) {
          // pdf.js may round a channel by one
          const off = Math.max(...rgb.map((channel, i) => Math.abs(channel - (DARK[i] ?? 0))));
          assert.ok(off <= 1, `page ${String(index + 1)}: ${rgb.join(", ")}`);
        }
      }
    });
  }
});
