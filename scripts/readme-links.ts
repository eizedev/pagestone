// The README's links to the documentation site. The README goes out with each npm release and
// cannot change there afterwards, so it links the site's pages by their absolute address, never a
// docs/*.md file of the repository, and each page and heading anchor it names keeps its address.
// test/repository/readme-links.test.ts checks the first on every change; this script checks the
// second against a built site, and docs-build.yml runs it after the build.
//
//   node scripts/readme-links.ts site      # the folder Zensical wrote
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../", import.meta.url);

/** The site's address from zensical.toml, without a trailing slash. */
export const SITE_URL = (() => {
  const config = readFileSync(new URL("zensical.toml", root), "utf8");
  const url = /^site_url\s*=\s*"([^"]+)"/m.exec(config)?.[1];
  if (!url) throw new Error("zensical.toml has no site_url");
  return url.replace(/\/$/, "");
})();

/**
 * Every link and image address of the README, each once: Markdown [text](url) and ![alt](url),
 * and HTML href, src and srcset.
 */
export function links(text: string): string[] {
  const markdown = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? "");
  const html = [...text.matchAll(/(?<![\w-])(?:href|src|srcset)="([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  return [...new Set([...markdown, ...html])];
}

/** Whether an address is on the site: its host, then nothing, a path or an anchor. */
const onSite = (url: string) =>
  url === SITE_URL || (url.startsWith(SITE_URL) && /^[/#]/.test(url.slice(SITE_URL.length)));

/** The links to the site, and those to a docs/*.md file that should be the site's page. */
export function siteLinks(text: string): { site: string[]; docsFiles: string[] } {
  const all = links(text);
  return {
    site: all.filter(onSite),
    docsFiles: all.filter((url) => /^(\.\/)?docs\/.*\.md(#.*)?$/.test(url)),
  };
}

/** Problems of the site links against a built site in `siteDir`, one line each. */
export function checkSite(urls: string[], siteDir: string): string[] {
  const problems: string[] = [];
  for (const url of urls) {
    const [path = "", anchor] = url.slice(SITE_URL.length).split("#");
    const file = join(siteDir, path === "" || path.endsWith("/") ? join(path, "index.html") : path);
    if (!existsSync(file)) problems.push(`no page or file for ${url}`);
    else if (anchor && !readFileSync(file, "utf8").includes(`id="${anchor}"`))
      problems.push(`no anchor for ${url}`);
  }
  return problems;
}

if (import.meta.main) {
  const siteDir = process.argv[2];
  if (!siteDir) {
    console.error("usage: node scripts/readme-links.ts <built site folder>");
    process.exit(2);
  }
  const { site } = siteLinks(readFileSync(new URL("README.md", root), "utf8"));
  const problems = checkSite(site, siteDir);
  console.log(`${String(site.length)} links of README.md to ${SITE_URL} checked`);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`::error::README.md: ${problem}`);
    process.exit(1);
  }
}
