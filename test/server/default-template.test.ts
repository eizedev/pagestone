// The operator's default template on the REST server: every print has its look, and a broken one
// stops the prints, never the server. A change counts for the next request while one that runs goes
// on as it began. The order of the designs:
// test/engine/token-layers.test.ts.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { PNG } from "../engine/blocks/helpers.ts";
import {
  accent,
  accentOf,
  companyFolder,
  COVERED,
  logoOf,
  PLAIN,
  printed,
} from "../engine/operator-design.ts";
import { monthly, NAMED, reportFolder, without } from "../engine/reports/own.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, linesOf, postJson, problemOf, started } from "./helpers.ts";

/** A server with the default template `company`, whose files are looked at every few milliseconds. */
async function serving(t: TestContext, env: NodeJS.ProcessEnv = {}, folder = companyFolder()) {
  const running = await started({
    ...folder.env,
    PAGESTONE_FOLDERS_RELOAD_MS: "20",
    ...env,
  });
  t.after(async () => {
    await running.server.close();
    folder.remove();
  });
  let html = "";
  running.engine.print = (document) => {
    html = document;
    return Promise.resolve(FAKE_PDF);
  };
  return {
    ...folder,
    running,
    /** The printed document, or the status and code of the refusal. */
    print: async (request: unknown) => {
      const response = await postJson(running.server, "/v1/render", request);
      return response.status === 200 ? html : (await problemOf(response)).join(" ");
    },
    logged: (event: string) =>
      waitFor(`the event ${event}`, () => linesOf(running).find((line) => line.event === event)),
  };
}

const holds = (html: string, bar: number) =>
  [...html.matchAll(/data:image\/svg\+xml;base64,([^"]+)/g)].some(([, content = ""]) =>
    Buffer.from(content, "base64")
      .toString()
      .includes(`<rect width="${String(bar)}"`),
  );

test("every report prints in the default template's look, with any template and by its name", async (t) => {
  const reports = reportFolder({ "monthly-sla.json": monthly() });
  t.after(reports.remove);
  const { print } = await serving(t, { PAGESTONE_REPORTS_DIR: reports.dir });
  const html = await print(COVERED);
  assert.equal(accentOf(html), printed(1, 0, 0));
  assert.ok(holds(html, 10));
  for (const request of [NAMED, PLAIN, { ...PLAIN, template: "sla" }])
    assert.equal(accentOf(await print(request)), printed(1, 0, 0));
});

test("its layout is that of the reports that name no template alone", async (t) => {
  const reports = reportFolder({ "monthly-sla.json": without(monthly(), "template") });
  const templates = templateFolder({ quarterly: QUARTERLY });
  t.after(() => {
    reports.remove();
    templates.remove();
  });
  const { print } = await serving(t, {
    PAGESTONE_REPORTS_DIR: reports.dir,
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_TEMPLATES_DEFAULT: "quarterly",
  });
  const sheet = (QUARTERLY["quarterly.css"] ?? "").trim();
  const has = async (request: unknown) => (await print(request)).includes(sheet);
  assert.deepEqual(
    [await has(NAMED), await has(PLAIN), await has({ ...PLAIN, template: "report" })],
    [true, true, false],
  );
});

test("tokens in a request and in a report on the server are refused with what to do", async (t) => {
  const tokens = accent(0, 0, 1);
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), tokens } });
  t.after(reports.remove);
  const { running } = await serving(t, { PAGESTONE_REPORTS_DIR: reports.dir });
  // a request can hold the design itself; a report on the server names a template that does
  for (const [request, todo] of [
    [{ ...PLAIN, tokens }, /as it is, to `template\.design`/],
    [NAMED, /as design\.json into the folder of a new template\..*`extends`.*ask the operator/],
  ] as const) {
    const response = await postJson(running.server, "/v1/render", request);
    assert.deepEqual(await problemOf(response.clone()), [422, "request-invalid"]);
    const text = await response.text();
    assert.match(text, /the look comes from a template/);
    assert.match(text, todo);
  }
});

