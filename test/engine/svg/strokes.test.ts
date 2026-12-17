// What a stroke's dashes and an element's blend mode cost (svg/dashes.ts, svg/length.ts): a dash
// array draws its dashes along the whole stroke, so its cost follows the stroke's length over the
// dash period, wherever the dash array comes from.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { JSDOM } from "jsdom";
import { dashDensity } from "../../../src/engine/svg/dashes.ts";
import { strokeOf } from "../../../src/engine/svg/length.ts";
import { DRAWING_COST } from "../../../src/engine/svg/limits.ts";
import { costOf, reason, svg } from "./cases.ts";

const { blend: BLEND, dashesPerElement: PER, partsPerElement: PARTS } = DRAWING_COST;
/** What reading a short dash array costs each stroke that takes it. */
const LIST = Math.ceil(1 / PARTS);

/** The cost of `inner` beyond that of the same SVG without it. */
const extra = (inner: string, base = "") => costOf(svg(base + inner)) - costOf(svg(base));

/** The stroke of one element, parsed in an SVG document. */
function strokeOfMarkup(markup: string, unknown = false) {
  const { document } = new JSDOM(svg(markup), { contentType: "image/svg+xml" }).window;
  const element = document.documentElement.firstElementChild;
  assert.ok(element);
  return strokeOf(element, unknown);
}

/** The stroke length of one element. */
const lengthOf = (markup: string, unknown = false) => strokeOfMarkup(markup, unknown).length;

suite("the length of a stroke", () => {
  test("follows the shape of each basic element", () => {
    assert.equal(lengthOf('<rect width="10" height="5"/>'), 30);
    assert.equal(lengthOf('<line x1="0" y1="0" x2="3" y2="4"/>'), 5);
    // a coordinate keeps its sign: this line is 10,000 long
    assert.equal(lengthOf('<line x1="-5000" x2="5000"/>'), 10_000);
    assert.equal(lengthOf('<polyline points="0,0 3,4 3,10"/>'), 11);
    assert.equal(lengthOf('<polygon points="0,0 3,4 3,0"/>'), 12);
    assert.equal(lengthOf('<circle r="1"/>'), 2 * Math.PI);
    assert.equal(lengthOf('<ellipse rx="1" ry="3"/>'), 6 * Math.PI);
    // an absolute unit is converted to pixels: 101.6 quarter-millimetres are an inch, 96 pixels
    assert.ok(Math.abs(lengthOf('<rect width="101.6q" height="0"/>') - 192) < 1e-9);
  });

  test("of path data, takes each command, relative ones and closing lines", () => {
    assert.equal(lengthOf('<path d="M0 0 H10 V10 h-10 z"/>'), 40);
    // pairs after a move draw lines
    assert.equal(lengthOf('<path d="m0 0 3 4 3 4"/>'), 10);
  });

  test("counts the subpaths, where the dashes start again", () => {
    assert.deepEqual(strokeOfMarkup('<line x2="1"/>'), { length: 1, subpaths: 1 });
    assert.equal(strokeOfMarkup('<path d="M0 0h1 M5 5h1 z"/>').subpaths, 3);
  });

  test("of a curve, is never less than the curve itself", () => {
    // a cubic through its control points; a quarter circle of radius 10 is 15.7 long
    assert.ok(lengthOf('<path d="M0 0 C5.5 0 10 4.5 10 10"/>') >= 5 * Math.PI);
    // a smooth curve mirrors the control point of the curve before, here 100 away
    assert.ok(lengthOf('<path d="M0 0 C0 0 0 -100 0 0 S0 0 0 0"/>') >= 300);
    // an arc counts its whole ellipse, its radii scaled up to reach its end, flags written together
    assert.ok(lengthOf('<path d="M0 0 a1 1 0 01 100 0"/>') >= 50 * Math.PI);
    assert.ok(lengthOf('<path d="M0 0 A50 50 0 1 1 0 1"/>') >= 100 * Math.PI);
  });

  test("is unknown for text, path data the check cannot read, relative units and CSS shapes", () => {
    assert.equal(lengthOf("<text>dashed</text>"), Infinity);
    assert.equal(lengthOf('<path d="M0 0 L1"/>'), Infinity);
    // a number after a close repeats no command: it is no path, and must not hold the check
    assert.equal(lengthOf('<path d="M0 0 L1 1 z 5"/>'), Infinity);
    // coordinates that overflow, whose difference is not a number
    assert.equal(lengthOf('<path d="M1e999 0 L1e999 5"/>'), Infinity);
    assert.equal(lengthOf('<line x1="1e999" x2="1e999" y2="5"/>'), Infinity);
    assert.equal(lengthOf('<rect width="100%" height="1"/>'), Infinity);
    assert.equal(lengthOf('<rect width="1" height="1"/>', true), Infinity);
  });

  test("takes a longer pathLength, which scales the dashes", () => {
    assert.equal(lengthOf('<line x2="1" pathLength="1000"/>'), 1000);
  });
});

