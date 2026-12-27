// Heading, text and key figure blocks as HTML, and the seam every block shares: escaped values,
// errors with the block's field and the output limit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import {
  renderBlock,
  resolveLocale,
  type Block,
  type BlockContext,
  type KpiBlock,
} from "../../../src/engine/index.ts";
import { fails } from "./helpers.ts";

const context: BlockContext = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const render = (block: Block, given: Partial<BlockContext> = {}) =>
  renderBlock(block, { ...context, ...given });

suite("heading and text", () => {
  test("a heading is h1 to h3, its text escaped", () => {
    assert.equal(
      render({ type: "heading", text: "<b>Uptime</b> & more" }),
      '<h1 class="ps-heading">&lt;b&gt;Uptime&lt;/b&gt; &amp; more</h1>',
    );
    assert.match(render({ type: "heading", text: "x", level: 3 }), /^<h3 [^>]*>x<\/h3>$/);
  });

  test("a text block is the sanitised HTML of its text", () => {
    assert.equal(
      render({ type: "text", format: "html", content: "<p onclick=x>Hi<script>1</script></p>" }),
      '<div class="ps-text"><p>Hi</p></div>',
    );
  });
});

const uptime: KpiBlock = {
  type: "kpi",
  label: "Uptime",
  value: 99.95,
  number: { style: "percent", digits: 2 },
  target: { value: 99.9, label: "Target" },
};

