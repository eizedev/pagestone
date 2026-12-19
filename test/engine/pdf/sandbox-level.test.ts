// The layers of its sandbox the browser must have at each level of browser.sandbox (decision 0008):
// `full` refuses the layers read to lack user namespaces or Chromium's filter, `setuid` allows them
// and warns where the filter is or may be missing. The refusal names the setting and its variable.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sandboxRefusal, sandboxWarning } from "../../../src/engine/pdf/chromium/sandbox-level.ts";
import type { SandboxLayers } from "../../../src/engine/pdf/chromium/sandbox-layers.ts";

const ALL: readonly SandboxLayers[] = [
  "namespaces+seccomp",
  "namespaces",
  "setuid+seccomp",
  "setuid",
  "setuid+unknown",
  "seatbelt",
  "windows",
  "unknown",
];

test("full refuses the layers read to lack user namespaces or the filter, and names the way out", () => {
  // the setuid helper stands in for user namespaces, so full refuses it also where the filter cannot be read
  const refused = ALL.filter((layers) => sandboxRefusal(layers, "full") !== undefined);
  assert.deepEqual(refused, ["namespaces", "setuid+seccomp", "setuid", "setuid+unknown"]);
  const message = sandboxRefusal("setuid", "full") ?? "";
  assert.match(message, /browser\.sandbox/);
  assert.match(message, /PAGESTONE_BROWSER_SANDBOX=setuid/);
  assert.match(message, /the setuid helper, without the seccomp-bpf filter/);
});

test("setuid refuses no layers: Chromium itself never starts without a sandbox", () => {
  for (const layers of ALL) assert.equal(sandboxRefusal(layers, "setuid"), undefined, layers);
});

test("setuid warns where the filter is missing or cannot be read, full where it could not check", () => {
  const warned = ALL.filter((layers) => sandboxWarning(layers, "setuid") !== undefined);
  assert.deepEqual(warned, ["namespaces", "setuid", "setuid+unknown", "unknown"]);
  assert.match(sandboxWarning("unknown", "setuid") ?? "", /could not be read/);
  const atFull = ALL.filter((layers) => sandboxWarning(layers, "full") !== undefined);
  assert.deepEqual(atFull, ["unknown"]);
  assert.match(sandboxWarning("unknown", "full") ?? "", /sandbox level full could not check them/);
});
