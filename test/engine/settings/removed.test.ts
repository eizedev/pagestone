// The settings a release took away (settings/removed.ts): one that is still set stops the program and
// says where its file goes, and one that was switched off says to take it out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsFromEnvironment, settingsFromObject } from "../../../src/engine/settings/check.ts";
import { linesOf } from "./helpers.ts";

const moved = (file: string) =>
  `This setting is gone: the look comes from a template. If you had a template company before this update, use another name wherever this says company. Move the file to company/${file} in the folder of templates.dir, and set templates.dir to a folder of your choice if it is not set. Then set templates.default to company, and remove this setting. The file needs no change. If templates.default names another template already, name that one as extends in company/template.json.`;
const TAKE_OUT = "This setting is gone: the look comes from a template. Remove the setting.";

test("a file it named goes into a template, by the kind of a logo", () => {
  for (const [design, logo, file] of [
    ["/srv/acme.json", "/srv/acme.svg", "logo.svg"],
    ["acme", "acme.PNG", "logo.png"],
    ["acme.json", "acme.jpeg", "logo.jpg"],
  ] as const) {
    const env = { PAGESTONE_DESIGN_FILE: design, PAGESTONE_BRANDING_LOGO: logo };
    assert.deepEqual(linesOf(settingsFromEnvironment(env)), [
      `PAGESTONE_DESIGN_FILE: ${moved("design.json")}`,
      `PAGESTONE_BRANDING_LOGO: ${moved(file)}`,
    ]);
    const layer = settingsFromObject({ design: { file: design }, branding: { logo } }, "c.json");
    assert.deepEqual(linesOf(layer), [
      `c.json, design.file: ${moved("design.json")}`,
      `c.json, branding.logo: ${moved(file)}`,
    ]);
  }
});

test("one that was off is taken out, and an empty variable is not set", () => {
  const off = settingsFromObject({ design: { file: null }, branding: { logo: null } }, "c.json");
  assert.deepEqual(linesOf(off), [
    `c.json, design.file: ${TAKE_OUT}`,
    `c.json, branding.logo: ${TAKE_OUT}`,
  ]);
  const none = settingsFromEnvironment({ PAGESTONE_BRANDING_LOGO: "none" });
  assert.deepEqual(linesOf(none), [`PAGESTONE_BRANDING_LOGO: ${TAKE_OUT}`]);
  assert.deepEqual(linesOf(settingsFromEnvironment({ PAGESTONE_DESIGN_FILE: "" })), []);
});
