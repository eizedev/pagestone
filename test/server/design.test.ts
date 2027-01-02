// The operator's design, logo and default template on the REST server: every print has them, and a
// broken one stops only the prints that need it, never the server. A change counts for the next
// request while one that runs goes on as it began. The order of the designs:
// test/engine/token-layers.test.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  accent,
  colour,
  companyFolder,
  COVERED,
  designOf,
  logoOf,
  PLAIN,
  points,
} from "../engine/operator-design.ts";
import { monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { waitFor } from "../wait.ts";
import { FAKE_PDF, linesOf, postJson, problemOf, started } from "./helpers.ts";

/** A server with the operator's files, which are looked at every few milliseconds. */
async function serving(t: TestContext, env: NodeJS.ProcessEnv = {}, folder = companyFolder()) {
  const running = await started({
    PAGESTONE_DESIGN_FILE: folder.design,
    PAGESTONE_BRANDING_LOGO: folder.logo,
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

/** The accent a document prints in: the last one of its stylesheet wins. */
const accentOf = (html: string) =>
  [...html.matchAll(/--ps-color-accent: ([^;]+);/g)].at(-1)?.[1]?.replaceAll(" ", "");
const holds = (html: string, bar: number) =>
  [...html.matchAll(/data:image\/svg\+xml;base64,([^"]+)/g)].some(([, content = ""]) =>
    Buffer.from(content, "base64")
      .toString()
      .includes(`<rect width="${String(bar)}"`),
  );

test("a request prints in the operator's design and logo, and in its own where it has one", async (t) => {
  const { print } = await serving(t);
  const html = await print(COVERED);
  const own = await print({ ...COVERED, tokens: accent(0, 0, 1) });
  const other = await print({ ...COVERED, tokens: designOf({ brand: { x: colour(0, 0, 1) } }) });
  assert.notEqual(accentOf(html), undefined);
  assert.equal(accentOf(other), accentOf(html));
  assert.notEqual(accentOf(own), accentOf(html));
  for (const document of [html, own, other]) assert.ok(holds(document, 10));
});

test("a report on the server without a design or a template gets both", async (t) => {
  const reports = reportFolder({ "monthly-sla.json": monthly() });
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
  const [stored, sent, builtIn] = [
    await print(NAMED),
    await print(PLAIN),
    await print({ ...PLAIN, template: "report" }),
  ];
  assert.equal(accentOf(stored), accentOf(sent));
  const sheet = (QUARTERLY["quarterly.css"] ?? "").trim();
  assert.ok(sent.includes(sheet), sent.slice(0, 300));
  assert.ok(!builtIn.includes(sheet));
});

test("a report on the server is checked as it prints, through the operator's aliases too", async (t) => {
  const tokens = designOf({ brand: { gap: points(-5) } });
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), tokens } });
  t.after(() => {
    reports.remove();
  });
  const design = designOf({
    brand: { gap: points(10) },
    page: { margin: { top: { $value: "{brand.gap}" } } },
  });
  const folder = companyFolder(design);
  const { running } = await serving(t, { PAGESTONE_REPORTS_DIR: reports.dir }, folder);
  const answer = await postJson(running.server, "/v1/render", NAMED);
  assert.equal(answer.status, 422);
  const body = JSON.stringify(await answer.json());
  assert.match(body, /tokenRange/);
  assert.match(body, /brand\/gap/);
  assert.match(body, /page\.margin\.top/);
});

test("starts with a broken design, refuses every print, and prints once it is corrected", async (t) => {
  const { print, write, running, logged } = await serving(t, {}, companyFolder("{"));
  assert.equal(await print(PLAIN), "422 design-broken");
  const validated = await postJson(running.server, "/v1/validate", PLAIN);
  assert.deepEqual(await problemOf(validated), [422, "design-broken"]);
  assert.equal((await fetch(new URL("/readyz", running.server.url))).status, 200);
  const line = await logged("design_broken");
  assert.match(String(line.msg), /^design\.file, design\.json: .*No report prints/);
  write("design", accent(1, 0, 0));
  await logged("folders_changed");
  assert.notEqual(accentOf(await print(PLAIN)), undefined);
});

test("starts with a broken logo, and refuses only a cover that sends none", async (t) => {
  const folder = companyFolder();
  const fifo = join(folder.dir, "logo.fifo");
  execFileSync("mkfifo", [fifo]);
  const own = structuredClone(COVERED) as { report: { sections: { blocks: object[] }[] } };
  const content = Buffer.from(logoOf(20)).toString("base64");
  Object.assign(own.report.sections[0]?.blocks[0] ?? {}, {
    logo: { mediaType: "image/svg+xml", content, alt: "Own" },
  });
  for (const [env, code] of [
    [{ PAGESTONE_LIMITS_BLOCK_SVG_BYTES: "10" }, "branding-invalid"],
    [{ PAGESTONE_BRANDING_LOGO: folder.dir }, "branding-unreadable"],
    // a named pipe without a writer: opening it would wait for ever
    [{ PAGESTONE_BRANDING_LOGO: fifo }, "branding-unreadable"],
  ] as const) {
    const { print, logged } = await serving(t, env, folder);
    assert.equal(await print(COVERED), `422 ${code}`);
    assert.match(await print(PLAIN), /^<!doctype html>/i);
    if (!("PAGESTONE_LIMITS_BLOCK_SVG_BYTES" in env)) {
      assert.ok(holds(await print(own), 20));
    }
    assert.match(String((await logged("logo_broken")).msg), /^branding\.logo, /);
  }
});

test("a broken change prints the last good state, a correction counts without a restart", async (t) => {
  const { print, write, logged } = await serving(t);
  const before = await print(COVERED);
  write("design", "{");
  write("logo", "no picture");
  await logged("design_broken");
  await logged("logo_broken");
  assert.equal(await print(COVERED), before);
  write("design", accent(0, 0, 1));
  write("logo", logoOf(30));
  const after = await waitFor("the corrected files", async () => {
    const html = await print(COVERED);
    return holds(html, 30) && accentOf(html) !== accentOf(before) ? html : undefined;
  });
  assert.ok(!holds(after, 10));
});

test("a default template no template has: the server starts, and only a request without one fails", async (t) => {
  const { print, logged } = await serving(t, { PAGESTONE_TEMPLATES_DEFAULT: "reprot" });
  assert.equal(await print(PLAIN), "422 template-unknown");
  assert.match(await print({ ...PLAIN, template: "sla" }), /^<!doctype html>/i);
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
