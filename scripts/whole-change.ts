// The check that a pull request's description answers the template's whole-change check
// (.github/PULL_REQUEST_TEMPLATE.md). .github/workflows/whole-change.yml runs it on every pull
// request, and when its description is edited; ci.yml runs it as part of the required check "done".
//
// It reads the pull request from GitHub's API, never from the event or from text put into a shell
// command, so a re-run reads the description as it is now. The description is data: it is only
// compared, never run. Environment: PR_NUMBER (empty outside a pull request: nothing to check),
// GITHUB_REPOSITORY, GITHUB_TOKEN and GITHUB_API_URL, which GitHub Actions sets.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The heading of the section, as the template writes it. */
export const HEADING = "Whole-change check";

/** The pull request template, whose section text alone is no answer. */
export const TEMPLATE = new URL("../.github/PULL_REQUEST_TEMPLATE.md", import.meta.url);

/**
 * Pull requests that skip the check, with the reason. Dependabot writes its own description, the
 * release notes of an update, and a maintainer reads the update before CI runs (ci.yml, "gate").
 */
const SKIPPED_AUTHORS: Readonly<Record<string, string>> = Object.freeze({
  "dependabot[bot]": "Dependabot writes the description itself; a maintainer reads the update",
});

/**
 * Changed files that are neither docs nor code: the brand images in assets/ are made in
 * eizedev/brand and copied in, so there is nothing here to read whole or reshape.
 */
const NOT_DOCS_OR_CODE = /^assets\//;

export interface PullRequest {
  author: string;
  /** The description; GitHub sends null for an empty one. */
  body: string | null;
  files: string[];
}

/** HTML comments, also one the author left open to the end. */
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;

/** A text with its line endings, comments and runs of white space made plain, for comparison. */
const plain = (text: string) => text.replace(COMMENT, " ").replace(/\s+/g, " ").trim();

/** The text under the heading, up to the next heading of the same or a higher level. */
export function section(markdown: string): string | undefined {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((line) => /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)?.[2] === HEADING);
  if (start < 0) return undefined;
  const level = /^#+/.exec(lines[start] ?? "")?.[0].length ?? 2;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => (/^(#{1,6})\s/.exec(line)?.[1]?.length ?? 7) <= level);
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

/** The answer in a description: the section without comments and without the template's text. */
export function answer(body: string, template: string): string {
  const text = plain(section(body) ?? "");
  const own = section(template) ?? "";
  // the template's section, and the text of its comment if an author took the markers away
  const given = [plain(own), plain(own.replace(/<!--|-->/g, ""))];
  return given.includes(text) ? "" : text;
}

/** Whether the pull request passes, and the line that says why. */
export function verdict(pr: PullRequest, template: string): { ok: boolean; message: string } {
  if (Object.hasOwn(SKIPPED_AUTHORS, pr.author)) {
    return { ok: true, message: `Skipped for ${pr.author}: ${SKIPPED_AUTHORS[pr.author] ?? ""}.` };
  }
  if (!pr.files.some((file) => !NOT_DOCS_OR_CODE.test(file))) {
    return { ok: true, message: "The pull request changes no docs or code: nothing to check." };
  }
  if (answer(pr.body ?? "", template)) {
    return { ok: true, message: `The description answers "${HEADING}".` };
  }
  const missing = section(pr.body ?? "") === undefined ? "has no section" : "leaves empty";
  return {
    ok: false,
    message: `The description ${missing} "## ${HEADING}". Write your answers below the template's comment (CONTRIBUTING.md, "Pull request").`,
  };
}

/** One GET from GitHub's REST API. */
async function get(path: string): Promise<unknown> {
  const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const response = await fetch(`${api}${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${process.env.GITHUB_TOKEN ?? ""}`,
      "x-github-api-version": "2022-11-28",
    },
  });
  if (!response.ok) throw new Error(`GitHub API ${path}: ${String(response.status)}`);
  return response.json();
}

/** The pull request as it is now. GitHub lists at most 3000 changed files, 100 a page. */
async function readPullRequest(repository: string, number: string): Promise<PullRequest> {
  const base = `/repos/${repository}/pulls/${number}`;
  const pr = (await get(base)) as { user: { login: string }; body: string | null };
  const files: string[] = [];
  for (let page = 1; page <= 30; page++) {
    const batch = (await get(`${base}/files?per_page=100&page=${String(page)}`)) as {
      filename: string;
    }[];
    files.push(...batch.map((file) => file.filename));
    if (batch.length < 100) break;
  }
  return { author: pr.user.login, body: pr.body, files };
}

// Run as a script (the workflow), not when the test imports it; see scripts/doc-images.ts.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const number = process.env.PR_NUMBER ?? "";
  const repository = process.env.GITHUB_REPOSITORY ?? "";
  if (!/^\d+$/.test(number)) {
    console.log("Not a pull request: nothing to check.");
  } else {
    const { ok, message } = verdict(
      await readPullRequest(repository, number),
      readFileSync(TEMPLATE, "utf8"),
    );
    console.log(ok ? message : `::error::${message}`);
    process.exitCode = ok ? 0 : 1;
  }
}