suite("key figures", () => {
  test("the value alone, in its format", () => {
    const plain: KpiBlock = {
      type: "kpi",
      label: "Uptime",
      value: 99.95,
      number: { style: "percent", digits: 2 },
    };
    assert.equal(
      render(plain),
      '<div class="ps-kpi"><div class="ps-kpi-label">Uptime</div><div class="ps-kpi-value">99.95%</div></div>',
    );
  });

  test("with a target: the target, the exact deviation with its sign, and whether it is met", () => {
    const html = render(uptime);
    assert.match(html, /^<div class="ps-kpi ps-kpi-met">/);
    assert.match(
      html,
      /<span class="ps-kpi-deviation"><span class="ps-kpi-arrow ps-kpi-up"><\/span>\+0\.05<span class="ps-kpi-mark"><\/span><\/span> <span class="ps-kpi-target">Target 99\.90%<\/span>/,
    );
    const lower = render({ ...uptime, target: { value: 99.9, label: "Target", better: "lower" } });
    assert.match(lower, /^<div class="ps-kpi ps-kpi-missed">/);
    // above a target where lower is better: the triangle points up, in the colour of a miss
    assert.match(lower, /"ps-kpi-arrow ps-kpi-up"/);
    const equal = render({ ...uptime, value: "99.90" });
    assert.match(equal, /ps-kpi-met.*"ps-kpi-deviation">0\.00</);
    // a miss that rounds to zero keeps its minus, so the figure says what the mark says
    const close = render({ ...uptime, value: "99.8996" });
    assert.match(close, /ps-kpi-missed.*ps-kpi-down"><\/span>-0\.00</);
  });

  test("amounts as decimal text stay exact, in the locale of numbers", () => {
    const swiss = resolveLocale({ tag: "de-CH" });
    const html = render(
      {
        type: "kpi",
        label: "Kosten",
        value: "1234567890123456789.05",
        number: { style: "currency", currency: "CHF" },
        target: { value: "1234567890123456789", label: "Budget", better: "lower" },
      },
      { locale: swiss },
    );
    assert.match(html, /CHF\u00a01&#39;234&#39;567&#39;890&#39;123&#39;456&#39;789\.05</);
    assert.match(html, /ps-kpi-missed/);
    assert.match(html, /CHF\+0\.05</);
  });
});

suite("the deviation of a percentage", () => {
  test("has the digits and the locale of the value, but no unit", () => {
    const html = render(uptime, { locale: resolveLocale({ tag: "de-DE" }) });
    assert.match(html, /"ps-kpi-value">99,95\u00a0%</);
    assert.match(html, /<\/span>\+0,05<span class="ps-kpi-mark">/);
    assert.match(html, /Target 99,90\u00a0%</);
  });
});

suite("the mark of a key figure's target", () => {
  test("a met or missed target is also marked without colour, after the deviation", () => {
    // the mark sits inside the deviation, which does not wrap, so it never stands on a line alone
    const mark =
      /<span class="ps-kpi-deviation">(<span class="ps-kpi-arrow [^"]+"><\/span>)?[^<]*<span class="ps-kpi-mark"><\/span><\/span>/;
    assert.match(render(uptime), mark);
    const missed = render({ ...uptime, target: { value: 99.9, label: "Target", better: "lower" } });
    assert.match(missed, /^<div class="ps-kpi ps-kpi-missed">/);
    assert.match(missed, mark);
    // the blocks' stylesheet draws a check in a met and a cross in a missed key figure's mark
    const css = readFileSync(
      new URL("../../../src/engine/blocks/blocks.css", import.meta.url),
      "utf8",
    );
    assert.match(css, /\.ps-kpi-deviation \{[^}]*white-space: nowrap;/);
    assert.match(css, /\.ps-kpi-met \.ps-kpi-mark::before \{[^}]*border-width: 0 /);
    assert.match(css, /\.ps-kpi-missed \.ps-kpi-mark::after \{[^}]*rotate\(-45deg\)/);
  });
});

suite("the state of a key figure", () => {
  test("shows at the value, as a triangle in the status colour, not as a coloured edge", () => {
    const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    const blocks = css("../../../src/engine/blocks/blocks.css");
    assert.match(blocks, /\.ps-kpi-met \{\s*--ps-kpi-state: var\(--ps-color-status-ok\);/);
    assert.match(blocks, /\.ps-kpi-missed \{\s*--ps-kpi-state: var\(--ps-color-status-critical\);/);
    assert.match(
      blocks,
      /\.ps-kpi-arrow\.ps-kpi-up \{\s*border-bottom: [^;]+ var\(--ps-kpi-state\);/,
    );
    assert.match(
      blocks,
      /\.ps-kpi-arrow\.ps-kpi-down \{\s*border-top: [^;]+ var\(--ps-kpi-state\);/,
    );
    // the deviation stays in the text colour: the status colours are too light for small text
    assert.match(blocks, /\.ps-kpi-deviation \{[^}]*color: var\(--ps-color-text-default\);/);
    // the block has one thin border all round, in the default line colour, and no fill
    assert.match(
      blocks,
      /\.ps-kpi \{[^}]*border: var\(--ps-border-width-default\) solid var\(--ps-color-line-default\);/,
    );
    for (const sheet of [blocks, css("../../../src/engine/templates/builtin/sla.css")]) {
      assert.doesNotMatch(sheet, /\.ps-kpi(-met|-missed)? \{[^}]*(border-(left|top)|background)/);
    }
  });
});

suite("key figures that cannot be shown", () => {
  test("a value or format the schema lets through but the renderer cannot use names its field", () => {
    fails(() => render({ ...uptime, value: "1e3" }), "block-value", "/value");
    fails(() => render({ ...uptime, value: 1e30 }), "block-value", "/value");
    fails(() => render({ ...uptime, number: { style: "currency" } }), "block-format", "/number");
    fails(
      () => render({ ...uptime, number: { style: "currency", currency: "XYZ" } }),
      "block-format",
      "/number",
    );
  });

  test("the label and the target's word are escaped", () => {
    const html = render({ ...uptime, label: "<i>", target: { value: 1, label: '"><x' } });
    assert.doesNotMatch(html, /<i>|"><x/);
  });
});

test("a block of a type that is no own renderer is refused", () => {
  for (const type of ["constructor", "__proto__", "toString"]) {
    assert.throws(() => render({ type } as unknown as Block), TypeError, type);
  }
});

test("a block over the output limit fails as a whole", () => {
  fails(
    () => render({ type: "heading", text: "x".repeat(100) }, { limits: { outputBytes: 100 } }),
    "block-too-large",
  );
});
