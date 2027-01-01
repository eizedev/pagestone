// The operator's fonts on the command line (docs/concepts/fonts.md#your-own-fonts): what is wrong with
// them is said once the report prints or is checked, and a folder that is missing is a wrong setting.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { fontFolder, inFont } from "../engine/fonts/own.ts";
import { companyFolder, PLAIN } from "../engine/operator-design.ts";
import { pagestone, problem, scratch } from "./run.ts";

const BROKEN = "fonts.dir, boxes-bold.ttf: It is no TTF, OTF, WOFF or WOFF2 font.";
const NOTE =
  "fonts.dir: The font Boxes TTF has no bold file, so bold text prints in its regular one, thickened.";

let work: ReturnType<typeof scratch>;
let fonts: ReturnType<typeof fontFolder>;
before(() => {
  work = scratch();
  fonts = fontFolder("boxes-regular.ttf");
  fonts.write("boxes-bold.ttf", "no font");
  writeFileSync(join(work.dir, "plain.json"), JSON.stringify(PLAIN));
});
after(() => {
  work.remove();
  fonts.remove();
});

const run = (args: string[], env: Record<string, string> = {}) =>
  pagestone(args, { cwd: work.dir, env: { PAGESTONE_FONTS_DIR: fonts.dir, ...env } });

test("render and validate name a broken font file and a missing weight, and succeed", async () => {
  for (const args of [
    ["validate", "plain.json"],
    ["render", "plain.json", "-o", "plain.pdf"],
  ]) {
    const text = await run(args);
    assert.equal(text.code, EXIT_CODES.ok, text.stderr);
    for (const line of [BROKEN, NOTE]) assert.ok(text.stderr.includes(`: warning: ${line}\n`));
    const json = await run([...args, "--json"]);
    assert.equal(json.code, EXIT_CODES.ok, json.stderr);
    const { settings } = problem(json.stderr) as {
      settings?: { source: string; message: string }[];
    };
    assert.deepEqual(
      settings?.map(({ source, message }) => `${source}: ${message}`),
      [BROKEN, NOTE],
    );
  }
});

test("a folder of fonts that is missing is a wrong setting", async () => {
  const missing = { PAGESTONE_FONTS_DIR: join(work.dir, "nowhere") };
  const { code, stderr } = await run(["validate", "plain.json"], missing);
  assert.equal(code, EXIT_CODES.usage);
  assert.match(stderr, /fonts\.dir: The folder does not exist\./);
});

test("the one problem of a broken design is said once", async (t) => {
  const company = companyFolder(inFont("Corporate"));
  t.after(company.remove);
  const { code, stderr } = await run(["validate", "plain.json"], {
    PAGESTONE_DESIGN_FILE: company.design,
  });
  assert.equal(code, EXIT_CODES.input);
  assert.equal(stderr.split("The list starts with the font Corporate").length - 1, 1, stderr);
  assert.match(stderr, /boxes-bold\.ttf: It is no TTF/);
});
