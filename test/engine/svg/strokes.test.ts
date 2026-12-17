// What a stroke's dashes and an element's blend mode cost (svg/dashes.ts, svg/length.ts): a dash
// array draws its dashes along the whole stroke, so its cost follows the stroke's length over the
// dash period, wherever the dash array comes from.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { JSDOM } from "jsdom";
import { dashDensity, MOST_DASHES } from "../../../src/engine/svg/dashes.ts";
import { strokeLength } from "../../../src/engine/svg/length.ts";
import { DRAWING_COST, SVG_LIMITS } from "../../../src/engine/svg/limits.ts";
import { checkDrawing } from "../../../src/engine/svg/check.ts";
import { costOf, reason, svg } from "./cases.ts";

const { blend: BLEND, dashesPerElement: PER } = DRAWING_COST;

/** The cost of `inner` beyond that of the same SVG without it. */
const extra = (inner: string, base = "") => costOf(svg(base + inner)) - costOf(svg(base));

/** The stroke length of one element, parsed in an SVG document. */
function lengthOf(markup: string, fromCss = false): number {
  const { document } = new JSDOM(svg(markup), { contentType: "image/svg+xml" }).window;
  const element = document.documentElement.firstElementChild;
  assert.ok(element);
  return strokeLength(element, fromCss);
}

suite("the length of a stroke", () => {
  test("follows the shape of each basic element", () => {
    assert.equal(lengthOf('<rect width="10" height="5"/>'), 30);
    assert.equal(lengthOf('<line x1="0" y1="0" x2="3" y2="4"/>'), 5);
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
    // 10,000 long with dashes of 1 and gaps of 1: 5,000 dashes
    assert.equal(extra(`${path} stroke-dasharray="1"/>`), 1 + 5_000 / PER);
    // Chromium draws no more than a million on one stroke, which costs what a drawing may
    assert.equal(MOST_DASHES / PER, SVG_LIMITS.cost);
    assert.match(reason(svg(`${path} style="stroke-dasharray: 0.001"/>`)), /draw too much/);
    const roomy = { ...SVG_LIMITS, cost: 10 * SVG_LIMITS.cost };
    const capped = checkDrawing(svg(`${path} stroke-dasharray="0.0001"/>`), "diagram", roomy);
    assert.equal(capped.cost - costOf(svg("")), 1 + MOST_DASHES / PER);
  });

  test("a dash array counts wherever the stroke takes it from", () => {
    const line = '<line x2="1000"/>';
    const dashes = 500 / PER;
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

  test("dashed text and a shape CSS sets cost the most dashes", () => {
    assert.match(reason(svg('<g stroke-dasharray="4"><text>a</text><rect/></g>')), /draw too much/);
    const shaped = '<style>rect { width: 100000 }</style><rect stroke-dasharray="4"/>';
    assert.match(reason(svg(`${shaped}<rect/>`)), /draw too much/);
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
