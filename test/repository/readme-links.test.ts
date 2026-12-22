// The README links the documentation site by absolute address (scripts/readme-links.ts says why).
// The check against a built site runs in docs-build.yml; these tests need no build.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkSite, links, siteLinks, SITE_URL } from "../../scripts/readme-links.ts";

const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

test("the README links no docs/*.md file: a published README must point at the site", () => {
  assert.deepEqual(siteLinks(readme).docsFiles, []);
  assert.ok(siteLinks(readme).site.length > 0, "the README links the site");
});

test("every file of the repository the README names exists, its pictures included", () => {
  const files = links(readme).filter((url) => !/^(?:[a-z][a-z\d+.-]*:|#)/i.test(url));
  assert.ok(
    files.some((file) => file.endsWith(".png")),
    "the README shows a printed page",
  );
  const missing = files.filter(
    (file) => !existsSync(new URL(`../../${file.replace(/#.*$/, "")}`, import.meta.url)),
  );
  assert.deepEqual(missing, []);
});

test("links are found in Markdown and HTML outside code blocks, and only on the site's own host", () => {
  const text = [
    `[a](${SITE_URL}/reference/cli/#the-print-browser)`,
    `<a href="${SITE_URL}/">docs</a>`,
    `[other](${SITE_URL}.example/x/) [file](docs/security.md) [repo](CONTRIBUTING.md)`,
    `[ref]: ${SITE_URL}/versioning/`,
    `[titled](${SITE_URL}/security/ "Security") \`[inline](${SITE_URL}/in-code/)\``,
    `<a href='../docs/index.md'>up</a> <img srcset="${SITE_URL}/a.svg 1x, ${SITE_URL}/b.svg 2x">`,
    "```",
    `[example](${SITE_URL}/in-a-code-block/)`,
    "```",
  ].join("\n");
  assert.deepEqual(siteLinks(text), {
    site: [
      `${SITE_URL}/reference/cli/#the-print-browser`,
      `${SITE_URL}/versioning/`,
      `${SITE_URL}/security/`,
      `${SITE_URL}/`,
      `${SITE_URL}/a.svg`,
      `${SITE_URL}/b.svg`,
    ],
    docsFiles: ["docs/security.md", "../docs/index.md"],
  });
});

test("a missing page or anchor of the built site is reported", () => {
  const site = mkdtempSync(join(tmpdir(), "pagestone-site-"));
  try {
    mkdirSync(join(site, "reference", "cli"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<h1>Pagestone</h1>");
    writeFileSync(join(site, "reference", "cli", "index.html"), '<h2 id="the-print-browser">');
    assert.deepEqual(
      checkSite(
        [
          `${SITE_URL}/`,
          `${SITE_URL}/reference/cli/#the-print-browser`,
          `${SITE_URL}/reference/cli/#gone`,
          `${SITE_URL}/gone/`,
        ],
        site,
      ),
      [`no anchor for ${SITE_URL}/reference/cli/#gone`, `no page or file for ${SITE_URL}/gone/`],
    );
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
