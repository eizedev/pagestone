// Which of the operator's fonts a document and its drawings carry (carried.ts): what they print in,
// and in all drawings together no more than their limit.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  documentFonts,
  DRAWING_FONT_BYTES,
  DRAWN_FONTS_BYTES,
  type Drawing,
} from "../../../src/engine/fonts/carried.ts";
import { bodyStylesheet } from "../../../src/engine/fonts/embed.ts";
import { readFont } from "../../../src/engine/fonts/font-file.ts";
import { fontsInUse, printingIn } from "../../../src/engine/fonts/in-use.ts";
import { designOf } from "../operator-design.ts";
import { BOXES, fontFile, fontsOf, inFont, weighing } from "./own.ts";

const BOTH = fontsOf("boxes-regular.ttf", "boxes-bold.ttf");
const NONE = { named: [], lists: [] };

const faces = (source: string, fonts = BOTH) =>
  printingIn(
    inFont(BOXES),
    fonts,
    () => bodyStylesheet({ text: "Text", source }),
    () => [{ kind: "svg", text: source }],
  ).split(`font-family: "${BOXES}"`).length - 1;

const diagrams = (count: number): Drawing[] =>
  Array.from({ length: count }, () => ({ kind: "diagram", text: "flowchart LR\n A --> B" }));

/** The fonts of `families` in use, each file of `bytes`, in a document with these drawings. */
const carried = (families: string[], bytes: number, drawings: Drawing[]) => {
  const files = families.flatMap((family) =>
    [400, 700].map((weight) => ({ ...weighing(weight), family, content: Buffer.alloc(bytes) })),
  );
  const fonts = Object.fromEntries(files.map((font, i) => [`${String(i)}.ttf`, font]));
  return printingIn(
    inFont(...families),
    fonts,
    () => {
      const { drawn, leftOut } = fontsInUse() ?? {};
      const page = bodyStylesheet();
      for (const family of families) {
        const has = [...(drawn ?? [])].some((font) => font.family === family);
        assert.equal(page.includes(`font-family: "${family}"`), has, family);
      }
      return { files: drawn?.size, leftOut };
    },
    () => drawings,
  );
};

suite("what an image carries", () => {
  test("is the operator's font where its SVG names it, in the weights it prints", () => {
    assert.equal(faces(`<text font-family="Arial">Text</text>`), 0);
    assert.equal(faces(`<text font-family="${BOXES}">Text</text>`), 1);
    assert.equal(faces(`<text font-family="${BOXES}" font-weight="700">Text</text>`), 2);
  });

  test("is the operator's font while the copies of all drawings are within their limit", () => {
    // what docs/concepts/fonts.md says
    assert.equal(DRAWN_FONTS_BYTES, 8 * 1024 * 1024);
    const fits = DRAWN_FONTS_BYTES / (2 * DRAWING_FONT_BYTES);
    const at = (copies: number) => carried([BOXES], DRAWING_FONT_BYTES, diagrams(copies));
    assert.deepEqual(at(fits), { files: 2, leftOut: [] });
    assert.deepEqual(at(fits + 1), { files: 0, leftOut: [BOXES] });
    // the same report in a font of a third of the size
    const small = Math.floor(DRAWING_FONT_BYTES / 3);
    assert.deepEqual(carried([BOXES], small, diagrams(fits + 1)), { files: 2, leftOut: [] });
  });

  test("is of many families only the first ones, so one drawing stays within the limit too", () => {
    const families = Array.from({ length: 10 }, (_, i) => `Family ${String.fromCharCode(65 + i)}`);
    const { files, leftOut } = carried(families, DRAWING_FONT_BYTES, [
      { kind: "svg", text: families.join(",") },
    ]);
    assert.equal(files, 8);
    assert.deepEqual(leftOut, families.slice(4));
  });

  test("counts an SVG only for the families it names, in any case", () => {
    const drawings = [
      { kind: "svg", text: `<text font-family="family a">A</text>`, copies: 5 } as const,
    ];
    const { leftOut } = carried(["Family A", "Family B"], DRAWING_FONT_BYTES, drawings);
    assert.deepEqual(leftOut, ["Family A"]);
  });

  test("is no font over DRAWING_FONT_BYTES, for the drawing page neither", () => {
    const font = readFont(fontFile("boxes-regular.ttf"));
    const large = { "large.ttf": { ...font, content: Buffer.alloc(DRAWING_FONT_BYTES + 1) } };
    assert.equal(faces(`<text font-family="${BOXES}">Text</text>`, large), 0);
    const inDiagram = (fonts: typeof BOTH) =>
      printingIn(
        inFont(BOXES),
        fonts,
        () => bodyStylesheet().includes(BOXES),
        () => diagrams(1),
      );
    assert.ok(inDiagram(BOTH));
    assert.ok(!inDiagram(large));
    // a small bold file beside it stays out too, or all text would print in bold
    assert.ok(!inDiagram({ ...large, ...fontsOf("boxes-bold.ttf") }));
  });
});

