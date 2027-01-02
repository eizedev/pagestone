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
import { contrastPairs } from "../../../src/engine/tokens/default.ts";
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

/** The line of a key figure with a target: the text between its tags, with the mark as [met] or [missed]. */
const statusLine = (block: KpiBlock, context = {}) => {
  const html = render(block, context);
  const state = /^<div class="ps-kpi ps-kpi-(met|missed)">/.exec(html)?.[1] ?? "none";
  const line = /<div class="ps-kpi-status">(.*?)<\/div>/.exec(html)?.[1] ?? "";
  return line
    .replace('<span class="ps-kpi-mark"></span>', `[${state}]`)
    .split(/<[^>]*>/)
    .join("");
};
const against = (value: KpiBlock["value"], more: Partial<KpiBlock> = {}): KpiBlock => ({
  ...uptime,
  value,
  ...more,
});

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

suite("a key figure against its target", () => {
  test("with a target: the target, whether it is met, then the exact deviation", () => {
    assert.equal(statusLine(uptime), "Target 99.90% [met]+0.05");
    assert.equal(statusLine(against(99.72)), "Target 99.90% [missed]\u22120.18");
    const german = { locale: resolveLocale({ tag: "de-DE" }) };
    assert.equal(statusLine(against(99.72), german), "Target 99,90\u00a0% [missed]\u22120,18");
  });

  test("with lower values better, a plus is a miss and a minus is not", () => {
    const downtime = (value: number): KpiBlock => ({
      type: "kpi",
      label: "Downtime",
      value,
      target: { value: 8, label: "Target", better: "lower" },
    });
    assert.equal(statusLine(downtime(12)), "Target 8 [missed]+4");
    assert.equal(statusLine(downtime(5)), "Target 8 [met]\u22123");
  });

  test("a value exactly on its target shows the check alone", () => {
    assert.equal(statusLine(against("99.90")), "Target 99.90% [met]");
    const lower = { target: { value: 99.9, label: "Target", better: "lower" } } as const;
    assert.equal(statusLine(against(99.9, lower)), "Target 99.90% [met]");
  });

  test("a deviation that would round to zero gets the digits that show it", () => {
    assert.equal(statusLine(against(99.898)), "Target 99.90% [missed]\u22120.002");
    assert.equal(statusLine(against("99.8999996")), "Target 99.90% [missed]\u22120.0000004");
    assert.equal(statusLine(against("99.9001")), "Target 99.90% [met]+0.0001");
    // one that rounds to a digit keeps the value's
    assert.equal(statusLine(against("99.8949")), "Target 99.90% [missed]\u22120.01");
    assert.equal(
      statusLine(against("99.89999999999999999999")),
      "Target 99.90% [missed]\u22120.00000000000000000001",
    );
    const plain = (number?: KpiBlock["number"]): KpiBlock => ({
      type: "kpi",
      label: "Score",
      value: 99.9996,
      ...(number && { number }),
      target: { value: 100, label: "Target" },
    });
    // without a format, which shows up to three digits; with whole numbers; and with an amount
    assert.equal(statusLine(plain()), "Target 100 [missed]\u22120.0004");
    assert.equal(statusLine(plain({ digits: 0 })), "Target 100 [missed]\u22120.0004");
    assert.equal(
      statusLine(plain({ style: "currency", currency: "USD" })),
      "Target US$100.00 [missed]\u2212US$0.0004",
    );
  });
});

suite("the deviation of a percentage", () => {
  test("has the digits and the locale of the value, but no unit", () => {
    const html = render(uptime, { locale: resolveLocale({ tag: "de-DE" }) });
    assert.match(html, /"ps-kpi-value">99,95\u00a0%</);
    assert.match(html, /<span class="ps-kpi-mark"><\/span>\+0,05</);
    assert.match(html, /Target 99,90\u00a0%</);
  });
});

suite("the look of a key figure's target", () => {
  const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const blocks = css("../../../src/engine/blocks/blocks.css");

  test("a check or a cross says without colour whether it is met, beside the deviation", () => {
    // the mark sits inside the deviation, which does not wrap, so it never stands on a line alone
    assert.match(
      render(uptime),
      /<span class="ps-kpi-deviation"><span class="ps-kpi-mark"><\/span>[^<]+<\/span>/,
    );
    assert.match(blocks, /\.ps-kpi-deviation \{[^}]*white-space: nowrap;/);
    assert.match(blocks, /\.ps-kpi-met \.ps-kpi-mark::before \{[^}]*border-width: 0 /);
    assert.match(blocks, /\.ps-kpi-missed \.ps-kpi-mark::after \{[^}]*rotate\(-45deg\)/);
  });

  test("the mark and the deviation take the status colour, and the block no coloured edge", () => {
    for (const [state, colour] of [
      ["met", "ok"],
      ["missed", "critical"],
    ] as const) {
      const rule = new RegExp(
        `\\.ps-kpi-${state} \\.ps-kpi-deviation \\{\\s*color: var\\(--ps-color-status-${colour}\\);`,
      );
      assert.match(blocks, rule);
      // small text: its contrast is checked as text's, not as a graphic's
      const pair = contrastPairs.find(({ fore }) => fore === `color.status.${colour}`);
      assert.equal(pair?.use, "text");
    }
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
