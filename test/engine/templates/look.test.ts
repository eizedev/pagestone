// The look of a template (docs/concepts/templates.md): every file of its folder is optional, one
// template extends another value by value, and the default template's look lies under all of them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { listTemplates } from "../../../src/engine/templates/list.ts";
import { withTemplateFolder } from "../../../src/engine/templates/folder.ts";
import { accentOf, colour, designOf, logoOf, printed } from "../operator-design.ts";
import { barsIn, design, manifest, offered, REPORT } from "./look-helpers.ts";
import { QUARTERLY, type TemplateFiles } from "./own.ts";

const RED = printed(1, 0, 0);
const GREEN = printed(0, 1, 0);

const COMPANY = {
  "design.json": design(1, 0, 0),
  "logo.svg": logoOf(10),
  "stamp.svg": logoOf(33),
  "layout.css": '.ps-section-title { background: url("stamp.svg"); }',
  "template.json": manifest({
    description: "The company",
    header: { logo: true, text: "Example Ltd" },
    footer: { text: 'A "quoted" } line' },
  }),
};

const styleOf = (html: string) => html.slice(0, html.indexOf("<body"));
const bodyOf = (html: string) => html.slice(html.indexOf("<body"));

test("a folder with only a design and a logo is a whole template", async (t) => {
  const { "design.json": colours, "logo.svg": logo } = COMPANY;
  const { print, broken } = await offered(t, {
    company: { "design.json": colours, "logo.svg": logo },
  });
  assert.deepEqual(broken, []);
  const html = await print("company");
  assert.equal(accentOf(html), RED);
  assert.deepEqual(barsIn(bodyOf(html)), [10]);
  assert.match(html, /class="ps-report"/);
});

