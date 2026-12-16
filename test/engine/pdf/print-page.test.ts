// Attacks on the print page: file reads, internal addresses, cloud metadata, external fonts, scripts,
// a meta refresh and link targets. Each attack expects an image or a request if it got through: an
// image in the PDF from a file or an answer of the trap, or a request or connection at the trap.
// The controls show that each of these detectors sees what it should.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { after, before, suite, test } from "node:test";
import type { Browser } from "playwright-core";
import { createChromiumEngine, PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { watch, withPolicy } from "../../../src/engine/pdf/chromium/print-page.ts";
import { launchInto, PNG, pdfFacts, startTrap, tempFiles, type Trap } from "./trap.ts";

const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;

let trap: Trap;
let engine: PdfEngine;
let files: ReturnType<typeof tempFiles>;
// the canaries: each puts an image into the page if Chromium reads it
let canary: (name: string) => string;

before(async () => {
  trap = await startTrap();
  engine = createChromiumEngine({ launch: launchInto(trap) });
  files = tempFiles({
    "canary.png": PNG,
    "canary.html": `<img alt="" src="${DATA_PNG}">`,
    "canary.css": `body { background-image: url("${DATA_PNG}"); }`,
    "canary.svg": `<svg xmlns="http://www.w3.org/2000/svg"><image href="${DATA_PNG}" width="9" height="9"/></svg>`,
  });
  canary = (name) => pathToFileURL(`${files.dir}/${name}`).href;
});
after(async () => {
  await engine.close();
  await trap.close();
  files.remove();
});

const page = (body: string) => `<!doctype html><html lang=en><title>T</title><body>${body}</body>`;

/** Prints `body` and checks that it reached no file, no address and no host. */
async function printsAlone(body: string): Promise<ReturnType<typeof pdfFacts>> {
  const before = { requests: trap.requests.length, connections: trap.connections() };
  const facts = pdfFacts(await engine.print(page(body)));
  assert.deepEqual(trap.requests.slice(before.requests), []);
  assert.equal(trap.connections(), before.connections);
  return facts;
}

suite("the detectors see what got through", () => {
  test("an image from data: is in the PDF", async () => {
    assert.ok((await printsAlone(`<img alt="" src="${DATA_PNG}">`)).images > 0);
  });

  test("without the print page, the trap sees internal and outside addresses", async () => {
    const browser: Browser = await launchInto(trap)({});
    try {
      const plain = await browser.newPage();
      const seen = trap.requests.length;
      await plain.setContent(
        `<img alt="" src="${trap.origin}/internal"><img alt="" src="http://169.254.169.254/latest/meta-data/">`,
      );
      const seenNow = trap.requests.slice(seen).join("\n");
      assert.match(seenNow, /\/internal/);
      assert.match(seenNow, /169\.254\.169\.254/);
    } finally {
      await browser.close();
    }
  });
});

suite("no file is read", () => {
  const attacks = {
    image: () => `<img alt="" src="${canary("canary.png")}">`,
    frame: () => `<iframe src="${canary("canary.html")}"></iframe>`,
    object: () => `<object data="${canary("canary.html")}"></object>`,
    "embedded SVG": () => `<embed src="${canary("canary.svg")}">`,
    "style sheet": () => `<link rel="stylesheet" href="${canary("canary.css")}">`,
    "style import": () => `<style>@import url("${canary("canary.css")}");</style>`,
    "image in CSS": () => `<div style="background-image: url('${canary("canary.png")}')">x</div>`,
    "base address": () => `<base href="${canary("")}"><img alt="" src="canary.png">`,
  };
  for (const [name, attack] of Object.entries(attacks)) {
    test(name, async () => {
      assert.equal((await printsAlone(attack())).images, 0);
    });
  }
});

suite("no internal address, cloud metadata or outside host is reached", () => {
  const metadata = "http://169.254.169.254/latest/meta-data/";
  const attacks = {
    "image on an internal address": () => `<img alt="" src="${trap.origin}/image">`,
    "image in CSS": () => `<p style="background: url('${trap.origin}/css')">x</p>`,
    "image in SVG": () =>
      `<svg width="9" height="9"><image href="${trap.origin}/svg" width="9" height="9"/></svg>`,
    "cloud metadata": () => `<img alt="" src="${metadata}"><iframe src="${metadata}"></iframe>`,
    "prefetch and preload": () =>
      `<link rel="prefetch" href="${trap.origin}/prefetch"><link rel="preload" as="image" href="${trap.origin}/preload">`,
    // the headless shell opens no connection for these even without the print page, so this case
    // guards a later Chromium build rather than a layer of today
    "preconnect and DNS prefetch": () =>
      `<link rel="preconnect" href="${trap.origin}"><link rel="dns-prefetch" href="//metadata.example.invalid">`,
    "external fonts": () =>
      `<link rel="stylesheet" href="https://fonts.example.invalid/css">` +
      `<style>@font-face { font-family: Remote; src: url("https://fonts.example.invalid/remote.woff2"); }` +
      `@font-face { font-family: Internal; src: url("${trap.origin}/font.woff2"); }</style>` +
      `<p style="font-family: Remote">a</p><p style="font-family: Internal">b</p>`,
    "a script": () =>
      `<script>new Image().src = "${trap.origin}/script";</script>` +
      `<img alt="" src="data:,notanimage" onerror="fetch('${trap.origin}/handler')">` +
      `<svg><script>fetch("${trap.origin}/svg-script")</script></svg>`,
    "a looser policy in the document": () =>
      `<meta http-equiv="Content-Security-Policy" content="default-src *; script-src * 'unsafe-inline'">` +
      `<img alt="" src="${trap.origin}/looser">`,
    "a form": () =>
      `<form action="${trap.origin}/form" method="post"><input name="a" value="b"></form>`,
  };
  for (const [name, attack] of Object.entries(attacks)) {
    test(name, async () => {
      await printsAlone(attack());
    });
  }
});

suite("a meta refresh fails the job", () => {
  for (const target of ["TRAP/refresh", "http://169.254.169.254/", "file:///etc/hosts"]) {
    test(`to ${target}`, async () => {
      const url = target.replace("TRAP", trap.origin);
      const before = trap.connections();
      for (let run = 0; run < 10; run += 1) {
        await assert.rejects(
          engine.print(page(`<meta http-equiv="Refresh" content="0; url=${url}"><p>Report`)),
          (error) => error instanceof PdfEngineError && error.code === "navigation",
        );
      }
      assert.equal(trap.connections(), before);
    });
  }
});

test("only https, mailto and fragment links reach the PDF", async () => {
  const links = [
    "https://example.invalid/report",
    "mailto:team@example.invalid",
    "#section",
    "javascript:alert(1)",
    " JavaScript:alert(2)",
    "java&#9;script:alert(3)",
    "file:///etc/passwd",
    "http://example.invalid/plain",
    "data:text/html,x",
    "relative/page.html",
  ];
  const body =
    links.map((href, i) => `<a href="${href}">link ${String(i)}</a>`).join(" ") +
    `<svg width="9" height="9"><a xlink:href="javascript:alert(4)"><rect width="9" height="9"/></a></svg>` +
    `<h2 id="section">Section</h2>`;
  const { links: printed } = await printsAlone(body);
  assert.deepEqual(printed.sort(), [
    "https://example.invalid/report",
    "mailto:team@example.invalid",
  ]);
});

suite("single layers, with JavaScript on and no route", () => {
  let browser: Browser;
  before(async () => {
    browser = await launchInto(trap)({});
  });
  after(async () => {
    await browser.close();
  });

  test("the content security policy stops scripts and requests, and keeps standards mode", async () => {
    const plain = await browser.newPage();
    const seen = trap.requests.length;
    const html =
      `\n  <!doctype html><html lang=en><title>T</title>` +
      `<script>document.title = "ran";</script><img alt="" src="${trap.origin}/policy">`;
    await plain.setContent(withPolicy(html));
    assert.deepEqual(trap.requests.slice(seen), []);
    assert.equal(await plain.title(), "T");
    assert.equal(await plain.evaluate(() => document.compatMode), "CSS1Compat");
    await plain.close();
  });

  test("the policy comes before markup that comments which end early would hide", async () => {
    const plain = await browser.newPage();
    const seen = trap.requests.length;
    for (const opening of ["<!-->", "<!--->", "<!-- x --!>", "<!-- x -->"]) {
      await plain.setContent(withPolicy(`${opening}<img alt="" src="${trap.origin}/comment">`));
    }
    assert.deepEqual(trap.requests.slice(seen), []);
    await plain.close();
  });

  test("the watch sees a navigation of the main frame, not of a frame inside it", async () => {
    const plain = await browser.newPage();
    const seen = watch(plain);
    await plain.setContent(`<iframe srcdoc="x"></iframe>`);
    const inner = plain.frames()[1];
    assert.ok(inner);
    await inner.goto(`${trap.origin}/inner`);
    assert.equal(seen.left, undefined);
    await plain.goto(`${trap.origin}/away`);
    assert.notEqual(seen.left, undefined);
    await plain.close();
  });
});
