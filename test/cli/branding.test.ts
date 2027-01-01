// The command line under an operator's own name, as people run it: with the branding variables set,
// no help, message, error or PDF names Pagestone or links its site (decision 0002). The command
// stays `pagestone`, and a message that says what to type names it. test/repository/branding.test.ts
// checks the texts of the code itself; this checks what reaches the reader.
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
  DEFAULT_BRANDING,
  readBrandingLogo,
} from "../../src/engine/index.ts";
import { PNG } from "../engine/blocks/helpers.ts";
import {
  namesPagestone as named,
  pagestone,
  problem,
  REQUEST,
  scratch,
  SERVICES_CSV,
} from "./run.ts";

/** An operator who replaces the name and switches off the links to Pagestone's site. */
const NEUTRAL = {
  PAGESTONE_BRANDING_NAME: "Acme Reports",
  PAGESTONE_BRANDING_DOCS_URL: "none",
  PAGESTONE_BRANDING_SUPPORT: "none",
};

/** A request validation refuses in several places, each with its hint from the schemas. */
const INVALID = {
  $schema: 1,
  schemaVersion: 1,
  locale: { language: "xx-u-co-phonebk" },
  report: {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "text", format: "rst", content: "x" }, { type: "chart" }] }],
  },
  extra: true,
};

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
  writeFileSync(join(work.dir, "invalid.json"), JSON.stringify(INVALID));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  writeFileSync(join(work.dir, "cover.json"), JSON.stringify(COVER));
  writeFileSync(join(work.dir, "logo.png"), Buffer.from(PNG, "base64"));
  // no viewBox and no size: the check of a drawing refuses it
  writeFileSync(join(work.dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
});
after(() => {
  work.remove();
});

test("under another name, the help of every command shows the name and no link to Pagestone's site", async () => {
  for (const args of [
    ["--help"],
    [],
    ...["render", "validate", "install-browser"].map((c) => [c, "--help"]),
  ]) {
    const result = await pagestone(args, { env: NEUTRAL });
    const help = result.stdout.toString() + result.stderr;
    assert.match(help, /Usage: Acme Reports/, args.join(" "));
    assert.ok(!named(help), help);
  }
  // the plan of the installer, which downloads nothing
  const plan = await pagestone(["install-browser", "--dry-run"], { env: NEUTRAL });
  assert.equal(plan.code, EXIT_CODES.ok, plan.stderr);
  assert.match(plan.stdout.toString(), /^Acme Reports installs the print browser/);
  assert.ok(!named(plan.stdout.toString() + plan.stderr), plan.stdout.toString());
});

test("under another name, usage errors and every validation error, as text and as JSON, do not name Pagestone", async () => {
  const runs = [
    ["print"],
    ["render", "--bogus"],
    ["validate", "invalid.json"],
    ["validate", "invalid.json", "--json"],
    ["validate", "missing.json"],
  ];
  for (const args of runs) {
    const result = await pagestone(args, { cwd: work.dir, env: NEUTRAL });
    assert.notEqual(result.code, EXIT_CODES.ok, args.join(" "));
    assert.ok(!named(result.stderr), result.stderr);
  }
  const errors =
    problem((await pagestone(runs[3] ?? [], { cwd: work.dir, env: NEUTRAL })).stderr).errors ?? [];
  assert.ok(errors.length >= 4, JSON.stringify(errors));
});

test("under another name, a hint that says what to type names the command, and the message the name", async () => {
  const unknown = await pagestone(["print"], { env: NEUTRAL });
  assert.equal(unknown.code, EXIT_CODES.usage);
  assert.match(unknown.stderr, /^Acme Reports: .*\n.*Run "pagestone --help" for the commands\.$/m);
  const option = await pagestone(["render", "--bogus"], { env: NEUTRAL });
  assert.match(option.stderr, /^Run "pagestone render --help" for the options\.$/m);
  // the check of every test here lets only the command pass, not the name or its site
  assert.deepEqual(
    [named(unknown.stderr), named("Pagestone"), named("pagestone.dev")],
    [false, true, true],
  );
});

test("under another name, a browser that does not start names the command to install it, and no docs link", async () => {
  const env = { ...NEUTRAL, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "no-browsers") };
  const args = ["render", "request.json", "--data", "services=services.csv"];
  const text = await pagestone(args, { cwd: work.dir, env });
  assert.equal(text.code, EXIT_CODES.engine, text.stderr);
  assert.match(text.stderr, /^Acme Reports: .*\(browser-missing\)$/m);
  assert.match(text.stderr, /^- run "pagestone install-browser" once$/m);
  // the hint names the folder the operator chose, here a temporary one with "pagestone" in its name
  assert.ok(!named(text.stderr.replaceAll(work.dir, "<work>")), text.stderr);
  const json = problem((await pagestone([...args, "--json"], { cwd: work.dir, env })).stderr);
  assert.equal((json as { docs?: string }).docs, undefined);
});

test("under another name, the PDF names the operator as its producer", async () => {
  const output = join(work.dir, "acme.pdf");
  const args = ["render", "request.json", "--data", "services=services.csv", "-o", output];
  const result = await pagestone(args, { cwd: work.dir, env: NEUTRAL });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  // read through pdf-lib: the metadata strings are hex-encoded UTF-16, so the bytes would not show them
  const pdf = await PDFDocument.load(readFileSync(output), { updateMetadata: false });
  assert.equal(pdf.getProducer(), "Acme Reports");
  const fields = [
    pdf.getTitle(),
    pdf.getAuthor(),
    pdf.getSubject(),
    pdf.getKeywords(),
    pdf.getCreator(),
  ];
  assert.deepEqual(fields, ["Services", undefined, undefined, undefined, undefined]);
});