test("one that extends another over two steps holds only what differs", async (t) => {
  const { print, catalogue } = await offered(t, {
    company: COMPANY,
    customer: { "design.json": design(0, 1, 0), "template.json": manifest({ extends: "company" }) },
    project: {
      "logo.svg": logoOf(20),
      "stamp.svg": logoOf(44),
      "template.json": manifest({ extends: "customer", footer: { text: "" } }),
    },
  });
  const html = await print("project");
  assert.equal(accentOf(html), GREEN);
  // the CSS is the company's, the picture it names and the header's logo are the project's
  assert.deepEqual(barsIn(styleOf(html)).sort(), [20, 44]);
  assert.deepEqual(barsIn(bodyOf(html)), [20]);
  assert.match(html, /@top-right \{[^}]*content: "Example Ltd"/);
  assert.doesNotMatch(html, /@bottom-left \{\s*content: "/);
  assert.deepEqual(barsIn(bodyOf(await print("customer"))), [10]);
  assert.deepEqual(listTemplates({ catalogue, default: "company" }).templates.slice(-3), [
    {
      name: "company",
      description: "The company",
      builtin: false,
      extends: "report",
      default: true,
    },
    { name: "customer", builtin: false, extends: "company" },
    { name: "project", builtin: false, extends: "customer" },
  ]);
});

test("the default template's look lies under every other one, its layout under none", async (t) => {
  const { print } = await offered(
    t,
    { company: COMPANY, quarterly: QUARTERLY },
    { defaultTemplate: "company" },
  );
  for (const name of ["invoice", "sla", "report-landscape", "quarterly"]) {
    const html = await print(name);
    assert.equal(accentOf(html), RED, name);
    assert.deepEqual(barsIn(bodyOf(html)), [10], name);
    assert.match(html, /@top-right \{[^}]*content: "Example Ltd"/, name);
    assert.deepEqual(barsIn(styleOf(html)), [10], `${name} has the CSS of the default template`);
  }
});

test("a header's and a footer's text prints as text, on every page but a cover", async (t) => {
  const { print, warnings } = await offered(t, { company: COMPANY });
  const html = await print("company");
  assert.match(html, /@bottom-left \{\s*content: "A \\22 quoted\\22 {2}\\7d {2}line"/);
  assert.match(html, /@page ps-cover \{\s*@top-right \{\s*content: none;/);
  assert.deepEqual(warnings, []);
});

test("a header's text without room beside the title is cut with a warning", async (t) => {
  const text = "Example Ltd, 1 Example Street, Exampletown, telephone 555 0100";
  const { print, warnings } = await offered(t, {
    company: { ...COMPANY, "template.json": manifest({ header: { logo: true, text } }) },
  });
  const title = "The service levels of every region in the third quarter with all its months";
  const shown = /@top-right \{\s*content: "([^"]*)"/.exec(
    await print("company", { ...REPORT, title }),
  )?.[1];
  assert.match(shown ?? "", /^Example.*\\2026 ?$/);
  assert.deepEqual(
    warnings.map(({ code }) => code),
    ["page-line-cut"],
  );
});

test("a header's logo at the left moves the title to the right, in every template", async (t) => {
  const files = {
    ...COMPANY,
    "template.json": manifest({ header: { logo: "left", text: "Ltd" } }),
  };
  const { print, warnings } = await offered(t, { company: files }, { defaultTemplate: "company" });
  const title = `Level ${"x".repeat(90)}`;
  for (const name of ["report", "invoice", "report-landscape"]) {
    const html = await print(name, { ...REPORT, title });
    const line = html.slice(html.lastIndexOf("@page {"));
    assert.match(line, /^@page \{\s*@top-left \{\s*content: "Ltd";[^}]*left 0 bottom/, name);
    assert.match(line, /@top-right \{\s*content: "Level x{73}\\2026 ";/, name);
    // the first page has the title as its headline, and the logo all the same
    assert.match(
      line,
      /@page :first \{\s*@top-left \{\s*content: "Ltd" !important;\s*\}\s*@top-right \{\s*content: none/,
    );
    assert.match(line, /@page ps-cover \{[^@]*@top-right[^@]*@bottom-left[^@]*@top-left/, name);
    assert.deepEqual(barsIn(line.slice(0, line.indexOf("</style>"))), [10], name);
  }
  assert.deepEqual(warnings, []);
});

test("the heading colour reaches the headings of every template, and none without it", async (t) => {
  const heading = JSON.stringify(designOf({ color: { text: { heading: colour(0, 1, 0) } } }));
  const { print } = await offered(
    t,
    { company: { "design.json": heading }, plain: { "design.json": design(1, 0, 0) } },
    { defaultTemplate: "company" },
  );
  const set = ":root { --ps-heading-set: var(--ps-color-text-heading);";
  for (const name of ["invoice", "sla"]) assert.ok((await print(name)).includes(set), name);
  const other = await offered(t, { plain: { "design.json": design(1, 0, 0) } });
  assert.ok(!(await other.print("plain")).includes(set));
});

test("a layout of its own keeps the base's look and places a picture by its name", async (t) => {
  const { print } = await offered(t, {
    company: COMPANY,
    own: {
      "layout.liquid":
        '<!doctype html><html lang="{{ lang }}"><head><style>{{ stylesheet | raw }}</style></head><body><img src="{{ "stamp.svg" | picture }}" alt=""></body></html>',
      "template.json": manifest({ extends: "company" }),
    },
  });
  const html = await print("own");
  assert.deepEqual(barsIn(bodyOf(html)), [33]);
  assert.equal(accentOf(html), RED);
});

test("every problem of a folder is named at once, each with its file and place", async (t) => {
  const { broken } = await offered(t, {
    company: {
      "design.json": JSON.stringify(designOf({ color: { accent: "red" } })),
      "logo.png": "no picture",
      "logo.svg": logoOf(1),
      "layout.css": '/* one */\nh1 { background: url("stemp.svg") }',
      "template.json": manifest({ header: { text: "two\nlines" } }),
    },
    other: { "layout.css": "h1 {}\nh2 { background: url(stemp.svg) }", "typo.css": "" },
  });
  const all = broken.map(({ file, problems }) =>
    problems.map((problem) => `${problem.file ?? file} ${problem.message}`).sort(),
  );
  const [company = [], other = []] = all;
  assert.match(company.join("\n"), /company\/logo\.png It is no PNG, JPEG or SVG file/);
  assert.match(
    company.join("\n"),
    /company\/template\.json Its header has a text that holds a line/,
  );
  assert.match(other.join("\n"), /other\/layout\.css Line 2 names the picture "stemp\.svg"/);
  assert.match(other.join("\n"), /other\/typo\.css Nothing uses it/);
});

const BASES: readonly [what: string, files: TemplateFiles, name: string, message: RegExp][] = [
  [
    "a name no template has",
    { a: { "template.json": manifest({ extends: "nobody" }) } },
    "a",
    /a\/template\.json: It extends nobody, which does not exist\. Use .*report/,
  ],
  [
    "a circle",
    {
      a: { "template.json": manifest({ extends: "b" }) },
      b: { "template.json": manifest({ extends: "a" }) },
    },
    "a",
    /extends goes in a circle/,
  ],
  [
    "a broken template",
    { a: { "design.json": "{" }, b: { "template.json": manifest({ extends: "a" }) } },
    "b",
    /b\/template\.json: It extends a, which is broken, a\/design\.json: The file is not JSON/,
  ],
  [
    "too many steps",
    Object.fromEntries(
      Array.from({ length: 6 }, (_, step) => [
        `s${String(step)}`,
        { "template.json": manifest({ extends: step === 0 ? "report" : `s${String(step - 1)}` }) },
      ]),
    ),
    "s5",
    /builds on 6 templates, one over the other: the most are 5/,
  ],
];
for (const [what, files, name, message] of BASES) {
  test(`extends ${what}: only what builds on it is refused, with the reason`, async (t) => {
    const { print } = await offered(t, { ...files, fine: { "logo.svg": logoOf(5) } });
    await assert.rejects(print(name), { code: "template-broken", message });
    assert.deepEqual(barsIn(bodyOf(await print("fine"))), [5]);
  });
}

test("a broken default template refuses every print", async (t) => {
  const { print } = await offered(
    t,
    { company: { "design.json": "{" } },
    { defaultTemplate: "company" },
  );
  await assert.rejects(print("sla"), {
    code: "template-broken",
    message: /default template, company, is broken, company\/design\.json/,
  });
});

test("a design that leaves no room over the default template's is its problem", async (t) => {
  const length = (value: number) => ({ $type: "dimension", $value: { value, unit: "mm" } });
  const page = (fields: object) => JSON.stringify(designOf({ page: fields }));
  const { broken } = await offered(
    t,
    {
      company: { "design.json": page({ width: length(100) }) },
      wide: { "design.json": page({ margin: { inside: length(60), outside: length(60) } }) },
    },
    { defaultTemplate: "company" },
  );
  assert.deepEqual(
    broken.map(({ name }) => name),
    ["wide"],
  );
  assert.match(
    broken[0]?.problems[0]?.message ?? "",
    /over the one of the default template, company/,
  );
});

test("a folder by its path finds its base beside it first", async (t) => {
  const beside = await offered(t, { company: { "design.json": design(0, 0, 1) } });
  const { dir } = await offered(t, {
    company: COMPANY,
    customer: { "template.json": manifest({ extends: "company" }) },
  });
  const { catalogue, name } = await withTemplateFolder(`${dir}/customer/`, beside);
  assert.equal(name, "customer");
  assert.deepEqual(catalogue.customer?.look?.design?.tokens, {
    color: { accent: colour(1, 0, 0) },
  });
});
