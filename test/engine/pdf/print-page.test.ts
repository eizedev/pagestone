// Attacks on the print page: file reads, internal addresses, cloud metadata, external fonts, scripts,
// a meta refresh and link targets. Each attack expects an image or a request if it got through: an
// image in the PDF from a file or an answer of the trap, or a request or connection at the trap.
// The controls show that each of these detectors sees what it should.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { after, before, suite, test } from "node:test";
import type { Browser } from "playwright-core";
import { createChromiumEngine, PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { watch } from "../../../src/engine/pdf/chromium/isolated-page.ts";
import {
  limitLinks,
  loadDocument,
  withPolicy,
} from "../../../src/engine/pdf/chromium/print-page.ts";
import { LARGE, launchInto, PNG, pdfFacts, startTrap, tempFiles, type Trap } from "./trap.ts";

const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;

let trap: Trap;
let engine: PdfEngine;
// a browser without the print page, for the controls and the single layers
let browser: Browser;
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
  browser = await launchInto(trap)({});
});
after(async () => {
  await browser.close();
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
    const plain = await browser.newPage();
    const seen = trap.requests.length;
    await plain.setContent(
      `<img alt="" src="${trap.origin}/internal"><img alt="" src="http://169.254.169.254/latest/meta-data/">`,
    );
    const seenNow = trap.requests.slice(seen).join("\n");
    assert.match(seenNow, /\/internal/);
    assert.match(seenNow, /169\.254\.169\.254/);
    await plain.close();
  });
});

