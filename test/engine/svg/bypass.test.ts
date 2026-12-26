// Drawings that read one way for the check and another way for the browser that prints them.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { costOf, PROFILES, reason, svg } from "./cases.ts";

const RECTS = '<rect width="1" height="1"/>'.repeat(20);

suite("a stylesheet the browser would read otherwise", () => {
  // the browser reads the text of the style itself, the check read that of its elements too
  const hidden = (rule: string, element = "title") =>
    svg(`<style><${element}>/*</${element}>${rule}<${element}>*/</${element}></style>${RECTS}`);

  for (const profile of PROFILES) {
    test(`an element in a style is refused in a ${profile}`, () => {
      for (const element of ["title", "desc", "g", "style"]) {
        const drawing = hidden("rect{filter:blur(1em)}", element);
        assert.equal(reason(drawing, profile), "an element in a style", element);
      }
      assert.equal(
        reason(svg("<style>rect{fill:url(<g>#</g>http://localhost/)}</style>"), profile),
        "an element in a style",
      );
    });
  }

  test("a style without elements still passes", () => {
    assert.equal(reason(svg(`<style>rect{fill:red}</style>${RECTS}`)), "accepted");
  });
});

test("a rule that selects the root by the size it prints with costs what it draws", () => {
  const cost = (selector: string) =>
    costOf(svg(`<style>${selector}{filter:blur(1em)}</style>${RECTS}`));
  const all = cost("rect");
  // the root's viewBox is 120.5 by 40, and the image is sized to whole pixels
  assert.equal(cost('svg[width="121"] rect'), all);
  assert.equal(cost('svg[height="40"] > rect'), all);
  assert.ok(cost('svg[width="7"] rect') < all);
});
