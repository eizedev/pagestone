import assert from "node:assert/strict";
import { delimiter } from "node:path";
import { test } from "node:test";
import {
  resolveSettings,
  settingsFromEnvironment,
  settingsFromObject,
} from "../../../src/engine/settings/check.ts";
import { settingsWith } from "../../../src/engine/settings/settings.ts";

/** The messages of the problems of one source. */
const messages = (layer: { problems: readonly { message: string }[] }) =>
  layer.problems.map(({ message }) => message);

test("webhooks are off, without keys or hosts, and the server has no public address by default", () => {
  const settings = settingsWith();
  assert.deepEqual(settings.webhooks, { enabled: false, keyFiles: [], allowedHosts: [] });
  assert.equal(settings.server.publicUrl, "");
});

test("a variable separates key files as PATH does and host names by commas", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_WEBHOOKS_ENABLED: "true",
    PAGESTONE_WEBHOOKS_KEY_FILES: ["/run/secrets/new.pem", "/run/secrets/old.pem"].join(delimiter),
    PAGESTONE_WEBHOOKS_ALLOWED_HOSTS: " Hooks.Example.com , ci.example.org,",
  });
  const resolved = resolveSettings([layer]);
  assert.ok("settings" in resolved);
  assert.deepEqual(resolved.settings.webhooks, {
    enabled: true,
    keyFiles: ["/run/secrets/new.pem", "/run/secrets/old.pem"],
    // compared as an address's host is: in lower case
    allowedHosts: ["hooks.example.com", "ci.example.org"],
  });
});

test("the file takes lists as JSON arrays", () => {
  const layer = settingsFromObject(
    { webhooks: { keyFiles: ["/keys/a.pem"], allowedHosts: ["hooks.example.com"] } },
    "config.json",
  );
  assert.deepEqual(layer.problems, []);
  assert.deepEqual(layer.values["webhooks.keyFiles"], ["/keys/a.pem"]);
});

test("refuses a list that is none, too long, or holds a wrong entry, and names the entry", () => {
  const layer = settingsFromObject(
    {
      webhooks: {
        keyFiles: ["/a.pem", "relative.pem"],
        allowedHosts: "hooks.example.com",
      },
    },
    "config.json",
  );
  assert.deepEqual(messages(layer), [
    'Entry 2, "relative.pem", is not an absolute path.',
    '"hooks.example.com" is not a list.',
  ]);
  const many = settingsFromObject(
    { webhooks: { keyFiles: ["/1", "/2", "/3", "/4", "/5"] } },
    "config.json",
  );
  assert.deepEqual(messages(many), ["The list holds more than 4 entries, the most it may."]);
  const env = settingsFromEnvironment({ PAGESTONE_WEBHOOKS_ALLOWED_HOSTS: "ok.example,https://x" });
  assert.deepEqual(messages(env), ['Entry 2, "https://x", is not a host name.']);
});

test("takes a public address with a path, without its trailing slash", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example.com/pdf/",
  });
  assert.equal(layer.values["server.publicUrl"], "https://reports.example.com/pdf");
});

test("refuses a public address of another scheme, with a user, a query or a fragment", () => {
  for (const url of [
    "ftp://reports.example.com",
    "https://user:secret@reports.example.com",
    "https://reports.example.com/?a=1",
    "https://reports.example.com/#top",
    "reports.example.com",
  ]) {
    const layer = settingsFromObject({ server: { publicUrl: url } }, "config.json");
    assert.equal(layer.problems.length, 1, url);
    // the problem quotes nothing of the value, which may hold a password
    assert.equal(
      layer.problems[0]?.message,
      "The value is not an http or https address without a user, a query or a fragment.",
    );
  }
});
