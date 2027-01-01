// The fonts a document prints in (in-use.ts): every width is measured in the font that prints, for
// this document alone, and the bundled fonts stand behind the operator's in its design.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { fontNeeds } from "../../../src/engine/fonts/embed.ts";
import type { OperatorFonts } from "../../../src/engine/fonts/folder.ts";
import { incompleteFamilies, printingIn } from "../../../src/engine/fonts/in-use.ts";
import { tabularWidth, textWidth } from "../../../src/engine/fonts/metrics.ts";
import { designOf } from "../operator-design.ts";
import { BOXES, fontsOf, inFont, weighing } from "./own.ts";

const BOTH = fontsOf("boxes-regular.ttf", "boxes-bold.ttf");
const text = "Warehouse";
const em = (ems: number) => text.length * ems;
const near = (actual: number, expected: number) => {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${String(actual)}, not ${String(expected)}`);
};

suite("measuring", () => {
  test("takes the operator's font inside its document, and Inter outside", async () => {
    const inter = textWidth(text, 1, "regular");
    await printingIn(inFont(BOXES), BOTH, async () => {
      near(textWidth(text, 1, "regular"), em(0.9));
      near(textWidth(text, 1, "bold"), em(1));
      near(tabularWidth("bold"), 1);
      // what runs beside it is another document, and what it waits for is its own
      await new Promise((resolve) => setImmediate(resolve));
      near(textWidth(text, 1, "regular"), em(0.9));
    });
    assert.equal(textWidth(text, 1, "regular"), inter);
    printingIn(inFont("Inter"), BOTH, () => {
      assert.equal(textWidth(text, 1, "regular"), inter);
    });
    printingIn(undefined, BOTH, () => {
      assert.equal(textWidth(text, 1, "regular"), inter);
    });
  });

  test("takes a bundled font's width for a character the font lacks", () => {
    const letter = textWidth("Ł", 1, "regular");
    printingIn(inFont(BOXES), BOTH, () => {
      near(textWidth("AŁ国", 1, "regular"), 0.9 + letter + 1);
    });
  });

  test("takes the regular face for a bold the family lacks, as Chromium draws it", () => {
    printingIn(inFont(BOXES), fontsOf("boxes-regular.ttf"), () => {
      near(textWidth(text, 1, "bold"), em(0.9));
    });
  });

  test("takes the family without regard to case, as CSS does", () => {
    printingIn(inFont("boxes ttf"), BOTH, () => {
      near(textWidth(text, 1, "regular"), em(0.9));
    });
  });
});

suite("the design", () => {
  const listOf = (names: string[], fonts: OperatorFonts = BOTH) =>
    printingIn(inFont(...names), fonts, (design) => {
      const { font } = design?.tokens as { font: { family: { body: { $value: string[] } } } };
      return font.family.body.$value;
    });

  test("gets the bundled fonts behind the operator's, before what only some machines have", () => {
    assert.deepEqual(listOf([BOXES]), [BOXES, "Inter", "DejaVu Sans"]);
    assert.deepEqual(listOf([BOXES, "Arial"]), [BOXES, "Inter", "DejaVu Sans", "Arial"]);
    assert.deepEqual(listOf([BOXES, "Inter", "serif"]), [BOXES, "Inter", "DejaVu Sans", "serif"]);
  });

  test("keeps a list that names none of them", () => {
    assert.deepEqual(listOf(["Arial", "serif"]), ["Arial", "serif"]);
    assert.deepEqual(listOf([BOXES], {}), [BOXES]);
  });

  test("keeps JetBrains Mono behind a font for code", () => {
    const design = designOf({ font: { family: { mono: { $type: "fontFamily", $value: BOXES } } } });
    const printed = printingIn(design, BOTH, (each) => JSON.stringify(each));
    assert.ok(printed.includes(JSON.stringify([BOXES, "JetBrains Mono", "DejaVu Sans"])), printed);
  });
});

test("a weight takes the face CSS takes", () => {
  // each face's width tells which one it is
  const facesOf = (...weights: number[]) =>
    Object.fromEntries(
      weights.map((weight) => [
        String(weight),
        { ...weighing(weight), widths: new Map([[65, weight]]) },
      ]),
    );
  const chosen = (wanted: number, fonts = facesOf(300, 500, 600, 900)) => {
    const design = designOf({
      font: {
        family: { body: { $type: "fontFamily", $value: BOXES } },
        weight: { bold: { $type: "fontWeight", $value: wanted } },
      },
    });
    return printingIn(design, fonts, () => textWidth("A", 1, "bold"));
  };
  const wanted = [200, 400, 500, 550, 700, 950];
  assert.deepEqual(
    wanted.map((weight) => chosen(weight)),
    [300, 500, 500, 600, 900, 900],
  );
  assert.equal(chosen(400, facesOf(300, 700)), 300);
  assert.equal(chosen(400, facesOf(700)), 700);
});

test("a family that lacks a weight is named", () => {
  assert.deepEqual(incompleteFamilies(BOTH), []);
  const lacking = fontsOf("boxes-regular.ttf", "boxes-bold.otf");
  assert.deepEqual(incompleteFamilies(lacking), [
    { family: BOXES, lacks: "bold" },
    { family: "Boxes OTF", lacks: "regular" },
  ]);
});

test("a character the operator's font has is not missing", () => {
  const hanzi = { "a.ttf": { ...weighing(400), widths: new Map([[0x56fd, 1]]) } };
  assert.equal(fontNeeds("国").missing, 1);
  printingIn(inFont(BOXES), hanzi, () => {
    assert.equal(fontNeeds("国").missing, 0);
  });
});
