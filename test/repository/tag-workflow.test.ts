// The tag workflow (.github/workflows/tag.yml) names a tag only for the newest commit of a merged
// release pull request. The script of its first job runs here with a stand-in for the gh command.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { suite, test } from "node:test";
import { jobs } from "./workflow-jobs.ts";

const REPOSITORY = "eizedev/pagestone";
const SHA = "a".repeat(40);

const workflow = (name: string) =>
  readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), "utf8");
const check = jobs(workflow("tag.yml")).get("check") ?? "";
const tag = jobs(workflow("tag.yml")).get("tag") ?? "";
const script = (check.split("run: |\n")[1] ?? "").replaceAll(/^ {10}/gm, "");

/** A pull request as GitHub's API names it, by default the merged one of release 1.2.3. */
const pull = (changed: Record<string, unknown> = {}) => ({
  merged_at: "2026-12-27T07:26:39Z",
  merge_commit_sha: SHA,
  base: { ref: "main" },
  head: { ref: "release/1.2.3", repo: { full_name: REPOSITORY } },
  ...changed,
});
const from = (ref: string, repository = REPOSITORY) =>
  pull({ head: { ref, repo: { full_name: repository } } });

interface Answers {
  pulls: readonly unknown[];
  version?: string | number | null;
  tags?: readonly string[];
  /** The commit a tag that exists points at. */
  tagged?: string;
  /** The pull requests closed on main last. */
  closed?: readonly unknown[];
}

