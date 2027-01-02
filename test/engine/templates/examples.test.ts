// The example templates: the list names exactly the files of examples/templates/, a text on the
// accent colour can be read, and the colours of a chart stay apart, in grey print too.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { suite, test } from "node:test";
import { contrastPairs, defaultTokens } from "../../../src/engine/tokens/default.ts";
import { contrastRatio, MIN_CONTRAST } from "../../../src/engine/tokens/contrast.ts";
import { layered } from "../../../src/engine/tokens/layers.ts";
import type { ColorValue } from "../../../src/engine/tokens/values.ts";
import { readExampleFile } from "../../../src/engine/examples.ts";
import {
  TEMPLATE_EXAMPLES,
  TEMPLATE_FILES,
  templateFile,
  type TemplateExample,
} from "../../../src/engine/templates/examples.ts";
import { resolveTokens } from "../../../src/engine/tokens/dtcg.ts";
import type { TokenDocument } from "../../../src/engine/schema/types.ts";
import { difference, VISIONS } from "../charts/colour-vision.ts";

const folder = new URL("../../../examples/templates/", import.meta.url);

test("the list names every file of examples/templates/ once", () => {
  const there = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.[a-z]+$/.test(path))
    .map((path) => `templates/${path.replaceAll("\\", "/")}`);
  assert.deepEqual([...TEMPLATE_FILES].sort(), there.sort());
});

/** The colours an example template prints in, by their token's name, over its base and the default design. */
function coloursOf({ name, extends: base }: TemplateExample): ReadonlyMap<string, ColorValue> {
  const designs = [base, name]
    .filter((each) => each !== undefined)
    .map((each) => readExampleFile(templateFile(each, "design.json")))
    .map((bytes) => JSON.parse(Buffer.from(bytes).toString("utf8")) as TokenDocument);
  const standard: TokenDocument = { schemaVersion: 1, tokens: defaultTokens };
  const design = designs.reduce((under, over) => layered(under, over) ?? under, standard);
  const colours = resolveTokens(design.tokens).filter(({ type }) => type === "color");
  return new Map(colours.map(({ path, value }) => [path.join("."), value as ColorValue]));
}

const hex = ({ components }: ColorValue) =>
  `#${components
    .map((each) =>
      Math.round(each * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

// as the default colours (charts/palette.test.ts), which have eight steps of grey between them
const LEAST = { normal: 15, protanopia: 12, deuteranopia: 9, tritanopia: 10, greyscale: 4 };

for (const example of TEMPLATE_EXAMPLES) {
  suite(`the example template ${example.name}`, () => {
    const colours = coloursOf(example);
    test("keeps every text and every line readable", () => {
      for (const { fore, back, use } of contrastPairs) {
        const [a, b] = [colours.get(fore), colours.get(back)];
        assert.ok(a !== undefined && b !== undefined, `${fore} on ${back}`);
        const ratio = contrastRatio(a, b);
        assert.ok(ratio >= MIN_CONTRAST[use], `${fore} on ${back}: ${ratio.toFixed(1)}`);
      }
    });

    test("has chart colours that stay apart, in grey print and for every colour vision", () => {
      const file = JSON.parse(
        Buffer.from(readExampleFile(templateFile(example.name, "design.json"))).toString("utf8"),
      ) as { tokens: { color: { chart: Record<string, unknown> } } };
      // the first one follows the accent, without a token in the file
      const own = new Set(["1", ...Object.keys(file.tokens.color.chart)]);
      const series = [...own].map((number) =>
        hex(colours.get(`color.chart.${number}`) as ColorValue),
      );
      assert.ok(series.length >= 4);
      for (const vision of VISIONS) {
        for (const [index, a] of series.entries()) {
          for (const b of series.slice(index + 1)) {
            const apart = difference(a, b, vision);
            assert.ok(apart >= LEAST[vision], `${a} and ${b}, ${vision}: ${apart.toFixed(1)}`);
          }
        }
      }
    });
  });
}