suite("what dashes cost", () => {
  test("a dash array draws half its entries per period, an odd list doubled", () => {
    assert.equal(dashDensity("1 1"), 0.5);
    assert.equal(dashDensity("1"), 0.5);
    assert.equal(dashDensity("1, 2, 1"), 3 / 8);
    assert.equal(dashDensity("0 0"), 0);
    assert.equal(dashDensity("none"), 0);
    assert.equal(dashDensity("1em"), Infinity);
    assert.equal(dashDensity("9,5!important"), 1 / 14);
  });

  test("a dashed stroke costs its dashes, so a few bytes no longer stand for millions", () => {
    const path = '<path d="M0 0 H10000"';
    assert.equal(extra(`${path}/>`), 1);
    // 10,000 long with dashes of 1 and gaps of 1: 5,000 dashes, and one where the subpath starts
    assert.equal(extra(`${path} stroke-dasharray="1"/>`), 1 + Math.ceil(5_001 / PER) + LIST);
    // a million dashes cost what a drawing may
    assert.match(reason(svg(`${path} style="stroke-dasharray: 0.005"/>`)), /draw too much/);
    // each tiny subpath draws a dash of its own
    const pieces = '<path d="' + "M0 0h.001".repeat(2_000) + '"';
    const plain = extra(`${pieces}/>`);
    assert.equal(extra(`${pieces} stroke-dasharray="1"/>`) - plain, Math.ceil(2_001 / PER) + LIST);
  });

  test("a dash array of any length is read for each stroke it dashes", () => {
    // Chromium reads every entry for each stroke: 5,000 strokes took 3.3 s more with a list of
    // 100,000 entries than with one of 64
    const list = "2 3 ".repeat(1_000);
    const line = '<line x2="1"/>';
    const one = extra(`<style>line { stroke-dasharray: ${list} }</style>${line}`);
    const two = extra(`<style>line { stroke-dasharray: ${list} }</style>${line}${line}`);
    assert.equal(two - one, 1 + Math.ceil(1 / PER) + Math.ceil(2_000 / PARTS));
    // a group passes the list to each stroke in it, and a use to what it draws
    const group = (inner: string) => `<g stroke-dasharray="${list}">${inner}</g>`;
    assert.equal(extra(group(line + line)) - extra(group(line)), two - one);
    const defs = `<defs><line id="l" x2="1"/></defs>`;
    const used = extra(`<use href="#l" stroke-dasharray="${list}"/>`, defs);
    assert.ok(used >= Math.ceil(2_000 / PARTS));
    // text reads a list that dashes nothing too
    const zeros = "0 ".repeat(1_000);
    assert.equal(extra(`<text stroke-dasharray="${zeros}">a</text>`), 1 + 2 + 2);
    // a list that dashes nothing is still read
    assert.equal(
      extra(`${line.replace("/>", ` stroke-dasharray="${"0 ".repeat(1_000)}"/>`)}`),
      1 + 2 + 2,
    );
  });

  test("a dash array counts wherever the stroke takes it from", () => {
    const line = '<line x2="1000"/>';
    // 500 dashes, and one where the line starts
    const dashes = Math.ceil(501 / PER) + LIST;
    // inherited from a group, from a rule that matches, from a rule for every element; the group
    // and the style element count one each
    assert.equal(extra(`<g stroke-dasharray="1">${line}</g>`), 2 + dashes);
    assert.equal(extra(`<style>line { stroke-dasharray: 1 }</style>${line}`), 2 + dashes);
    assert.equal(
      extra(`<style>@media print { line { stroke-dasharray: 1 } }</style>${line}`),
      2 + dashes,
    );
    // a use passes its dash array to what it draws
    const defs = `<defs>${line.replace("<line", '<line id="l"')}</defs>`;
    assert.ok(extra('<use href="#l" stroke-dasharray="1"/>', defs) >= 2 + dashes);
  });
});