/** Runs the script; a call to GitHub is answered from `answers`, or fails without them. */
function run(answers?: Answers) {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-tag-"));
  try {
    const file = (name: string, text: string) => {
      writeFileSync(join(folder, name), text);
      return join(folder, name);
    };
    const output = file("output", "");
    file("pulls", JSON.stringify(answers?.pulls ?? []));
    file(
      "package",
      JSON.stringify({ version: answers?.version === undefined ? "1.2.3" : answers.version }),
    );
    file("tags", (answers?.tags ?? []).map((tag) => `refs/tags/${tag}\n`).join(""));
    file("tagged", answers?.tagged ?? SHA);
    file("closed", JSON.stringify(answers?.closed ?? answers?.pulls ?? []));
    const answer = `[ "$1 $2 $3" = "api -H X-GitHub-Api-Version: 2022-11-28" ] || exit 1
    case "$4" in
      */pulls) cat "$ANSWERS/pulls";;
      */pulls\\?state=closed\\&base=main\\&sort=updated\\&direction=desc\\&per_page=100) cat "$ANSWERS/closed";;
      */contents/*) cat "$ANSWERS/package";;
      */commits/v*) cat "$ANSWERS/tagged";;
      */matching-refs/*) cat "$ANSWERS/tags";;
      *) exit 1;;
    esac`;
    chmodSync(file("gh", `#!/bin/bash\n${answers ? answer : "exit 1"}\n`), 0o755);
    const { status, stdout } = spawnSync("bash", ["-e", "-c", script], {
      encoding: "utf8",
      env: {
        PATH: `${folder}${delimiter}${process.env["PATH"] ?? ""}`,
        ANSWERS: folder,
        GITHUB_REPOSITORY: REPOSITORY,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(folder, "summary"),
        SHA,
      },
    });
    return { status, stdout, output: readFileSync(output, "utf8") };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const missing = ["bash", "jq"].find((name) => spawnSync(name, ["--version"]).status !== 0);
const skip = process.platform === "win32" ? "it runs on Linux" : missing && `needs ${missing}`;

test("the tag workflow starts only where it is switched on, for a push to main that passed", () => {
  const condition = (/^ {4}if: >-\n((?: {6}.*\n)+)/m.exec(check)?.[1] ?? "").split("&&");
  assert.deepEqual(
    condition.map((part) => part.trim()),
    [
      "vars.TAG_RELEASE_ENABLED == 'true'",
      "github.event.workflow_run.conclusion == 'success'",
      "github.event.workflow_run.event == 'push'",
      "github.event.workflow_run.head_repository.full_name == github.repository",
    ],
  );
});

test("the tag workflow follows CI on main, and only its second job may write", () => {
  const text = workflow("tag.yml");
  const name = /^name: (.+)$/m.exec(workflow("ci.yml"))?.[1] ?? "";
  assert.ok(
    text.includes(`    workflows: [${name}]\n    types: [completed]\n    branches: [main]\n`),
  );
  assert.match(text, /^permissions: \{\}$/m);
  assert.doesNotMatch(check, /: write|secrets\./);
  assert.match(check, /^ {6}attempt: \$\{\{ github\.run_attempt \}\}$/m);
  assert.match(tag, /^ {4}if: needs\.check\.outputs\.tag != ''$/m);
  assert.match(tag, /^ {10}CHECKED: \$\{\{ needs\.check\.outputs\.attempt \}\}$/m);
  assert.doesNotMatch(tag, /^ {4}permissions:/m);
  assert.match(tag, /^ {10}SHA: \$\{\{ github\.event\.workflow_run\.head_sha \}\}$/m);
  assert.match(tag, /-f ref="refs\/tags\/\$TAG" -f sha="\$SHA"/);
  assert.match(tag, /^ {4}environment: release-tag$/m);
  assert.deepEqual(
    [...tag.matchAll(/^ {10}(permission-.+|owner.+|repositories.+)$/gm)].map(([, line]) => line),
    ["permission-contents: write"],
  );
});

suite("the tag workflow answers", { skip }, () => {
  test("tags the newest commit of a merged release pull request", () => {
    for (const branch of ["release/1.2.3", "release/1.2.3-again", "release/1.2.3-again2"]) {
      const { status, output } = run({ pulls: [from(branch)], tags: ["v1.2.30"] });
      assert.deepEqual({ status, output }, { status: 0, output: "tag=v1.2.3\n" }, branch);
    }
  });

  test("leaves every other commit alone", () => {
    const others: Record<string, readonly unknown[]> = {
      "no pull request": [],
      "another branch": [from("fix/later")],
      "a fork's branch": [from("release/1.2.3", "someone/pagestone")],
      "an earlier commit of the release": [pull({ merge_commit_sha: "b".repeat(40) })],
      "a pull request that is not merged": [pull({ merged_at: null })],
      "a merge into another branch": [pull({ base: { ref: "next" } })],
    };
    for (const [name, pulls] of Object.entries(others)) {
      const { status, output } = run({ pulls });
      assert.deepEqual({ status, output }, { status: 0, output: "" }, name);
    }
  });

  test("sets no tag twice", () => {
    const { status, output } = run({ pulls: [pull()], tags: ["v1.2.3"] });
    assert.deepEqual({ status, output }, { status: 0, output: "" });
  });
});

test("the tag goes to the last pull request that brought the version", { skip }, () => {
  const again = {
    ...from("release/1.2.3-again"),
    merged_at: "2026-12-27T09:00:00Z",
    merge_commit_sha: "b".repeat(40),
  };
  for (const closed of [
    [again, pull()],
    [pull(), again],
  ]) {
    const first = run({ pulls: [pull()], closed });
    assert.deepEqual([first.status, first.output], [1, ""]);
  }
  const second = run({
    pulls: [{ ...again, merge_commit_sha: SHA }],
    closed: [{ ...again, merge_commit_sha: SHA }, pull({ merge_commit_sha: "b".repeat(40) })],
  });
  assert.deepEqual([second.status, second.output], [0, "tag=v1.2.3\n"]);
  const others = [
    { ...again, head: { ...again.head, repo: { full_name: "someone/pagestone" } } },
    { ...again, merged_at: null },
    { ...again, head: { ...again.head, ref: "release/1.2.30" } },
  ];
  for (const other of others) {
    const { status, output } = run({ pulls: [pull()], closed: [other] });
    assert.deepEqual([status, output], [0, "tag=v1.2.3\n"]);
  }
});

suite("the tag workflow refuses", { skip }, () => {
  test("a version that has its tag on another commit", () => {
    const { status, stdout, output } = run({
      pulls: [pull()],
      tags: ["v1.2.3"],
      tagged: "b".repeat(40),
    });
    assert.deepEqual({ status, output }, { status: 1, output: "" });
    assert.match(stdout, /^::error::v1\.2\.3 is already set, on b{40}/m);
  });

  test("a branch and a version that differ, and says what to do", () => {
    for (const [branch, version] of [
      ["release/1.2.3", "1.2.4"],
      ["release/1x2x3", "1.2.3"],
      ["release/1.2", 1.2],
      ["release/1.2.3", null],
      ["release/old/release/1.2.3", "1.2.3"],
      ["release/1.2.3-fix", "1.2.3"],
      ["release/1.2.3-rc.1", "1.2.3-rc.1"],
      ["release/1.2.3", "1.2.3\n::warning::x"],
    ] as const) {
      const { status, stdout, output } = run({ pulls: [from(branch)], version });
      assert.deepEqual({ status, output }, { status: 1, output: "" }, branch);
      assert.match(stdout, /^::error::.*RELEASING\.md/m);
      assert.doesNotMatch(stdout, /^::warning::/m);
    }
  });

  test("a repeated second job, which would not check the commit again", () => {
    const step = tag.slice(tag.indexOf("run: |\n") + 7, tag.indexOf("      - name: Token"));
    const attempt = (checked: string) =>
      spawnSync("bash", ["-e", "-c", step], {
        encoding: "utf8",
        env: { CHECKED: checked, GITHUB_RUN_ATTEMPT: "2" },
      });
    assert.equal(attempt("2").status, 0);
    assert.equal(attempt("1").status, 1);
    assert.match(attempt("1").stdout, /::error::.*Re-run all jobs/);
  });

  test("a commit GitHub does not answer for", () => {
    const { status, output } = run();
    assert.deepEqual({ status, output }, { status: 1, output: "" });
  });
});