suite("no file is read", () => {
  const attacks = {
    image: () => `<img alt="" src="${canary("canary.png")}">`,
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
  // frames, objects and embeds are refused before they load; "markup the print page refuses"
  test("a frame, an object or an embed of a file", async () => {
    for (const body of [
      `<iframe src="${canary("canary.html")}"></iframe>`,
      `<object data="${canary("canary.html")}"></object>`,
      `<embed src="${canary("canary.svg")}">`,
    ]) {
      await assert.rejects(
        engine.print(page(body)),
        (error) => error instanceof PdfEngineError && error.code === "content",
      );
    }
  });
});

suite("no internal address, cloud metadata or outside host is reached", () => {
  const metadata = "http://169.254.169.254/latest/meta-data/";
  const attacks = {
    "image on an internal address": () => `<img alt="" src="${trap.origin}/image">`,
    "image in CSS": () => `<p style="background: url('${trap.origin}/css')">x</p>`,
    "image in SVG": () =>
      `<svg width="9" height="9"><image href="${trap.origin}/svg" width="9" height="9"/></svg>`,
    "cloud metadata": () =>
      `<img alt="" src="${metadata}"><link rel="stylesheet" href="${metadata}">` +
      `<p style="background: url('${metadata}')">x</p>`,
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

test("only https, mailto with its allowed fields and fragment links reach the PDF", async () => {
  const links = [
    "https://example.invalid/report",
    "mailto:team@example.invalid",
    "mailto:team@example.invalid?Subject=Report&body=See%20page%202&cc=a@example.invalid&bcc=b@example.invalid",
    "mailto:team@example.invalid?subject=Report&attach=/etc/passwd",
    "mailto:team@example.invalid?%61ttach=/etc/passwd",
    "mailto:team@example.invalid?%zz=x",
    "mailto:team@example.invalid?subject=x;attach=/etc/passwd",
    "mailto:team@example.invalid%3Fattach=/etc/passwd",
    "mailto:team member@example.invalid",
    "https://example.invalid/a b",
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
    "https://example.invalid/a%20b",
    "https://example.invalid/report",
    "mailto:team@example.invalid",
    "mailto:team@example.invalid?Subject=Report&body=See%20page%202&cc=a@example.invalid&bcc=b@example.invalid",
  ]);
});

suite("markup the print page refuses", () => {
  const refused = (code: string) => (error: unknown) =>
    error instanceof PdfEngineError && error.code === code;
  const cases = {
    "an open declarative shadow root": `<div><template shadowrootmode="open"><a href="javascript:alert(1)">x</a></template></div>`,
    "a closed declarative shadow root": `<div><template SHADOWROOTMODE="closed"><a href="file:///etc/passwd">x</a></template></div>`,
    "a frame with its own document": `<iframe srcdoc="<a href='javascript:alert(1)'>x</a>"></iframe>`,
    "a frame from data:": `<iframe src="data:text/html,<a href='file:///etc/passwd'>x</a>"></iframe>`,
    "an object": `<object data="data:text/html,x"></object>`,
    "an embed": `<embed src="data:text/html,x">`,
    "an SVG animation that sets a link target": `<svg><a href="https://example.invalid/"><set attributeName="href" to="javascript:alert(1)" begin="0s"/><rect width="9" height="9"/></a></svg>`,
    "a shadow root in noscript": `<noscript><div><template shadowrootmode="open"><a href="javascript:alert(1)">x</a></template></div></noscript>`,
    "other SVG animation": `<svg><rect width="9" height="9"><animateTransform attributeName="transform" type="scale" to="2" dur="1s"/></rect></svg>`,
    "an SVG animation of a link without a target": `<svg><a><animate attributeName="href" values="file:///etc/passwd" dur="1s" fill="freeze"/><rect width="9" height="9"/></a></svg>`,
  };
  for (const [name, body] of Object.entries(cases)) {
    test(name, async () => {
      await assert.rejects(engine.print(page(body)), refused("content"));
    });
  }

  test("a named element that hides the document's methods prints, without its bad link", async () => {
    const body = `<img alt="" name="querySelector"><form name="querySelectorAll"></form><a href="javascript:alert(1)">x</a>`;
    assert.deepEqual((await printsAlone(body)).links, []);
  });

  test("a meta refresh in noscript, which runs with JavaScript off", async () => {
    const body = `<noscript><meta http-equiv="refresh" content="0; url=https://example.invalid/"></noscript>`;
    await assert.rejects(engine.print(page(body)), refused("navigation"));
  });

  test("a template without a shadow root prints", async () => {
    await printsAlone(`<template><a href="javascript:alert(1)">x</a></template><p>Report`);
  });
});

// Single layers, in a browser with JavaScript on and no route: each layer on its own.
suite("the content security policy alone", () => {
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

  test("the policy stays in the head whatever comes before the doctype", async () => {
    const plain = await browser.newPage();
    for (const lead of ["\uFEFF", "\u00A0", "\u2028", "\f", "x"]) {
      await plain.setContent(withPolicy(`${lead}<!doctype html><title>T</title><p>Report`));
      const where = await plain.evaluate(
        () =>
          document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.parentElement
            ?.tagName,
      );
      assert.equal(where, "HEAD", JSON.stringify(lead));
    }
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
});

test("the link filter also clears targets in SVG and MathML, and keeps data: images", async () => {
  const plain = await browser.newPage();
  await plain.setContent(
    `<math href="javascript:alert(0)"><mi href="javascript:alert(1)">x</mi><mi href="https://example.invalid/">y</mi></math>` +
      `<svg href="file:///etc/hosts"><text href="file:///etc/passwd">t</text><image xlink:href="javascript:alert(2)"/>` +
      `<image href="data:image/png;base64,AA=="/><a href="data:text/html,x"><rect/></a>` +
      `<foreignObject><form><input name="attributes"><input name="localName"><input name="removeAttributeNode"></form></foreignObject></svg>` +
      `<map><area href="data:text/html,x"></map>`,
  );
  await limitLinks(plain);
  const left = await plain.evaluate(() =>
    [...document.querySelectorAll("*")].flatMap((element) =>
      // from the prototype, as the filter reads it: the form below hides the element's own
      [
        ...(Object.getOwnPropertyDescriptor(Element.prototype, "attributes")?.get?.call(
          element,
        ) as NamedNodeMap),
      ]
        .filter((attribute) => attribute.localName === "href")
        .map((attribute) => `${element.localName} ${attribute.value}`),
    ),
  );
  assert.deepEqual(left, ["mi https://example.invalid/", "image data:image/png;base64,AA=="]);
  await plain.close();
});

test("a document that loads past its limit fails with the engine's timeout, not Playwright's", async () => {
  const plain = await browser.newPage();
  await assert.rejects(loadDocument(plain, LARGE, 1), (error: unknown) => {
    assert.ok(error instanceof PdfEngineError, String(error));
    assert.equal(error.code, "timeout");
    return true;
  });
  await plain.close();
});

suite("the navigation watch alone", () => {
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