test("starts with a broken design, refuses every print, and prints once it is corrected", async (t) => {
  const folder = companyFolder();
  folder.write("design", "{");
  const { print, write, running, logged } = await serving(t, {}, folder);
  assert.equal(await print(PLAIN), "422 template-broken");
  const validated = await postJson(running.server, "/v1/validate", PLAIN);
  assert.deepEqual(await problemOf(validated), [422, "template-broken"]);
  assert.equal((await fetch(new URL("/readyz", running.server.url))).status, 200);
  await logged("template_broken");
  write("design", accent(1, 0, 0));
  const html = await waitFor("the corrected file", async () => {
    const document = await print(COVERED);
    return document.startsWith("422") ? undefined : document;
  });
  assert.ok(holds(html, 10));
});

test("starts with a broken logo, and refuses only what shows it until it is corrected", async (t) => {
  const line = (text: object) => ({ "template.json": JSON.stringify(text) });
  const folder = companyFolder();
  folder.write("logo", "no picture");
  const others = {
    headed: line({ extends: "company", header: { logo: true } }),
    footed: line({ extends: "company", footer: { logo: true } }),
    signed: { ...line({ header: { logo: true } }), "logo.svg": logoOf(40) },
  };
  for (const [name, files] of Object.entries(others)) {
    mkdirSync(join(folder.dir, name));
    for (const [file, content] of Object.entries(files))
      writeFileSync(join(folder.dir, name, file), content);
  }
  const { print, write, running, logged } = await serving(t, {}, folder);
  assert.match(String((await logged("template_broken")).msg), /company\/logo\.svg: /);

  const cover = {
    type: "cover",
    title: "Own",
    logo: { mediaType: "image/png", content: PNG, alt: "Own" },
  };
  const own = { ...COVERED, report: { ...COVERED.report, sections: [{ blocks: [cover] }] } };
  for (const request of [PLAIN, own, { ...COVERED, template: "signed" }])
    assert.equal(accentOf(await print(request)), printed(1, 0, 0));
  const refused = [
    COVERED,
    { ...PLAIN, template: "headed" },
    { ...PLAIN, template: "footed" },
    { ...COVERED, template: "sla" },
  ];
  for (const request of refused) {
    for (const path of ["/v1/render", "/v1/validate"]) {
      const response = await postJson(running.server, path, request);
      assert.deepEqual(await problemOf(response.clone()), [422, "template-broken"]);
      assert.match(await response.text(), /company\/logo\.svg: /);
    }
  }

  write("logo", logoOf(10));
  await logged("folders_changed");
  for (const request of refused) assert.ok(holds(await print(request), 10));
});

test("a broken change prints the last good state, a correction counts without a restart", async (t) => {
  const { print, write, logged } = await serving(t);
  const before = await print(COVERED);
  write("design", "{");
  write("logo", "no picture");
  await logged("template_broken");
  assert.equal(await print(COVERED), before);
  write("design", accent(0, 0, 1));
  write("logo", logoOf(30));
  const after = await waitFor("the corrected files", async () => {
    const html = await print(COVERED);
    return holds(html, 30) && accentOf(html) !== accentOf(before) ? html : undefined;
  });
  assert.ok(!holds(after, 10));
});

test("a default template no template has: the server starts, and every request fails", async (t) => {
  const { print, logged } = await serving(t, { PAGESTONE_TEMPLATES_DEFAULT: "reprot" });
  assert.equal(await print(PLAIN), "422 template-unknown");
  assert.equal(await print({ ...PLAIN, template: "sla" }), "422 template-unknown");
  assert.match(String((await logged("default_template_unknown")).msg), /reprot, does not exist/);
});

test("an example of the start page prints again once the design changed", async (t) => {
  const { write, running } = await serving(t);
  let prints = 0;
  running.engine.print = () => {
    prints += 1;
    return Promise.resolve(FAKE_PDF);
  };
  const ask = async () => {
    await (await fetch(new URL("/examples/invoice.pdf", running.server.url))).arrayBuffer();
    return prints;
  };
  await ask();
  // the two looks after the start read the files again and find no change
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await ask(), 1);
  write("design", accent(0, 0, 1));
  await waitFor("a second print", async () => (await ask()) === 2);
});
