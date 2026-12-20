// The print page's layers one at a time, in a browser with JavaScript on and no route: what each
// stops on its own. print-page.test.ts attacks the whole print page.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { Browser } from "playwright-core";
import {
  limitLinks,
  loadDocument,
  withPolicy,
} from "../../../src/engine/pdf/chromium/print-page.ts";
import { LARGE, rejectsWith, startTrap, trappedBrowser, type Trap } from "./trap.ts";

let trap: Trap;
let browser: Browser;

before(async () => {
  trap = await startTrap();
  browser = await trappedBrowser(trap);
});
after(async () => {
  await browser.close();
  await trap.close();
});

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
  await rejectsWith(loadDocument(plain, LARGE, 1), "print-timeout");
  await plain.close();
});
