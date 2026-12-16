// The drawing cost: what an SVG costs Chromium to print, in units of one plain element drawn once
// (svg/limits.ts). Each case pins how a part of a drawing is weighed, and the bypasses pin that
// what Chromium draws more often is never weighed less.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DRAWING_COST, SVG_LIMITS } from "../../../src/engine/svg/limits.ts";
import { costOf, reason, svg } from "./cases.ts";

const { filter: FILTER, mask: MASK, pattern: PATTERN } = DRAWING_COST;
const BLUR = '<filter id="f"><feGaussianBlur stdDeviation="2"/></filter>';

/** The cost of `inner` beyond that of the same SVG without it. */
const extra = (inner: string, base = "") => costOf(svg(base + inner)) - costOf(svg(base));

suite("what drawing costs", () => {
  test("a plain element costs one, and every use draws its target again", () => {
    assert.equal(extra('<rect width="1" height="1"/>'), 1);
    const group = '<defs><g id="g"><rect/><rect/></g></defs>';
    // the use, and the group with its two rects
    assert.equal(extra('<use href="#g"/>', group), 1 + 3);
  });

  test("a filter costs its primitives each time it applies, and its own elements", () => {
    // the rect, the filter element and its primitive drawn for it, and one application
    assert.equal(extra('<rect filter="url(#f)"/>', BLUR), 1 + 2 + FILTER);
    assert.equal(
      extra('<rect style="filter: blur(1em) drop-shadow(0 0 1em red)"/>'),
      1 + 2 * FILTER,
    );
  });

  test("a mask and a pattern cost more than the elements they hold", () => {
    const mask = '<mask id="m"><rect/></mask>';
    assert.equal(extra('<rect mask="url(#m)"/>', mask), 1 + 2 + MASK);
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    assert.equal(extra('<rect fill="url(#p)"/>', pattern), 1 + 2 + PATTERN);
  });

  test("a reference to nothing draws nothing", () => {
    assert.equal(extra('<rect fill="url(#gone)" filter="url(#gone)"/>'), 1);
  });
});

suite("what a stylesheet costs", () => {
  test("a rule's filter costs for each element it matches, and nothing where it matches none", () => {
    const rule = "<style>.node rect { filter: drop-shadow(0 0 1em gray) }</style>";
    const nodes = '<g class="node"><rect/></g>'.repeat(5);
    assert.equal(extra(nodes, rule), 5 * (2 + FILTER));
    // as Mermaid writes them: rules for a look the diagram does not use
    const neo = '<style>[data-look="neo"].node rect { filter: drop-shadow(0 0 1em gray) }</style>';
    assert.equal(extra(nodes, neo), 5 * 2);
  });

  test("a rule the check cannot place costs for every element", () => {
    const rule = "<style>rect:nth-child(2n) { filter: blur(1em) }</style>";
    assert.ok(extra("<rect/>".repeat(5), rule) >= 5 * (1 + FILTER));
  });

  test("an animation's keyframes cost for every element", () => {
    const keyframes = "<style>@keyframes k { to { filter: blur(1em) } }</style>";
    assert.ok(extra("<rect/>".repeat(5), keyframes) >= 5 * (1 + FILTER));
  });

  test("a fill a child inherits costs the child too", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const group = `<g fill="url(#p)">${"<rect/>".repeat(5)}</g>`;
    assert.ok(extra(group, pattern) >= 6 * PATTERN);
  });

  test("a use paints each element of its target with its own fill", () => {
    const defs =
      '<pattern id="p" width="1" height="1"><rect/></pattern><defs><g id="g"><rect/><rect/></g></defs>';
    assert.ok(extra('<use href="#g" fill="url(#p)"/>', defs) >= 4 * PATTERN);
  });
});

