// The order of the designs (docs/concepts/design-tokens.md#the-order-of-the-designs): the report's
// tokens over the operator's, one by one, for the stylesheet, the charts and the page alike.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chartDesign } from "../../src/engine/charts/theme.ts";
import { tokensToCss } from "../../src/engine/tokens/css.ts";
import { layered } from "../../src/engine/tokens/layers.ts";
import { smallTextWarnings } from "../../src/engine/tokens/small-text.ts";
import { validateRequest, validateTokens } from "../../src/engine/index.ts";
import { colour, designOf, PLAIN, points } from "./operator-design.ts";

/** The CSS properties of both designs together. */
function cssOf(under: object, over: object): Record<string, string> {
  const both = layered(designOf(under), designOf(over));
  assert.ok(both);
  const checked = validateTokens(both);
  assert.ok(checked.valid, JSON.stringify(checked));
  const lines = tokensToCss(both.tokens).matchAll(/(--ps-[\w-]+): ([^;]+);/g);
  return Object.fromEntries([...lines].map(([, name = "", value = ""]) => [name, value]));
}

test("with one design alone, that design prints as it is", () => {
  const design = designOf({ color: { accent: colour(1, 0, 0) } });
  assert.equal(layered(design, undefined), design);
  assert.equal(layered(undefined, design), design);
  assert.equal(layered(undefined, undefined), undefined);
});

test("the report's tokens win one by one, and the operator's others stay", () => {
  const css = cssOf(
    {
      color: { accent: colour(1, 0, 0), text: { default: colour(0, 0, 1) } },
      space: { 4: points(9) },
    },
    { color: { accent: colour(0, 1, 0) } },
  );
  const only = cssOf(
    {},
    { color: { accent: colour(0, 1, 0), text: { default: colour(0, 0, 1) } } },
  );
  assert.deepEqual(css, { ...only, "--ps-space-4": cssOf({}, { a: points(9) })["--ps-a"] });
});

test("an operator's alias follows the token the report changes, in the CSS and in charts", () => {
  const under = { color: { accent: colour(1, 0, 0), chart: { 1: { $value: "{color.accent}" } } } };
  const over = { color: { accent: colour(0, 1, 0) } };
  assert.equal(cssOf(under, over)["--ps-color-chart-1"], "var(--ps-color-accent)");
  const drawn = (tokens: object) => JSON.stringify(chartDesign(tokens as never));
  const both = layered(designOf(under), designOf(over));
  assert.equal(
    drawn(both?.tokens ?? {}),
    drawn({ color: { ...over.color, chart: { 1: colour(0, 1, 0) } } }),
  );
});

test("an operator's alias keeps its value where the report leaves no such target", () => {
  const under = { brand: { main: colour(1, 0, 0) }, color: { accent: { $value: "{brand.main}" } } };
  // a group where the operator has the token, then a token of another type
  for (const main of [{ dark: colour(0, 0, 0) }, points(3)]) {
    const css = cssOf(under, { brand: { main } });
    assert.equal(css["--ps-color-accent"], cssOf({}, { a: colour(1, 0, 0) })["--ps-a"]);
  }
});

test("a token of the operator's the report leaves no place for is left out", () => {
  const red = colour(1, 0, 0);
  const green = colour(0, 1, 0);
  for (const [under, over] of [
    [{ brand: { main: { dark: red } } }, { brand: { main: green } }],
    [{ brand: { main: red } }, { brand: { main: { dark: green } } }],
    [{ brand: { "main-dark": red } }, { brand: { main: { dark: green } } }],
  ] as const) {
    assert.deepEqual(cssOf(under, over), cssOf({}, over));
  }
});

test("the page of the operator and the margins of the report have to leave room together", () => {
  const design = designOf({ page: { width: points(200) } });
  const margins = { page: { margin: { inside: points(110), outside: points(110) } } };
  const request = { ...PLAIN, tokens: designOf(margins) };
  assert.ok(validateRequest(request).valid);
  const checked = validateRequest(request, { design });
  assert.ok(!checked.valid);
  assert.deepEqual([...new Set(checked.errors.map(({ code }) => code))], ["pageMargins"]);
  // the operator's own margins are no fault of a request without any
  assert.ok(validateRequest(PLAIN, { design }).valid);
});

test("a value that reaches the page through the operator's alias is refused at the report's token", () => {
  const through = (name: string) => ({ $value: `{${name}}` });
  const design = designOf({
    brand: { gap: points(10), text: points(9), sheet: points(600), side: points(50) },
    page: { width: through("brand.sheet"), margin: { top: through("brand.gap") } },
    font: { size: { body: through("brand.text"), h1: through("font.size.body") } },
  });
  const errorsOf = (brand: object) => {
    const checked = validateRequest({ ...PLAIN, tokens: designOf({ brand }) }, { design });
    return checked.valid ? [] : checked.errors.map(({ path, code }) => `${code} ${path}`);
  };
  assert.deepEqual(errorsOf({ gap: points(20), text: points(8), side: points(-5) }), []);
  assert.deepEqual(errorsOf({ gap: points(-1) }), ["tokenRange /tokens/tokens/brand/gap"]);
  assert.deepEqual(errorsOf({ gap: points(900) }), ["pageMargins /tokens/tokens/brand/gap"]);
  assert.deepEqual(errorsOf({ sheet: points(20) }), ["pageMargins /tokens/tokens/brand/sheet"]);
  // one token that two others follow is one fault
  assert.deepEqual(errorsOf({ text: points(-5) }), ["tokenRange /tokens/tokens/brand/text"]);
  // of another type it has no say: the operator's value prints
  assert.deepEqual(errorsOf({ gap: colour(1, 0, 0) }), []);
});

test("small text through the operator's alias warns at the report's token", () => {
  const design = designOf({
    brand: { note: points(8) },
    font: { size: { small: { $value: "{brand.note}" } } },
  });
  const paths = (tokens: object) =>
    smallTextWarnings(designOf(tokens), design).map(({ path }) => path);
  assert.deepEqual(paths({ brand: { note: points(5) } }), ["/tokens/tokens/brand/note"]);
  assert.deepEqual(paths({ brand: { note: points(8) } }), []);
  assert.deepEqual(
    smallTextWarnings(undefined, designOf({ font: { size: { small: points(5) } } })),
    [],
  );
});
