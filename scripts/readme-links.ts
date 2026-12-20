// The README's links to the documentation site. The README goes out with each npm release and
// cannot change there afterwards, so it links the site's pages by their absolute address, never a
// docs/*.md file of the repository. test/repository/readme-links.test.ts checks that on every
// change. This script checks that each page and heading anchor the README names exists on the site
// built from the same commit; docs-build.yml runs it after the build. It cannot see the README of an
// earlier release: renaming a page or heading that README names still breaks it there.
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
 * Every link and image address of the README outside code blocks, each once: Markdown
 * [text](url), ![alt](url) and [label]: url, and HTML href, src and each candidate of srcset.
 */
export function links(text: string): string[] {
  const prose = text
    .replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?^ {0,3}\1[^\n]*$/gm, "")
    .replace(/`[^`\n]+`/g, "");
  const markdown = [
    ...prose.matchAll(/\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)|^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm),
  ].map((match) => match[1] ?? match[2] ?? "");
  const html = [...prose.matchAll(/(?<![\w-])(href|src|srcset)=(["'])(.+?)\2/g)].flatMap((match) =>
    match[1] === "srcset"
      ? (match[3] ?? "").split(",").map((candidate) => candidate.trim().split(/\s+/)[0] ?? "")
      : [match[3] ?? ""],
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
    docsFiles: all.filter((url) => /^(?:\/|(?:\.\.?\/)*)docs\/[^#]*\.md(?:#.*)?$/.test(url)),
  };
}

/** Problems of the site links against a built site in `siteDir`, one line each. */
export function checkSite(urls: string[], siteDir: string): string[] {
  const problems: string[] = [];
  for (const url of urls) {
    const [address = "", anchor] = url.slice(SITE_URL.length).split("#");
    const path = address.split("?")[0] ?? "";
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
