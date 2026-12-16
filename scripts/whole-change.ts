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
 * The heading of the release pull request's template (.github/PULL_REQUEST_TEMPLATE/release.md).
 * A pull request with this heading is a release, which has its own checklist instead of a
 * whole-change check. The heading alone decides: the check finds a missing answer, and the review
 * judges what a pull request is.
 */
export const RELEASE_HEADING = "Release checklist";

/** The template of release pull requests. */
export const RELEASE_TEMPLATE = new URL(
  "../.github/PULL_REQUEST_TEMPLATE/release.md",
  import.meta.url,
);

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

/** A Markdown heading: its level and text. Up to three spaces may come before it. */
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*[ \t]*$/;

/** The start or end of a fenced code block, whose lines are never headings. */
const FENCE = /^ {0,3}(```|~~~)/;

/** Each line's heading as [level, name], or undefined for a line that is none. */
function headings(lines: string[]): ([number, string] | undefined)[] {
  let fenced = false;
  return lines.map((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    const match = fenced ? null : ATX.exec(line);
    // a link in parentheses after the text is no part of the name, as in the release template's
    // "Release checklist ([RELEASING.md](...))"
    const text = (match?.[2] ?? "").replace(/\s*\(\[.*\)$/, "");
    return match?.[1] ? [match[1].length, text] : undefined;
  });
}

/** The text under a heading, up to the next heading of the same or a higher level. */
export function section(markdown: string, heading = HEADING): string | undefined {
  const text = markdown.replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  // a heading inside a comment is none: the comments are blanked, line for line, to find headings
  const found = headings(
    text.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, "")).split("\n"),
  );
  const start = found.findIndex((line) => line?.[1] === heading);
  const level = found[start]?.[0];
  if (level === undefined) return undefined;
  const end = found.findIndex(
    (heading, i) => i > start && heading !== undefined && heading[0] <= level,
  );
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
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
  if (section(pr.body ?? "", RELEASE_HEADING) !== undefined) {
    return { ok: true, message: "A release pull request: each change in it had its own check." };
  }
  if (!pr.files.some((file) => !NOT_DOCS_OR_CODE.test(file))) {
    return { ok: true, message: "The pull request changes no docs or code: nothing to check." };
  }
  if (answer(pr.body ?? "", template)) {
    return { ok: true, message: `The description answers "${HEADING}".` };
  }
  const what =
    section(pr.body ?? "") === undefined
      ? `The description has no "## ${HEADING}" section`
      : `The "## ${HEADING}" section holds no answer`;
  return {
    ok: false,
    message: `${what}. Write what you read whole and how you reshaped it, below the comment of the pull request template (CONTRIBUTING.md, "Pull request"). After the edit this check runs again; the required "done" follows with your next push or a re-run of CI.`,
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
  // one changed file outside the exceptions settles it, so the paging stops there
  for (let page = 1; page <= 30 && files.every((file) => NOT_DOCS_OR_CODE.test(file)); page++) {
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
    const pr = await readPullRequest(repository, number).catch((error: unknown) => {
      // GitHub's answer, not the pull request: say so, so nobody edits the description for it
      console.log(
        `::error::Could not read the pull request from GitHub (${String(error)}). Re-run the job.`,
      );
      process.exit(1);
    });
    const { ok, message } = verdict(pr, readFileSync(TEMPLATE, "utf8"));
    console.log(ok ? message : `::error::${message}`);
    process.exitCode = ok ? 0 : 1;
  }
}