suite("the dashed strokes the check refuses", () => {
  test("dashed text, a shape CSS sets and a non-scaling stroke are refused", () => {
    // a dashed path beside a label it does not dash costs its dashes alone
    const labelled = '<path d="M0 0 H1000" stroke-dasharray="1"/><text>label</text>';
    // the path and the text count one each
    assert.equal(extra(labelled), 2 + Math.ceil(501 / PER) + LIST);
    assert.match(
      reason(svg('<g stroke-dasharray="4"><text>a</text></g>')),
      /length it cannot know/,
    );
    const shaped = '<style>rect { width: 100000 }</style><rect stroke-dasharray="4"/>';
    assert.match(reason(svg(shaped)), /length it cannot know/);
    // a non-scaling stroke dashes at its size on the page, which a transform makes any size
    const unscaled = '<line x2="8" stroke-dasharray="1" transform="scale(1000)"';
    assert.match(
      reason(svg(`${unscaled} vector-effect="non-scaling-stroke"/>`)),
      /length it cannot know/,
    );
    assert.match(
      reason(svg(`${unscaled} style="vector-effect: non-scaling-stroke"/>`)),
      /length it cannot know/,
    );
    assert.equal(extra(`${unscaled} vector-effect="none"/>`), 2 + LIST);
  });

  test("a comment between a property and its colon hides nothing", () => {
    // Chromium reads the comment as a space
    const long = '<path d="M0 0 H100000" style="';
    assert.match(reason(svg(`${long}stroke-dasharray/**/:0.01"/>`)), /draw too much/);
    const unscaled =
      '<line x2="8" stroke-dasharray="1" style="vector-effect/**/:non-scaling-stroke"/>';
    assert.match(reason(svg(unscaled)), /length it cannot know/);
    const shaped = '<rect stroke-dasharray="4" style="width/**/:100000"/>';
    assert.match(reason(svg(shaped)), /length it cannot know/);
    assert.equal(extra('<rect style="mix-blend-mode/**/:multiply"/>'), 1 + BLEND);
  });

  test("a stroke whose length overflows is refused", () => {
    const dashed = '<path d="M1e999 0 L1e999 5" stroke-dasharray="1"/>';
    assert.match(reason(svg(dashed)), /length it cannot know/);
  });
});

suite("what blend modes cost", () => {
  test("a blend mode costs as a filter function does, from an attribute, a style or a rule", () => {
    assert.equal(extra('<rect mix-blend-mode="multiply"/>'), 1 + BLEND);
    assert.equal(extra('<rect style="mix-blend-mode: screen"/>'), 1 + BLEND);
    assert.equal(extra("<style>rect { mix-blend-mode: multiply }</style><rect/>"), 2 + BLEND);
    assert.equal(extra('<rect style="mix-blend-mode: normal"/>'), 1);
  });
});
