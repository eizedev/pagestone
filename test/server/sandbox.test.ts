// The print browser's sandbox level on the server (decision 0008): the started line names it, the
// ready line warns when the browser runs without the syscall filter at the level setuid, and a
// server open to anyone does not start at that level unless the operator accepts it with
// server.allowUnauthenticatedSetuid, which it then repeats in its log.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "../../src/server/start.ts";
import { warnOpenSetuid } from "../../src/server/sandbox.ts";
import type { Log } from "../../src/server/log.ts";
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

test("an open server at setuid does not start, and names the three ways out", async () => {
  let stderr = "";
  const code = await startServer({
    env: OPEN,
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  assert.equal(code, 2);
  assert.match(
    stderr,
    /browser\.sandbox is setuid without sign-in, and 0\.0\.0\.0 may be reached from other machines: its browser may lack the seccomp-bpf filter\./,
  );
  assert.match(stderr, /auth\.tokens/);
  // the loopback way out says when it holds, so it is not wrong in a container
  assert.match(
    stderr,
    /listen on 127\.0\.0\.1 without server\.publicUrl and server\.allowedHosts, where every caller runs in the same machine or container; or set server\.allowUnauthenticatedSetuid to true \(\S+getting-started\/host\/#a-host-without-user-namespaces\)\."/,
  );
  assert.match(stderr, /server\.allowUnauthenticatedSetuid/);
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
