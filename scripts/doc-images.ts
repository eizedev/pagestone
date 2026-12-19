// The images of the README and the docs site, drawn as SVG from the code in scripts/doc-images/,
// each in a fixed size, light and dark. Run `npm run images` after a change; the files land in
// docs/images/ as <name>-light.svg and <name>-dark.svg and are committed. A test in
// test/repository/ fails when a committed file differs from what this script draws, and when a
// page's alt text differs from the image's title.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chain } from "./doc-images/chain.ts";
import { chainNarrow } from "./doc-images/chain-narrow.ts";
import { flow } from "./doc-images/flow.ts";
import { flowNarrow } from "./doc-images/flow-narrow.ts";
import { pageWide } from "./doc-images/page.ts";
import { pipeline } from "./doc-images/pipeline.ts";
import { pipelineNarrow } from "./doc-images/pipeline-narrow.ts";
import { pageNarrow } from "./doc-images/page-narrow.ts";
import { PALETTES, type Palette } from "./doc-images/palette.ts";
import { document } from "./doc-images/svg.ts";

export interface DocImage {
  /** The first part of the file names. */
  name: string;
  width: number;
  height: number;
  /** One sentence that describes the image: its SVG title and the alt text where it is shown. */
  title: string;
  /** The SVG elements in one palette. */
  draw: (c: Palette) => string;
}

export const IMAGES: readonly DocImage[] = [
  flow,
  flowNarrow,
  pageWide,
  pageNarrow,
  pipeline,
  pipelineNarrow,
  chain,
  chainNarrow,
];

/** Where the images land, so the README and the docs site can both reach them. */
export const DIRECTORY = new URL("../docs/images/", import.meta.url);

/** Every image file this script draws: file name and content. */
export function render(): Map<string, string> {
  return new Map(
    IMAGES.flatMap((image) =>
      PALETTES.map((c): [string, string] => [
        `${image.name}-${c.name}.svg`,
        document(image.width, image.height, image.title, image.draw(c)),
      ]),
    ),
  );
}

// Run as a script (npm run images), not when the test imports it. import.meta.main would say the
// same, but it needs Node.js 24.2, and package.json allows every 24.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(DIRECTORY, { recursive: true });
  for (const [file, content] of render()) {
    writeFileSync(new URL(file, DIRECTORY), content);
    console.log(`docs/images/${file}`);
  }
}
