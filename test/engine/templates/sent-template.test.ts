// A template sent with a request as content, { extends, design }, for that print alone: it prints as the
// same files in a folder that extends the same template would, its design passes the same checks, each problem at its place in the
// request, and the operator's templates stay as they were.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { RenderRequest } from "../../../src/engine/index.ts";
import { validateDescription, validateRequest } from "../../../src/engine/schema/validate.ts";
import { BOXES, fontsOf, inFont } from "../fonts/own.ts";
import { monthly } from "../reports/own.ts";
import {
  accent,
  accentOf,
  colour,
  designOf,
  logoOf,
  PLAIN,
  points,
  printed,
} from "../operator-design.ts";
import { barsIn, design, manifest, offered } from "./look-helpers.ts";

const RED = accent(1, 0, 0);
const WIDE = designOf({
  color: { accent: colour(0, 1, 0), link: { $type: "color", $value: "{color.accent}" } },
  font: { size: { body: points(12) } },
  page: { margin: { top: points(90) } },
});

/** The template `company`, two that hold as files what the tests send, and the default one if named. */
const serving = (t: TestContext, defaultTemplate?: string) =>
  offered(
    t,
    {
      company: {
        "design.json": design(0, 0, 1),
        "logo.svg": logoOf(10),
        "template.json": manifest({ header: { logo: true } }),
      },
      formal: {
        "template.json": manifest({ extends: "sla", footer: { text: "Formal line" } }),
      },
      filed: { "design.json": JSON.stringify(WIDE) },
      customer: {
        "design.json": JSON.stringify(WIDE),
        "template.json": manifest({ extends: "company" }),
      },
    },
    defaultTemplate === undefined ? {} : { defaultTemplate },
  );

for (const defaultTemplate of [undefined, "company", "formal"]) {
  const over = defaultTemplate ?? "no default template";
  test(`prints as the same files in a folder, over ${over}`, async (t) => {
    const { print } = await serving(t, defaultTemplate);
    assert.equal(await print({ extends: "company", design: WIDE }), await print("customer"));
    assert.equal(await print({ extends: "company" }), await print("company"));
    assert.equal(await print({ extends: "report", design: WIDE }), await print("filed"));
    assert.equal(await print({}), await print(undefined));
  });
}

test("without `extends`, it lies over the default template, layout and header included", async (t) => {
  const { print } = await serving(t, "formal");
  const usual = await print(undefined);
  const sent = await print({ design: WIDE });
  for (const document of [usual, sent]) {
    assert.match(document, /<body class="ps-sla/);
    assert.match(document, /Formal line/);
  }
  assert.equal(accentOf(sent), printed(0, 1, 0));
  assert.equal(sent, await print({ extends: "formal", design: WIDE }));
  assert.match(await print({ extends: "report", design: WIDE }), /<body class="ps-report/);
});

test("changes only what it sets, and only its own print", async (t) => {
  const { print, catalogue } = await serving(t);
  const before = JSON.stringify(catalogue);
  const named = await print("company");
  const sent = await print({ extends: "company", design: RED });
  assert.equal(accentOf(sent), printed(1, 0, 0));
  assert.deepEqual(barsIn(sent), barsIn(named));
  assert.equal(await print("company"), named);
  assert.equal(JSON.stringify(catalogue), before);
});

/** The errors of a request with this template, each as its place and code. */
async function refused(t: TestContext, template: unknown) {
  const { catalogue, broken } = await offered(t, {
    company: { "design.json": design(0, 0, 1) },
    torn: { "design.json": "{" },
  });
  const fonts = fontsOf("boxes-regular.ttf");
  const options = { catalogue, brokenTemplates: broken, fonts };
  const checked = validateRequest({ ...PLAIN, template }, options);
  return checked.valid ? [] : checked.errors;
}

const margins = { page: { margin: { top: points(9000) } } };
const many: [string, object][] = Array.from({ length: 11 }, (_, group) => [
  `group${String(group)}`,
  Object.fromEntries(
    Array.from({ length: 190 }, (_each, token) => [`t${String(token)}`, points(1)]),
  ),
]);

/** What a caller may send wrong, with the place, the code and a word of the message or the hint. */
const WRONG: readonly [string, unknown, string, string, RegExp][] = [
  ["a base nobody offers", { extends: "nobody" }, "/extends", "template-unknown", /company/],
  ["a broken base", { extends: "torn" }, "/extends", "template-broken", /torn/],
  ["a path as the base", { extends: "../company" }, "/extends", "pattern", /never a path/],
  ["a layout", { layout: "x" }, "/layout", "additionalProperties", /template's folder/],
  ["a stylesheet", { css: "x" }, "/css", "additionalProperties", /template's folder/],
  ["a logo", { logo: {} }, "/logo", "additionalProperties", /template's folder/],
  ["a number", 5, "", "type", /name/],
  [
    "an unknown field of the design",
    { design: { ...RED, logo: 1 } },
    "/design/logo",
    "additionalProperties",
    /Remove it/,
  ],
  [
    "a colour as a word",
    { design: designOf({ color: { accent: { $type: "color", $value: "red" } } }) },
    "/design/tokens/color/accent/$value",
    "type",
    /components/,
  ],
  [
    "margins without room",
    { design: designOf(margins) },
    "/design/tokens/page/margin/top",
    "pageMargins",
    /margins/,
  ],
  [
    "too many tokens",
    { design: designOf(Object.fromEntries(many)) },
    "/design/tokens",
    "maxTokens",
    /2000/,
  ],
  [
    "a font without a file",
    { design: inFont("Nowhere Sans") },
    "/design/tokens/font/family/body",
    "fontMissing",
    /Inter, JetBrains Mono or Boxes TTF/,
  ],
];

for (const [what, template, place, code, word] of WRONG) {
  test(`refuses ${what} at its place, with what to do`, async (t) => {
    const errors = await refused(t, template);
    const found = errors.find(({ path }) => path === `/template${place}`);
    assert.ok(found, JSON.stringify(errors));
    if (code !== "") assert.equal(found.code, code);
    assert.match(`${found.message} ${found.hint}`, word);
  });
}

test("takes a font of the operator's, and the design of a former `tokens` as it is", async (t) => {
  assert.deepEqual(await refused(t, { design: inFont(BOXES, "Inter") }), []);
  const old = { ...PLAIN, tokens: WIDE } as unknown as RenderRequest & { tokens: unknown };
  const checked = validateRequest(old);
  assert.ok(!checked.valid);
  assert.match(checked.errors[0]?.hint ?? "", /`template\.design`/);
  const { tokens, ...rest } = old;
  assert.equal(validateRequest({ ...rest, template: { design: tokens } }).valid, true);
});

test("a name that no default token has warns at its place", async (t) => {
  const { print, warnings } = await serving(t);
  await print({ design: designOf({ color: { acccent: colour(1, 0, 0) } }) });
  const [warning] = warnings.filter(({ code }) => code === "design-token-unknown");
  assert.equal(warning?.path, "/template/design/tokens/color/acccent");
  assert.match(warning.message, /color\.accent/);
});

test("a report kept on the server names its template, and never holds one", () => {
  const checked = validateDescription({ ...monthly(), template: { design: RED } });
  assert.ok(!checked.valid);
  const [error] = checked.errors;
  assert.equal(error?.path, "/template");
  assert.match(error.hint, /only into a request/);
});