suite("what is never weighed less than Chromium draws", () => {
  test("many uses of a small filtered group are refused before printing", () => {
    // the drawing from the report on the print budget (#126): reused filtered elements
    const drawing = svg(
      `<defs><filter id="f"><feGaussianBlur stdDeviation="1"/></filter>` +
        `<g id="a" filter="url(#f)"><rect width="20" height="20"/></g></defs>` +
        '<use href="#a"/>'.repeat(9900),
    );
    assert.equal(reason(drawing), "references that draw too much");
  });

  test("a filter listed many times on one element costs each time", () => {
    const list = Array.from({ length: 100 }, () => "url(#f)").join(" ");
    assert.ok(extra(`<rect style="filter: ${list}"/>`, BLUR) >= 100 * FILTER);
  });

  test("filter functions in a custom property of a style attribute are refused", () => {
    const functions = Array.from({ length: 100 }, () => "blur(1em)").join(" ");
    const drawing = `<g style="--f: ${functions}"><rect style="filter: var(--f)"/></g>`;
    assert.equal(reason(svg(drawing)), "a custom property that draws");
  });

  test("a rule that unsets a fill does not hide an inherited pattern", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const drawing = `<style>rect { fill: unset }</style><g fill="url(#p)">${"<rect fill='red'/>".repeat(5)}</g>`;
    assert.ok(extra(drawing, pattern) >= 6 * PATTERN);
  });

  test("a brace in a style attribute does not fake a fill of its own", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const drawing = `<g fill="url(#p)">${'<rect style="x:{; fill: red}"/>'.repeat(5)}</g>`;
    assert.ok(extra(drawing, pattern) >= 6 * PATTERN);
  });

  test("a filter or mask that inherits is refused", () => {
    for (const style of ["filter: inherit", "mask: inherit", "all: inherit"]) {
      assert.equal(
        reason(svg(`${BLUR}<g filter="url(#f)"><rect style="${style}"/></g>`)),
        "a filter or mask that inherits",
      );
    }
  });

  test("a loop through a stylesheet draws nothing inside its own target", () => {
    const drawing =
      '<style>g { clip-path: url(#c) }</style><clipPath id="c"><g><rect/></g></clipPath><g/>';
    assert.notEqual(reason(svg(drawing)), "a reference loop");
  });

  test("the cost limit holds for one drawing", () => {
    const filtered = '<rect style="filter: blur(1em)"/>'.repeat(
      Math.floor(SVG_LIMITS.cost / (1 + FILTER)) + 1,
    );
    assert.equal(reason(svg(filtered)), "references that draw too much");
  });
});

suite("what a reference written twice may not hide", () => {
  const COSTLY =
    '<filter id="e"><feTurbulence baseFrequency="0.1"/></filter><filter id="c"><feOffset/></filter>';

  test("an attribute and a style each name a filter: the costlier one counts", () => {
    const rects = (rect: string) => svg(COSTLY + rect.repeat(10));
    assert.equal(
      reason(rects('<rect filter="url(#c)" style="filter: url(#e)"/>')),
      "references that draw too much",
    );
  });

  test("a use with an href and an xlink:href: the larger target counts", () => {
    const defs = `<defs><rect id="small"/><g id="big">${"<rect/>".repeat(100)}</g></defs>`;
    const uses = '<use xlink:href="#small" href="#big"/>'.repeat(600);
    assert.equal(
      reason(svg(defs + uses, 'xmlns:xlink="http://www.w3.org/1999/xlink"')),
      "references that draw too much",
    );
  });

  test("a use with another reference before its href still paints all of its target", () => {
    const defs =
      '<pattern id="p" width="1" height="1"><rect/></pattern><clipPath id="c"><rect/></clipPath>' +
      `<defs><g id="g">${"<rect/>".repeat(300)}</g></defs>`;
    const uses = '<use clip-path="url(#c)" href="#g" fill="url(#p)"/>'.repeat(50);
    assert.equal(reason(svg(defs + uses)), "references that draw too much");
  });

  test("a comment inside a selector does not hide the elements it matches", () => {
    const rule = `<style>rect/**/.a { filter: url(#e) }</style>${COSTLY}`;
    assert.equal(
      reason(svg(rule + '<rect class="a"/>'.repeat(10))),
      "references that draw too much",
    );
  });
});

suite("what keeps the check itself quick", () => {
  test("many rules for one element, and many for elements inside their own target", () => {
    const start = performance.now();
    const rules = "g{filter:url(#f)}".repeat(60_000);
    assert.equal(
      reason(svg(`<style>${rules}</style>${BLUR}<g/>`)),
      "references that draw too much",
    );
    // a rule the check cannot place references the group every element inside it is drawn with
    const loose = ":x{a:url(#t)}".repeat(2000);
    reason(svg(`<style>${loose}</style><g id="t">${"<g/>".repeat(48_000)}</g>`));
    // both took over ten seconds when each rule was kept as a copy of its own
    assert.ok(performance.now() - start < 5000);
  });

  test("an attribute with more references than a call takes, a selector jsdom cannot read", () => {
    const list = "url(#f)".repeat(200_000);
    assert.equal(reason(svg(`${BLUR}<rect filter="${list}"/>`)), "references that draw too much");
    assert.equal(reason(svg(`<style>.1a { filter: url(#f) }</style>${BLUR}<rect/>`)), "accepted");
  });
});
