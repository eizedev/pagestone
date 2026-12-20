// The print browser's sandbox level on the server (decision 0008): the started line names it, the
// ready line warns when the browser runs without the syscall filter at the level setuid, and a
// server open to anyone does not start at that level unless the operator accepts it with
// server.allowUnauthenticatedSetuid, which it then repeats in its log.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newToken, settingsFromEnvironment, tokenHash } from "../../src/engine/index.ts";
import { openServer } from "../../src/server/open.ts";
import { startServer } from "../../src/server/start.ts";
import { warnOpenSetuid } from "../../src/server/sandbox.ts";
import type { Log } from "../../src/server/log.ts";
import { settingsOf } from "../engine/settings/helpers.ts";
import { fakeEngine, linesOf, started } from "./helpers.ts";

const JSON_LOG = { PAGESTONE_LOG_FORMAT: "json" };
const OPEN = {
  ...JSON_LOG,
  PAGESTONE_SERVER_HOST: "0.0.0.0",
  PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true",
  PAGESTONE_BROWSER_SANDBOX: "setuid",
};

test("the started line names the level; at setuid the ready line warns of a missing filter", async () => {
  const engine = fakeEngine();
  engine.sandboxLayers = () => Promise.resolve("setuid");
  const lowered = await started({ ...JSON_LOG, PAGESTONE_BROWSER_SANDBOX: "setuid" }, engine);
  await lowered.server.close();
  const lines = linesOf(lowered);
  assert.equal(lines.find(({ msg }) => msg === "started")?.sandboxLevel, "setuid");
  const warning = lines.find(({ event }) => event === "sandbox_reduced");
  assert.equal(warning?.level, "warn");
  assert.equal(warning.sandbox, "setuid");
  assert.equal(warning.sandboxLevel, "setuid");
});

test("with the filter, or at full, the server warns of nothing", async () => {
  const full = await started(JSON_LOG);
  await full.server.close();
  assert.equal(linesOf(full).find(({ msg }) => msg === "started")?.sandboxLevel, "full");
  const filtered = fakeEngine();
  filtered.sandboxLayers = () => Promise.resolve("setuid+seccomp");
  const lowered = await started({ ...JSON_LOG, PAGESTONE_BROWSER_SANDBOX: "setuid" }, filtered);
  await lowered.server.close();
  for (const running of [full, lowered]) {
    assert.equal(
      linesOf(running).find(({ event }) => event === "sandbox_reduced"),
      undefined,
    );
  }
});

test("at full, layers that could not be read are a warning of their own", async () => {
  const engine = fakeEngine();
  engine.sandboxLayers = () => Promise.resolve("unknown");
  const full = await started(JSON_LOG, engine);
  await full.server.close();
  const warning = linesOf(full).find(({ event }) => event === "sandbox_unknown");
  assert.equal(warning?.level, "warn");
  assert.equal(warning.sandboxLevel, "full");
  assert.match(String(warning.msg), /could not check them/);
});