test("without settings, the help links the docs and the issue tracker, and the PDF says Pagestone", async () => {
  const help = (await pagestone(["--help"])).stdout.toString();
  const lines = help.split("\n");
  assert.ok(lines.includes(`Docs: ${DEFAULT_BRANDING.docsUrl ?? ""}reference/cli/`), help);
  assert.ok(lines.includes(DEFAULT_BRANDING.support ?? ""), help);
  const output = join(work.dir, "default.pdf");
  const args = ["render", "request.json", "--data", "services=services.csv", "-o", output];
  assert.equal((await pagestone(args, { cwd: work.dir })).code, EXIT_CODES.ok);
  const pdf = await PDFDocument.load(readFileSync(output), { updateMetadata: false });
  assert.equal(pdf.getProducer(), "Pagestone");
});

test("a browser that is not installed links its code's entry under the docs base", async () => {
  const env = {
    PAGESTONE_BRANDING_DOCS_URL: "https://intranet.example/reports/",
    PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "no-browsers"),
  };
  const args = ["render", "request.json", "--data", "services=services.csv"];
  const text = await pagestone(args, { cwd: work.dir, env });
  assert.match(
    text.stderr,
    /^See https:\/\/intranet\.example\/reports\/reference\/problems\/#browser-missing$/m,
  );
});

test("PAGESTONE_CLI_NAME wins over the branding name in the command line", async () => {
  const env = { ...NEUTRAL, PAGESTONE_CLI_NAME: "acme" };
  assert.match((await pagestone(["--help"], { env })).stdout.toString(), /^Usage: acme /);
});

test("a branding value that cannot be used is a wrong setting that names its variable", async () => {
  const env = { PAGESTONE_BRANDING_DOCS_URL: "docs.example" };
  const result = await pagestone(["validate", "missing.json", "--json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage);
  const found = problem(result.stderr) as { code: string; settings?: { source: string }[] };
  assert.equal(found.code, "settings-invalid");
  assert.deepEqual(
    found.settings?.map(({ source }) => source),
    ["PAGESTONE_BRANDING_DOCS_URL"],
  );
});

test("a wrong branding value is reported under a valid branding name, and the help shows the defaults for it", async () => {
  const env = {
    PAGESTONE_BRANDING_NAME: "Acme Reports",
    PAGESTONE_BRANDING_DOCS_URL: "docs.example",
  };
  const result = await pagestone(["validate", "missing.json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage);
  assert.match(result.stderr, /^Acme Reports: .*\(settings-invalid\)$/m);
  // an invalid name itself falls back to the command
  const bad = await pagestone(["validate", "missing.json"], {
    cwd: work.dir,
    env: { PAGESTONE_BRANDING_NAME: "a\u0007b" },
  });
  assert.match(bad.stderr, /^pagestone: .*\(settings-invalid\)$/m);
  // the help does not read the settings: it shows the valid name and the default docs link, which
  // is none under another name
  const help = await pagestone(["--help"], { env });
  assert.equal(help.code, EXIT_CODES.ok, help.stderr);
  assert.match(help.stdout.toString(), /^Usage: Acme Reports /);
  assert.doesNotMatch(help.stdout.toString(), /Docs:|pagestone\.dev|eizedev\/pagestone\/issues/);
});

test("the branding of the configuration file applies, PAGESTONE_CONFIG's before --config is read and --config's after", async () => {
  const config = (name: string, file: string) => {
    writeFileSync(join(work.dir, file), JSON.stringify({ branding: { name, docsUrl: null } }));
    return join(work.dir, file);
  };
  const env = { PAGESTONE_CONFIG: config("Env Reports", "env-config.json") };
  const help = await pagestone(["--help"], { env });
  assert.match(help.stdout.toString(), /^Usage: Env Reports /);
  assert.doesNotMatch(help.stdout.toString(), /pagestone\.dev/);
  // a command that reads --config reports under that file's name
  const args = ["validate", "missing.json", "--config", config("Flag Reports", "flag.json")];
  const run = await pagestone(args, { cwd: work.dir, env });
  assert.match(run.stderr, /^Flag Reports: /m);
  // also when a setting of that file is wrong: its valid name stands in front of the problem
  const wrong = join(work.dir, "wrong.json");
  writeFileSync(wrong, JSON.stringify({ branding: { name: "Flag Reports", docsUrl: "x" } }));
  const refused = await pagestone(["validate", "missing.json", "--config", wrong], {
    cwd: work.dir,
  });
  assert.match(refused.stderr, /^Flag Reports: .*\(settings-invalid\)$/m);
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

test("a logo file that is refused, or cannot be read, stops the render before the request is read", async () => {
  const args = ["render", "missing.json", "--json", "-o", join(work.dir, "x.pdf")];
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

test("validate reads the logo as render does and refuses the same file", async () => {
  const env = { PAGESTONE_BRANDING_LOGO: join(work.dir, "logo.svg") };
  const result = await pagestone(["validate", "request.json", "--json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage, result.stderr);
  assert.equal((problem(result.stderr) as { code: string }).code, "branding-invalid");
});

test("the command line and the server read the same logo file to the same result", async () => {
  const args = ["render", "missing.json", "--json", "-o", join(work.dir, "x.pdf")];
  const files = ["logo.svg", "no-logo.png", ".", "large.png"].map((name) => join(work.dir, name));
  writeFileSync(files[3] ?? "", Buffer.alloc(BLOCK_LIMITS.imageBytes + 1));
  for (const logo of files) {
    // the server reads the logo with readBrandingLogo (src/server/start.ts)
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

test("an operator's lower image limit stops the render at the logo, before the request is read", async () => {
  const args = ["render", "missing.json", "--json", "-o", join(work.dir, "x.pdf")];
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
