// What the docs site (zensical.toml) gives agents and search engines beside its pages. llms.txt and
// llms-full.txt hold only the pages a section of [project.plugins.llmstxt.sections] names: a new page
// that no section matches would be missing from both without a warning. robots.txt names the
// sitemap Zensical writes, at the address of site_url.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { SITE_URL } from "../../scripts/readme-links.ts";

const root = new URL("../../", import.meta.url);
const config = readFileSync(new URL("zensical.toml", root), "utf8");

/** Every page of the site: the Markdown files under docs/, by their path there. */
const pages = () =>
  readdirSync(new URL("docs/", root), { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.split("\\").join("/"));

/** The entries of the llmstxt sections: a page or a pattern, with its summary if it has one. */
function sectionEntries(): { section: string; pattern: string; summary: string | undefined }[] {
  const start = config.indexOf("[project.plugins.llmstxt.sections]");
  assert.ok(start >= 0, "zensical.toml has no [project.plugins.llmstxt.sections]");
  const rest = config.slice(start).split("\n").slice(1);
  const end = rest.findIndex((line) => line.startsWith("["));
  const sections = (end < 0 ? rest : rest.slice(0, end)).join("\n").split(/^(?="[^"]+" = \[)/m);
  return sections.flatMap((text) => {
    const section = /^"([^"]+)"/.exec(text)?.[1] ?? "";
    const entries = text.matchAll(/^\s+(?:\{ "([^"]+)" = "([^"]+)" \}|"([^"]+)"),$/gm);
    return [...entries].map(([, page, summary, alone]) => ({
      section,
      pattern: page ?? alone ?? "",
      summary,
    }));
  });
}

/** fnmatch as the plugin uses it on the path under docs/: "*" matches any characters, "/" included. */
const matcher = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

test("every page of the site is in exactly one llms.txt section", () => {
  const patterns = sectionEntries().map(({ pattern }) => ({ pattern, re: matcher(pattern) }));
  assert.ok(patterns.length > 0, "no section patterns found");
  const all = pages();
  assert.ok(
    all.includes("index.md") && all.includes("reference/mcp.md"),
    "the page list misses known pages",
  );
  for (const page of all) {
    const hits = patterns.filter(({ re }) => re.test(page)).map(({ pattern }) => pattern);
    assert.equal(
      hits.length,
      1,
      `${page} matches ${hits.join(", ") || "no section"} in zensical.toml`,
    );
  }
  for (const { pattern, re } of patterns)
    assert.ok(
      all.some((page) => re.test(page)),
      `${pattern} in zensical.toml matches no page`,
    );
});

test("every page has a summary in llms.txt, and the decision records are its optional part", () => {
  const entries = sectionEntries();
  assert.deepEqual(
    entries.filter(({ summary }) => summary === undefined).map(({ pattern }) => pattern),
    ["decisions/0*.md"],
  );
  for (const { section, pattern } of entries)
    assert.equal(section === "Optional", pattern.startsWith("decisions/"), pattern);
});

test("robots.txt names the sitemap at the site's address", () => {
  const site = `${SITE_URL}/`;
  assert.ok(site.startsWith("https://"), "zensical.toml has no https site_url");
  const robots = readFileSync(new URL("docs/robots.txt", root), "utf8");
  const sitemaps = robots.split("\n").filter((line) => line.startsWith("Sitemap:"));
  assert.deepEqual(sitemaps, [`Sitemap: ${new URL("sitemap.xml", site).href}`]);
});
