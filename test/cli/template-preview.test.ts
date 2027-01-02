// pagestone template preview: a sample report, or a request of one's own, printed with a template
// from a folder that no setting names.
import assert from "node:assert/strict";
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { TEMPLATE_EXAMPLES } from "../../src/engine/index.ts";
import { inFolder, namesPagestone, pagestone, problem, REQUEST, SERVICES_CSV } from "./run.ts";

const pagesOf = async (file: string) => (await PDFDocument.load(readFileSync(file))).getPages();

test("each example prints the sample report, its last page landscape, without a warning", async () => {
  for (const { name } of TEMPLATE_EXAMPLES) {
    await inFolder(async (cwd) => {
      await pagestone(["template", "example", name], { cwd });
      const { code, stdout, stderr } = await pagestone(["template", "preview", name], { cwd });
      assert.equal(code, EXIT_CODES.ok, stderr);
      assert.equal(stderr, "");
      assert.match(stdout.toString(), new RegExp(`^Printed ${name}-preview\\.pdf\\.`));
      assert.match(stdout.toString(), new RegExp(`^ {2}pagestone template check ${name}$`, "m"));
      const pages = await pagesOf(join(cwd, `${name}-preview.pdf`));
      assert.equal(pages.length, 5);
      const { width = 0, height = 0 } = pages.at(-1)?.getSize() ?? {};
      assert.ok(width > height, "the last page is landscape");
    });
  }
});

test("a second preview replaces the first, and -o and a request of one's own take their places", async () => {
  await inFolder(async (cwd) => {
    await pagestone(["template", "new", "acme"], { cwd });
    writeFileSync(join(cwd, "acme-preview.pdf"), "the one before");
    const again = await pagestone(["template", "preview", "acme", "--json"], { cwd });
    assert.deepEqual(JSON.parse(again.stdout.toString()), {
      template: "acme",
      folder: join(cwd, "acme"),
      output: "acme-preview.pdf",
      next: "pagestone template check acme",
    });
    assert.equal((await pagesOf(join(cwd, "acme-preview.pdf"))).length, 5);

    writeFileSync(join(cwd, "own.json"), JSON.stringify({ ...REQUEST, template: "sla" }));
    writeFileSync(join(cwd, "services.csv"), SERVICES_CSV);
    const args = ["preview", "./acme", "own.json", "--data", "services=services.csv"];
    const own = await pagestone(["template", ...args, "-o", "own.pdf"], { cwd });
    assert.equal(own.code, EXIT_CODES.ok, own.stderr);
    assert.equal((await pagesOf(join(cwd, "own.pdf"))).length, 1);

    const piped = await pagestone(["template", ...args, "-o", "-"], { cwd });
    assert.equal(piped.stdout.subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(readdirSync(cwd).sort(), [
      "acme",
      "acme-preview.pdf",
      "own.json",
      "own.pdf",
      "services.csv",
    ]);
  });
});

test("in the template's own folder, the preview goes beside it, and no output may lie in it", async () => {
  await inFolder(async (cwd) => {
    await pagestone(["template", "example", "customer"], { cwd });
    const inside = join(cwd, "company");
    const run = (...args: string[]) =>
      pagestone(["template", "preview", ...args, "--json"], { cwd: inside });
    const own = await run(".");
    assert.equal(own.code, EXIT_CODES.ok, own.stderr);
    const { output, next } = JSON.parse(own.stdout.toString()) as { output: string; next: string };
    assert.equal(output, join("..", "company-preview.pdf"));
    assert.equal(next, "pagestone template check .");
    // the folder of the one it extends is no place for a PDF either
    assert.equal((await run("../customer")).code, EXIT_CODES.ok);
    for (const file of ["x.pdf", "../customer/x.pdf"]) {
      const refused = await run("../customer", "-o", file);
      assert.equal(refused.code, EXIT_CODES.usage);
      assert.match(problem(refused.stderr).message ?? "", /holds only its own files/);
    }
    const files = ["company", "company-preview.pdf", "customer", "customer-preview.pdf"];
    assert.deepEqual(readdirSync(cwd).sort(), files);
    const check = await pagestone(["template", "check", "."], { cwd: inside });
    assert.equal(check.code, EXIT_CODES.ok, check.stderr);
  });
});

test("no output may lie in the folder a linked template leads to", async () => {
  await inFolder(async (cwd) => {
    const env = { PAGESTONE_TEMPLATES_DIR: cwd };
    await pagestone(["template", "example", "customer"], { cwd });
    renameSync(join(cwd, "company"), join(cwd, "company-2"));
    symlinkSync(join(cwd, "company-2"), join(cwd, "company"), "junction");
    for (const file of ["company/x.pdf", "company-2/x.pdf"]) {
      const refused = await pagestone(["template", "preview", "customer", "-o", file], {
        cwd,
        env,
      });
      assert.equal(refused.code, EXIT_CODES.usage, refused.stderr);
      assert.match(refused.stderr, /holds only its own files/);
    }
    assert.equal(existsSync(join(cwd, "company-2", "x.pdf")), false);
  });
});

test("under another name, the preview, its text and the check name only that one", async () => {
  await inFolder(async (cwd) => {
    const env = { PAGESTONE_BRANDING_NAME: "Acme Reports" };
    await pagestone(["template", "new", "acme"], { cwd, env });
    for (const args of [
      ["preview", "acme"],
      ["check", "acme"],
      ["preview", "--help"],
      ["check", "--help"],
    ]) {
      const { stdout } = await pagestone(["template", ...args], { cwd, env });
      // the folder of this test has the name in its path
      const text = stdout.toString().replaceAll(cwd, "");
      assert.ok(!namesPagestone(text), text);
    }
    assert.ok(existsSync(join(cwd, "acme-preview.pdf")));
    const pdf = await PDFDocument.load(readFileSync(join(cwd, "acme-preview.pdf")));
    assert.ok(!/pagestone/i.test(`${pdf.getCreator() ?? ""} ${pdf.getTitle() ?? ""}`));
  });
});