test("at setuid on loopback without sign-in, the server warns that a proxy on its machine is not detected", async () => {
  const unseen = (env: Record<string, string>) =>
    started({ ...JSON_LOG, ...env }).then(async (running) => {
      await running.server.close();
      return linesOf(running).find(({ event }) => event === "setuid_without_sign_in");
    });
  const warning = await unseen({ PAGESTONE_BROWSER_SANDBOX: "setuid" });
  assert.equal(warning?.level, "warn");
  assert.match(String(warning.msg), /A proxy on this machine is not detected/);
  assert.equal(await unseen({}), undefined);
  const folder = mkdtempSync(join(tmpdir(), "pagestone-setuid-"));
  try {
    const config = join(folder, "config.json");
    const tokens = [
      { name: "reports", sha256: tokenHash(newToken()).toString("base64url"), scopes: ["render"] },
    ];
    writeFileSync(config, JSON.stringify({ auth: { tokens } }));
    assert.equal(
      await unseen({ PAGESTONE_BROWSER_SANDBOX: "setuid", PAGESTONE_CONFIG: config }),
      undefined,
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("an open server at setuid does not start, names the three ways out and links the host page", async () => {
  // a host of 253 characters: the text has a fixed length, so the log's limit never cuts it
  const host = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`;
  let stderr = "";
  const code = await startServer({
    env: { ...OPEN, PAGESTONE_SERVER_HOST: host },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  assert.equal(code, 2);
  const [line] = stderr
    .trim()
    .split("\n")
    .map((text) => JSON.parse(text) as Record<string, string>);
  assert.equal(
    line?.msg,
    "The server does not start: browser.sandbox is setuid without sign-in, and it listens beyond " +
      "loopback (server.host): its browser may lack the seccomp-bpf filter. Set auth.tokens or " +
      "auth.issuers; listen on 127.0.0.1 without server.publicUrl and server.allowedHosts, only where " +
      "no proxy or other machine reaches it (a proxy on this machine is not detected); or set " +
      "server.allowUnauthenticatedSetuid to true.",
  );
  assert.equal(
    line.docs,
    "https://pagestone.dev/getting-started/host/#a-host-without-user-namespaces",
  );
});

/** What a server at setuid without sign-in on loopback writes to standard error, and its exit. */
async function onLoopback(env: Record<string, string>) {
  let stderr = "";
  const code = await startServer({
    env: { PAGESTONE_BROWSER_SANDBOX: "setuid", ...env },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  return { code, stderr };
}

test("on loopback, a public address or another host it takes counts as reached from other machines", async () => {
  const proxied = await onLoopback({ PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example.com" });
  const ipv6 = await onLoopback({ PAGESTONE_SERVER_PUBLIC_URL: "http://[2001:db8::1]:3000" });
  assert.equal(ipv6.code, 2);
  assert.equal(proxied.code, 2);
  assert.match(
    proxied.stderr,
    /and server\.publicUrl names an address beyond loopback: its browser/,
  );
  const service = await onLoopback({ PAGESTONE_SERVER_ALLOWED_HOSTS: "localhost,pagestone" });
  assert.equal(service.code, 2);
  assert.match(
    service.stderr,
    /and server\.allowedHosts names a host beyond loopback: its browser/,
  );
});

test("on loopback, a public address on loopback opens nothing, and the setting starts a proxied one with its warning", async () => {
  const local = await started({
    ...JSON_LOG,
    PAGESTONE_BROWSER_SANDBOX: "setuid",
    PAGESTONE_SERVER_PUBLIC_URL: "http://localhost:3000",
  });
  await local.server.close();
  assert.equal(
    linesOf(local).find(({ event }) => event === "open_setuid"),
    undefined,
  );
  // URL writes an IPv6 address in brackets; loopback still
  const local6 = await started({
    ...JSON_LOG,
    PAGESTONE_BROWSER_SANDBOX: "setuid",
    PAGESTONE_SERVER_PUBLIC_URL: "http://[::1]:3000",
  });
  await local6.server.close();
  assert.equal(
    linesOf(local6).find(({ event }) => event === "open_setuid"),
    undefined,
  );
  const proxied = await started({
    ...JSON_LOG,
    PAGESTONE_BROWSER_SANDBOX: "setuid",
    PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example.com",
    PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED_SETUID: "true",
  });
  await proxied.server.close();
  const warning = linesOf(proxied).find(({ event }) => event === "open_setuid");
  assert.match(String(warning?.msg), /and server\.publicUrl names an address beyond loopback, as/);
});

test("with server.allowUnauthenticatedSetuid it starts and warns at every level but off", async () => {
  const open = await started({
    ...OPEN,
    PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED_SETUID: "true",
    PAGESTONE_LOG_LEVEL: "error",
  });
  await open.server.close();
  const warning = linesOf(open).find(({ event }) => event === "open_setuid");
  assert.equal(warning?.level, "warn");
  assert.equal(warning.host, "0.0.0.0");
  assert.match(String(warning.msg), /and it listens beyond loopback \(server\.host\), as/);
});

test("the setting alone opens nothing: on loopback, or at full, it says nothing", async () => {
  for (const env of [
    { ...JSON_LOG, PAGESTONE_BROWSER_SANDBOX: "setuid" },
    { ...OPEN, PAGESTONE_BROWSER_SANDBOX: "full" },
  ]) {
    const running = await started({
      ...env,
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED_SETUID: "true",
    });
    await running.server.close();
    assert.equal(
      linesOf(running).find(({ event }) => event === "open_setuid"),
      undefined,
    );
  }
});

test("the warning of an open server at setuid repeats until the server stops", async () => {
  const events: unknown[] = [];
  const log = { write: (_level: string, event: string) => events.push(event) } as unknown as Log;
  const quiet = warnOpenSetuid(log, "open", "0.0.0.0", 10);
  await new Promise((resolve) => setTimeout(resolve, 55));
  quiet();
  const written = events.length;
  assert.ok(written >= 3, `${String(written)} warnings`);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(events.length, written, "no warning once it stopped");
  assert.ok(events.every((event) => event === "open_setuid"));
});

test("the refusal of an open, lowered sandbox links the docs of the settings' branding", () => {
  const env = { ...OPEN, PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true" };
  const own = settingsOf(
    settingsFromEnvironment({ ...env, PAGESTONE_BRANDING_DOCS_URL: "https://docs.example/" }),
  );
  assert.match(openServer(own, false).docs ?? "", /^https:\/\/docs\.example\//);
  const off = settingsOf(settingsFromEnvironment({ ...env, PAGESTONE_BRANDING_DOCS_URL: "none" }));
  const refused = openServer(off, false);
  assert.equal(typeof refused.problem, "string");
  assert.equal(refused.docs, undefined);
  // signed in, the same server starts
  assert.equal(openServer(own, true).problem, undefined);
});
