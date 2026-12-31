// The command `token new`: it prints a new token once and the entry for auth.tokens with its hash,
// an entry the server's check takes; it refuses what would make no valid token.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Io } from "../../src/cli/commands.ts";
import { tokenNew } from "../../src/cli/token.ts";
import { checkTokens, type TokenEntry } from "../../src/engine/auth/tokens.ts";
import { tokenHash } from "../../src/engine/index.ts";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { pagestone } from "./run.ts";

test("prints the token and the entry with its hash, which the server's check takes", async () => {
  const { code, stdout } = await pagestone([
    "token",
    "new",
    "--name",
    "reports",
    "--scope",
    "render",
    "--expires",
    "2999-06-30",
    "--json",
  ]);
  assert.equal(code, EXIT_CODES.ok);
  const { token, entry } = JSON.parse(stdout.toString()) as { token: string; entry: unknown };
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(entry, {
    name: "reports",
    sha256: tokenHash(token).toString("base64url"),
    scopes: ["render"],
    expires: "2999-06-30",
  });
  assert.deepEqual(checkTokens([entry]), { tokens: [entry] });
});

test("as text, shows the token once and the entry as JSON to copy", async () => {
  const { code, stdout } = await pagestone(["token", "new", "--name", "ci", "--scope", "render"]);
  assert.equal(code, EXIT_CODES.ok);
  const text = stdout.toString();
  const token = /^ {2}([A-Za-z0-9_-]{43})$/m.exec(text)?.[1] ?? "";
  const entry = JSON.parse(text.slice(text.indexOf("{"))) as { sha256: string };
  assert.deepEqual(entry, {
    name: "ci",
    sha256: tokenHash(token).toString("base64url"),
    scopes: ["render"],
  });
  assert.equal(text.split(token).length, 2, "the token is shown once");
});

test("gives a token that replaces another its owner, and takes a set of scopes", async () => {
  const args = ["--name", "reports-2027", "--owner", "reports", "--scope", "user", "--json"];
  const { code, stdout } = await pagestone(["token", "new", ...args]);
  assert.equal(code, EXIT_CODES.ok);
  const { entry } = JSON.parse(stdout.toString()) as { entry: TokenEntry };
  assert.deepEqual([entry.name, entry.owner, entry.scopes], ["reports-2027", "reports", ["user"]]);
  assert.ok("tokens" in checkTokens([entry]));
});

test("refuses what would make no valid token, as a usage error", async () => {
  const cases: [string[], RegExp][] = [
    [["--scope", "render"], /Give the token a name with --name/],
    [["--name", "a\tb", "--scope", "render"], /one printable line/],
    [["--name", "ci", "--owner", " x", "--scope", "render"], /The owner must be one printable/],
    [["--name", "ci"], /Give at least one --scope/],
    [["--name", "ci", "--scope", "admin"], /"admin" is not a scope or a set\. They are: render/],
    [["--name", "ci", "--scope", "render", "--expires", "2027-02-30"], /YYYY-MM-DD/],
    [["--name", "ci", "--scope", "render", "--expires", "2000-01-01"], /2000-01-01 has passed/],
  ];
  for (const [args, message] of cases) {
    const { code, stdout, stderr } = await pagestone(["token", "new", ...args]);
    assert.equal(code, EXIT_CODES.usage, args.join(" "));
    assert.match(stderr, message);
    assert.equal(stdout.length, 0);
  }
});

test("knows only token new, and shows its help", async () => {
  const wrong = await pagestone(["token", "list"]);
  assert.equal(wrong.code, EXIT_CODES.usage);
  assert.match(wrong.stderr, /The command is "token new"/);
  const help = await pagestone(["token", "new", "--help"]);
  assert.equal(help.code, EXIT_CODES.ok);
  assert.match(help.stdout.toString(), /--scope <scope>/);
});

test("the tokens page shows what token new writes, with a hash of no token it shows", () => {
  const page = readFileSync("docs/reference/tokens.md", "utf8");
  const shown = /```text\n([\s\S]*?)```/.exec(page)?.[1] ?? "";
  const token = /^ {2}([A-Za-z0-9_-]{43})$/m.exec(shown)?.[1] ?? "";
  const entry = JSON.parse(shown.slice(shown.indexOf("{"))) as TokenEntry;
  // an entry copied from the page must not let the page's token in
  assert.notEqual(entry.sha256, tokenHash(token).toString("base64url"));
  assert.deepEqual(checkTokens([entry]), { tokens: [entry] });
  let written = "";
  const io = { stdout: { write: (text: string) => (written += text) } } as unknown as Io;
  tokenNew(
    { name: entry.name, scope: [...entry.scopes], expires: entry.expires ?? "" },
    io,
    new Date("2027-01-01T00:00:00Z"),
  );
  const made = /^ {2}([A-Za-z0-9_-]{43})$/m.exec(written)?.[1] ?? "";
  const madeHash = tokenHash(made).toString("base64url");
  assert.equal(written.replace(made, token).replace(madeHash, entry.sha256), shown);
});
