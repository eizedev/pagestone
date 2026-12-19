// The settings that name a file or a folder: a relative path counts from the configuration file's
// folder in the file, and from the working folder in a variable, so the same file works from any
// folder the server or the command starts in.
import assert from "node:assert/strict";
import { delimiter, join, resolve, win32 } from "node:path";
import { test } from "node:test";
import {
  resolvedPaths,
  settingsFromEnvironment,
  settingsFromObject,
} from "../../../src/engine/settings/check.ts";
import { pathSetting } from "../../../src/engine/settings/kinds.ts";
import { SETTINGS } from "../../../src/engine/settings/settings.ts";
import { settingsOf } from "./helpers.ts";

/** The folder of the configuration file in these tests; nothing is read from it. */
const FOLDER = resolve("operator", "config");

test("a relative path in the file counts from the file's folder", () => {
  const file = settingsFromObject(
    {
      jobs: { dir: "jobs" },
      templates: { dir: "../templates" },
      webhooks: { keyFiles: ["keys/a.pem", "/srv/keys/b.pem"] },
      branding: { logo: "logo.png", icon: "./icon.png" },
    },
    "pagestone.json",
    FOLDER,
  );
  assert.deepEqual(file.problems, []);
  const settings = settingsOf(file);
  assert.equal(settings.jobs.dir, join(FOLDER, "jobs"));
  assert.equal(settings.templates.dir, resolve(FOLDER, "../templates"));
  assert.deepEqual(settings.webhooks.keyFiles, [
    join(FOLDER, "keys/a.pem"),
    resolve("/srv/keys/b.pem"),
  ]);
  assert.equal(settings.branding.logo, join(FOLDER, "logo.png"));
  assert.equal(settings.branding.icon, join(FOLDER, "icon.png"));
});

test("a relative path in a variable counts from the working folder", () => {
  const env = settingsFromEnvironment({
    PAGESTONE_JOBS_DIR: "jobs",
    PAGESTONE_TEMPLATES_DIR: "templates",
    PAGESTONE_WEBHOOKS_KEY_FILES: ["a.pem", "keys/b.pem"].join(delimiter),
    PAGESTONE_BRANDING_LOGO: "logo.png",
  });
  assert.deepEqual(env.problems, []);
  const settings = settingsOf(env);
  assert.equal(settings.jobs.dir, resolve("jobs"));
  assert.equal(settings.templates.dir, resolve("templates"));
  assert.deepEqual(settings.webhooks.keyFiles, [resolve("a.pem"), resolve("keys/b.pem")]);
  assert.equal(settings.branding.logo, resolve("logo.png"));
});

test("a variable wins over the file with its own folder, and a logo switched off stays off", () => {
  const file = settingsFromObject({ branding: { logo: "logo.png" } }, "c.json", FOLDER);
  const env = settingsFromEnvironment({ PAGESTONE_BRANDING_LOGO: "other.png" });
  assert.equal(settingsOf(file, env).branding.logo, resolve("other.png"));
  const off = settingsFromObject({ branding: { logo: null } }, "c.json", FOLDER);
  assert.equal(settingsOf(off).branding.logo, null);
});

test("names every setting that holds a path, and no other", () => {
  const paths = SETTINGS.filter(pathSetting).map(({ key }) => key);
  assert.deepEqual(paths.toSorted(), [
    "branding.icon",
    "branding.logo",
    "jobs.dir",
    "templates.dir",
    "webhooks.keyFiles",
  ]);
});

test("Windows paths: absolute ones stay, relative ones count from the base, as Windows reads them", () => {
  const values = {
    "jobs.dir": "C:\\jobs",
    "templates.dir": "templates",
    "branding.logo": "\\logo.png",
    "branding.icon": "D:icon.png",
    "webhooks.keyFiles": ["C:a.pem", "keys\\b.pem"],
  };
  const resolved = resolvedPaths(values, "D:\\operator", win32);
  assert.equal(resolved["jobs.dir"], "C:\\jobs");
  assert.equal(resolved["templates.dir"], "D:\\operator\\templates");
  // rooted without a drive: the base's drive
  assert.equal(resolved["branding.logo"], "D:\\logo.png");
  // drive-relative on the base's drive: from the base
  assert.equal(resolved["branding.icon"], "D:\\operator\\icon.png");
  const [other, nested] = resolved["webhooks.keyFiles"] as string[];
  // drive-relative on another drive: from that drive's working folder, never from the base
  assert.ok(other?.startsWith("C:\\"), other);
  assert.ok(!other?.startsWith("D:\\operator"), other);
  assert.equal(nested, "D:\\operator\\keys\\b.pem");
});
