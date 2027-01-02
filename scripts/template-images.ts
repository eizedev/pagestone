// The pictures of the example templates on docs/getting-started/own-template.md: the cover and one page
// of the sample report, as `pagestone template preview` prints it with each. Run
// `npm run template-images` after a change to an example, the sample report or the default design, look
// at them and commit docs/images/. They are no golden references: another system draws the edges of
// letters differently, so a test checks only that each is there and stays light.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright-core";
import { TEMPLATE_EXAMPLES } from "../src/engine/index.ts";
import { closeChromium, startChromium } from "../src/engine/pdf/chromium/launch.ts";
import { drawPages, openDrawingPage } from "../test/golden/draw.ts";
import { DIRECTORY } from "./doc-images.ts";

/** The pages shown, by the name in the file: the page's number in the sample report. */
const PAGES = { cover: 1, page: 2 } as const;

/** Pixels per PDF point: sharp at the size of the page, and readable once zoomed. */
const SCALE = 1.5;
const QUALITY = 0.8;

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Every picture: its file in docs/images/, the template and the page of the sample report. */
export const TEMPLATE_IMAGES = TEMPLATE_EXAMPLES.flatMap(({ name }) =>
  Object.entries(PAGES).map(([shown, page]) => ({
    file: `template-${name}-${shown}.webp`,
    template: name,
    page,
  })),
);

/** A PNG image as a smaller WebP one, both base64. */
const asWebp = (page: Page, png: string): Promise<string> =>
  page.evaluate(
    async ({ png: given, quality }) => {
      const bytes = Uint8Array.from(atob(given), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", quality).split(",")[1] ?? "";
    },
    { png, quality: QUALITY },
  );

/** The sample report with the example `template`, as its command prints it. */
function preview(template: string, folder: string): Buffer {
  const output = join(folder, `${template}.pdf`);
  const args = ["template", "preview", `examples/templates/${template}`, "--output", output];
  execFileSync(process.execPath, ["src/cli/bin.ts", ...args], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
  });
  return readFileSync(output);
}

async function draw(): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-images-"));
  const browser = await startChromium();
  try {
    const page = await openDrawingPage(browser);
    for (const { name } of TEMPLATE_EXAMPLES) {
      const pages = await drawPages(page, preview(name, folder), [], {
        scale: SCALE,
        threshold: 0,
      });
      for (const image of TEMPLATE_IMAGES.filter(({ template }) => template === name)) {
        const png = pages[image.page - 1]?.png;
        if (png === undefined) throw new Error(`${name} prints no page ${String(image.page)}`);
        writeFileSync(new URL(image.file, DIRECTORY), await asWebp(page, png), "base64");
      }
    }
  } finally {
    await closeChromium(browser);
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) await draw();