// a family per script, and one without a bold `é`
const script = (family: string, regular: string, bold = regular) =>
  [400, 700].map((weight) => ({
    ...weighing(weight),
    family,
    widths: new Map(
      Array.from(weight === 400 ? regular : bold, (letter) => [letter.codePointAt(0) ?? 0, 1]),
    ),
  }));
const LETTERS = String.fromCharCode(...Array.from({ length: 0x5e }, (_, i) => 0x21 + i));
const SCRIPTS = Object.fromEntries(
  [
    ...script("Latin", `${LETTERS}éö`, LETTERS),
    ...script("Hanzi", `${LETTERS}国é`),
    ...script("Greek", "ωΩ"),
  ].map((font, i) => [`${String(i)}.ttf`, font]),
);
const list = (...names: string[]) => ({ $type: "fontFamily", $value: names });
const DESIGN = designOf({
  font: { family: { body: list("Latin", "Hanzi", "Greek"), heading: list("Greek", "Hanzi") } },
});
const carriedBy = (text: string, ...written: string[]) =>
  printingIn(DESIGN, SCRIPTS, () => [
    ...new Set(documentFonts(fontsInUse() ?? NONE, text, written).map(({ family }) => family)),
  ]);

suite("the operator's fonts a document carries", () => {
  test("are the families that print one of its characters, references and escapes read", () => {
    assert.deepEqual(carriedBy("<p>Plain text</p>"), ["Latin"]);
    assert.deepEqual(carriedBy("<p>国</p>"), ["Latin", "Hanzi"]);
    assert.deepEqual(carriedBy("<p>&#x56fd;</p>"), ["Latin", "Hanzi"]);
    assert.deepEqual(carriedBy("", `b::after { content: "\\56fd" }`), ["Latin", "Hanzi"]);
    assert.deepEqual(carriedBy("Ω"), ["Latin", "Greek"]);
  });

  test("hold a later family for what the bold file of an earlier one lacks", () => {
    assert.deepEqual(carriedBy("é"), ["Latin", "Hanzi"]);
  });

  test("hold what a template reads from another list of the design, or names itself", () => {
    assert.deepEqual(carriedBy("a", "h1 { font-family: var(--ps-font-family-heading) }"), [
      "Latin",
      "Hanzi",
    ]);
    assert.deepEqual(carriedBy("a", `h1 { font-family: "greek" }`), ["Latin", "Greek"]);
  });

  test("come into every diagram once one of them prints in them", () => {
    const large = Object.fromEntries(
      Object.entries(SCRIPTS).map(([name, font]) => [
        name,
        { ...font, content: Buffer.alloc(3e5) },
      ]),
    );
    const leftOut = (...texts: string[]) =>
      printingIn(
        DESIGN,
        large,
        () => fontsInUse()?.leftOut,
        () => texts.map((text) => ({ kind: "diagram", text })),
      );
    const plain = Array.from({ length: 12 }, () => "flowchart LR\n A --> B");
    assert.deepEqual(leftOut(...plain), []);
    assert.deepEqual(leftOut(...plain, "flowchart LR\n A --> 国"), ["Hanzi"]);
    assert.deepEqual(leftOut(...plain, "flowchart LR\n A --> #22269;"), ["Hanzi"]);
  });
});
