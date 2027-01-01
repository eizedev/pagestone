// The operator's logo on the command line (docs/reference/branding.md#the-logo): on every cover that
// sends none, and a file it cannot use refuses only such a cover.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import {
  BLOCK_LIMITS,
  BrandingError,
  BrandingFileError,
  readBrandingLogo,
} from "../../src/engine/index.ts";
import { PNG } from "../engine/blocks/helpers.ts";
import { pagestone, problem, REQUEST, scratch, SERVICES_CSV } from "./run.ts";

/** A request with a cover that sends no logo of its own. */
const COVER = {
  schemaVersion: 1,
  report: { schemaVersion: 1, sections: [{ blocks: [{ type: "cover", title: "Services" }] }] },
};

/** The images in a PDF: its streams of the subtype Image. */
async function imagesIn(file: string): Promise<number> {
  const pdf = await PDFDocument.load(readFileSync(file), { updateMetadata: false });
  return pdf.context
    .enumerateIndirectObjects()
    .filter(
      ([, object]) =>
        object instanceof PDFRawStream &&
        object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"),
    ).length;
}

let work: ReturnType<typeof scratch>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "request.json"), JSON.stringify(REQUEST));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  writeFileSync(join(work.dir, "cover.json"), JSON.stringify(COVER));
  writeFileSync(join(work.dir, "logo.png"), Buffer.from(PNG, "base64"));
  // no viewBox and no size: the check of a drawing refuses it
  writeFileSync(join(work.dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
});
after(() => {
  work.remove();
});

test("the operator's logo stands on a cover that sends none", async () => {
  const output = (name: string) => join(work.dir, name);
  const args = (file: string) => ["render", "cover.json", "-o", output(file)];
  const env = { PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.png") };
  const branded = await pagestone(args("logo.pdf"), { cwd: work.dir, env });
  assert.equal(branded.code, EXIT_CODES.ok, branded.stderr);
  const plain = await pagestone(args("plain.pdf"), { cwd: work.dir });
  assert.equal(plain.code, EXIT_CODES.ok, plain.stderr);
  assert.deepEqual(
    [await imagesIn(output("logo.pdf")), await imagesIn(output("plain.pdf"))],
    [1, 0],
  );
});

test("a logo file that is refused, or cannot be read, stops the render of a cover without its own", async () => {
  const args = ["render", "cover.json", "--json", "-o", join(work.dir, "x.pdf")];
  const svg = await pagestone(args, {
    cwd: work.dir,
    env: { PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.svg") },
  });
  assert.equal(svg.code, EXIT_CODES.usage, svg.stderr);
  const found = problem(svg.stderr) as { code: string; hint?: string };
  assert.equal(found.code, "branding-invalid");
  assert.match(found.hint ?? "", /PAGESTONE_BRANDING_LOGO/);
  // a file that cannot be read keeps the exit code of files
  const missing = await pagestone(args, {
    cwd: work.dir,
    env: { PAGESTONE_BRANDING_LOGO: join(work.dir, "no-logo.png") },
  });
  assert.equal(missing.code, EXIT_CODES.file, missing.stderr);
  assert.equal((problem(missing.stderr) as { code: string }).code, "branding-unreadable");
  // a file larger than an image may be is refused after one byte more than the limit is read
  const large = join(work.dir, "large.png");
  writeFileSync(large, Buffer.alloc(BLOCK_LIMITS.imageBytes + 1));
  const tooLarge = await pagestone(args, {
    cwd: work.dir,
    env: { PAGESTONE_BRANDING_LOGO: large },
  });
  assert.equal(tooLarge.code, EXIT_CODES.usage, tooLarge.stderr);
  const refused = problem(tooLarge.stderr) as { code: string; message: string };
  assert.equal(refused.code, "branding-invalid");
  assert.match(refused.message, /more than 10485760 bytes/);
});

test("validate reads the logo as render does, and a report without a cover needs none", async () => {
  const env = { PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.svg") };
  const result = await pagestone(["validate", "cover.json", "--json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage, result.stderr);
  assert.equal((problem(result.stderr) as { code: string }).code, "branding-invalid");
  const data = ["--data", "services=services.csv"];
  for (const args of [
    ["validate", "request.json", ...data],
    ["render", "request.json", ...data, "-o", join(work.dir, "no-cover.pdf")],
  ]) {
    const other = await pagestone(args, { cwd: work.dir, env });
    assert.equal(other.code, EXIT_CODES.ok, other.stderr);
  }
});

test("the command line and the server read the same logo file to the same result", async () => {
  const args = ["render", "cover.json", "--json", "-o", join(work.dir, "x.pdf")];
  const files = ["logo.svg", "no-logo.png", ".", "large.png"].map((name) => join(work.dir, name));
  writeFileSync(files[3] ?? "", Buffer.alloc(BLOCK_LIMITS.imageBytes + 1));
  for (const logo of files) {
    // the server reads the logo with readBrandingLogo (src/engine/settings/operator-files.ts)
    const expected = await readBrandingLogo({ name: "Acme", logo }, BLOCK_LIMITS).then(
      () => assert.fail(`${logo} was read`),
      (error: unknown) => error,
    );
    assert.ok(expected instanceof BrandingError, logo);
    const run = await pagestone(args, { cwd: work.dir, env: { PAGESTONE_BRANDING_LOGO: logo } });
    const found = problem(run.stderr) as { code: string; message: string };
    assert.deepEqual([found.code, found.message], [expected.code, expected.message], logo);
    const exit = expected instanceof BrandingFileError ? EXIT_CODES.file : EXIT_CODES.usage;
    assert.equal(run.code, exit, logo);
  }
  // the control: a usable logo passes both
  const png = join(work.dir, "logo.png");
  assert.ok(await readBrandingLogo({ name: "Acme", logo: png }, BLOCK_LIMITS));
});

test("an operator's lower image limit refuses the logo of a cover", async () => {
  const args = ["render", "cover.json", "--json", "-o", join(work.dir, "x.pdf")];
  const lowered = await pagestone(args, {
    cwd: work.dir,
    env: {
      PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.png"),
      PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES: "10",
    },
  });
  assert.equal(lowered.code, EXIT_CODES.usage, lowered.stderr);
  const refused = problem(lowered.stderr) as { code: string; message: string };
  assert.equal(refused.code, "branding-invalid");
  assert.match(refused.message, /more than 10 bytes/);
  // the logo has 2 pixels
  const fewerPixels = await pagestone(args, {
    cwd: work.dir,
    env: {
      PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.png"),
      PAGESTONE_LIMITS_BLOCK_IMAGE_PIXELS: "1",
    },
  });
  assert.equal(fewerPixels.code, EXIT_CODES.usage, fewerPixels.stderr);
  const found = problem(fewerPixels.stderr) as { code: string; message: string };
  assert.equal(found.code, "branding-invalid");
  assert.match(found.message, /more than 1 pixels/);
});
