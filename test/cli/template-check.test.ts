// pagestone template check: every problem of a template with its file and place, what looks poor
// in print, and the next step for one that is right.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { fontFolder } from "../engine/fonts/own.ts";
import { CLOSED, inFolder, pagestone, problem } from "./run.ts";

interface Design {
  tokens: Record<string, unknown>;
}

/** Makes the template acme in `cwd` with `template new`. */
const made = async (cwd: string) => {
  const { code, stderr } = await pagestone(["template", "new", "acme"], { cwd });
  assert.equal(code, EXIT_CODES.ok, stderr);
};

/** Changes the design.json of the template acme in `cwd`. */
function design(cwd: string, change: (design: Design) => void): void {
  const file = join(cwd, "acme", "design.json");
  const read = JSON.parse(readFileSync(file, "utf8")) as Design;
  change(read);
  writeFileSync(file, JSON.stringify(read));
}

const settingsOf = (stderr: string) =>
  (problem(stderr) as { settings?: { source: string; message: string }[] }).settings ?? [];

test("a right template is said to be right, with what to do next, and nothing is written", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    for (const given of ["acme", "./acme", join(cwd, "acme"), "report"]) {
      const { code, stdout } = await pagestone(["template", "check", given], { cwd, env: CLOSED });
      assert.equal(code, EXIT_CODES.ok, given);
      assert.match(stdout.toString(), /is right and can be used\.\n/);
      assert.ok(stdout.toString().includes(`\n  pagestone template preview ${given}\n`), given);
    }
    const json = await pagestone(["template", "check", "acme", "--json"], { cwd });
    assert.deepEqual(JSON.parse(json.stdout.toString()), {
      valid: true,
      template: "acme",
      folder: join(cwd, "acme"),
    });
    assert.deepEqual(readdirSync(cwd), ["acme"]);
  });
});

test("every problem of a template is named with its file, and its line or place", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    design(cwd, ({ tokens }) => {
      tokens.color = { $type: "color", accent: { $value: "red" } };
    });
    writeFileSync(join(cwd, "acme", "layout.css"), 'a {\n  background: url("gone.svg");\n}\n');
    const text = await pagestone(["template", "check", "acme"], { cwd });
    assert.equal(text.code, EXIT_CODES.input);
    assert.match(text.stderr, /^ {2}acme\/design\.json at \/tokens\/color\/accent/m);
    assert.match(text.stderr, /^ {2}acme\/layout\.css: Line 2 names the picture "gone\.svg"/m);

    const json = await pagestone(["template", "check", "acme", "--json"], { cwd });
    assert.equal(json.stdout.length, 0);
    assert.equal(problem(json.stderr).code, "template-broken");
    const sources = settingsOf(json.stderr).map(({ source }) => source.split(" at ")[0]);
    assert.deepEqual([...new Set(sources)].sort(), ["acme/design.json", "acme/layout.css"]);

    // a preview names the same, not only the first
    const preview = await pagestone(["template", "preview", "acme", "--json"], { cwd });
    assert.deepEqual(settingsOf(preview.stderr), settingsOf(json.stderr));
    assert.deepEqual(readdirSync(cwd), ["acme"]);
  });
});

test("a list that was cut says that there are at least so many problems", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    const check = async (urls: number) => {
      const rules = Array.from(
        { length: urls },
        (_, n) => `a { background: url("${String(n)}.svg"); }`,
      );
      writeFileSync(join(cwd, "acme", "layout.css"), rules.join("\n"));
      const { code, stderr } = await pagestone(["template", "check", "acme", "--json"], { cwd });
      assert.equal(code, EXIT_CODES.input);
      assert.equal(settingsOf(stderr).length, 20);
      return problem(stderr).message ?? "";
    };
    assert.match(await check(20), / has 20 problems and cannot be used\.$/);
    assert.match(await check(21), / has at least 20 problems and cannot be used\.$/);
  });
});

test("a wrong manifest or an unknown base hides neither its other faults nor those of the design", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    const red = (value: string) => {
      design(cwd, ({ tokens }) => {
        tokens.color = { $type: "color", accent: { $value: value } };
      });
    };
    const check = async (manifest: string) => {
      writeFileSync(join(cwd, "acme", "template.json"), manifest);
      const { code, stderr } = await pagestone(["template", "check", "acme", "--json"], { cwd });
      assert.equal(code, EXIT_CODES.input);
      return settingsOf(stderr).map(({ source, message }) => `${source}: ${message}`);
    };
    red("red");
    const named = [/Its header has a logo/, /Its footer is no/, /It extends nobase/, /\/accent: /];
    const wrong = await check('{ "extends": "nobase", "header": { "logo": "yes" }, "footer": 1 }');
    assert.equal(wrong.length, named.length, wrong.join("\n"));
    for (const [index, pattern] of named.entries()) assert.match(wrong[index] ?? "", pattern);
    // a field misspelt may be the base, and no manifest at all tells none
    assert.equal((await check('{ "extend": "sla", "footer": 1 }')).length, 3);
    assert.equal((await check("{")).length, 2);
    // a reference may mean a token of the base, so the design is not judged without it
    red("{color.brand}");
    assert.equal((await check('{ "extends": "nobase" }')).length, 1);
  });
});

/** Makes the template over in `cwd`, which extends acme and holds only the `tokens` given. */
function over(cwd: string, tokens?: object): void {
  mkdirSync(join(cwd, "over"), { recursive: true });
  writeFileSync(join(cwd, "over", "template.json"), '{ "extends": "acme" }');
  if (tokens === undefined) return;
  writeFileSync(join(cwd, "over", "design.json"), JSON.stringify({ schemaVersion: 1, tokens }));
}

const small = (value: number) => ({
  size: { small: { $type: "dimension", $value: { value, unit: "pt" } } },
});

test("text too small to read is a warning at its place, also from a template below", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    design(cwd, ({ tokens }) => {
      tokens.font = small(5);
    });
    over(cwd);
    for (const name of ["acme", "over"]) {
      const args = ["template", "check", name];
      const { code, stdout } = await pagestone(args, { cwd });
      assert.equal(code, EXIT_CODES.ok);
      assert.match(stdout.toString(), /can be used, with a warning:/);
      assert.match(stdout.toString(), /acme\/design\.json at \/tokens\/font\/size\/small: .* 7 pt/);
      const json = await pagestone([...args, "--json"], { cwd });
      const { valid, warnings } = JSON.parse(json.stdout.toString()) as {
        valid: boolean;
        warnings: { code: string }[];
      };
      assert.equal(valid, true);
      assert.deepEqual(
        warnings.map(({ code: each }) => each),
        ["text-too-small"],
      );
    }
    // the template over it sets another size: the one below prints nowhere
    over(cwd, { font: small(8) });
    const replaced = await pagestone(["template", "check", "over"], { cwd });
    assert.match(replaced.stdout.toString(), /is right/, replaced.stderr);
  });
});

test("a token's name nobody knows is a warning at its place, or with its line in layout.css", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    design(cwd, ({ tokens }) => {
      const color = { colorSpace: "srgb", components: [1, 0, 0] };
      tokens.color = { $type: "color", acccent: { $value: color } };
    });
    writeFileSync(join(cwd, "acme", "layout.css"), "a {\n  color: var(--ps-color-acccent2);\n}\n");
    const { code, stdout } = await pagestone(["template", "check", "acme"], { cwd });
    assert.equal(code, EXIT_CODES.ok);
    assert.match(stdout.toString(), /can be used, with 2 warnings:/);
    assert.match(
      stdout.toString(),
      /^ {2}acme\/design\.json at \/tokens\/color\/acccent: .*color\.accent\?/m,
    );
    assert.match(stdout.toString(), /^ {2}acme\/layout\.css: Line 2 reads --ps-color-acccent2/m);
  });
});

test("a list of names that was cut says that there are at least so many warnings", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    for (const [names, count] of [
      [20, "with 20 warnings:"],
      [30, "with at least 20 warnings:"],
    ] as const) {
      const rules = Array.from(
        { length: names },
        (_, n) => `a { top: var(--ps-none-${String(n)}) }`,
      );
      writeFileSync(join(cwd, "acme", "layout.css"), rules.join("\n"));
      const { stdout } = await pagestone(["template", "check", "acme"], { cwd });
      assert.ok(stdout.toString().includes(`can be used, ${count}`), stdout.toString());
    }
  });
});

test("faults of several kinds in one design are named in one run", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    design(cwd, ({ tokens }) => {
      tokens.color = { $type: "color", accent: { $value: "red" } };
      tokens.font = {
        size: { body: { $type: "dimension", $value: { value: 900, unit: "pt" } } },
        family: { body: { $type: "fontFamily", $value: ["Calibri"] } },
      };
    });
    const { stderr } = await pagestone(["template", "check", "acme", "--json"], { cwd });
    const places = new Set(
      settingsOf(stderr).map(({ source }) => source.split("/").slice(3, 5).join("/")),
    );
    assert.deepEqual([...places].sort(), ["color/accent", "font/family", "font/size"]);
  });
});

test("a font no PDF embeds is a problem with those there are, but not one of the operator's", async (t) => {
  await inFolder(async (cwd) => {
    await made(cwd);
    const check = (env = {}) => pagestone(["template", "check", "acme", "--json"], { cwd, env });
    const name = (family: string) => {
      design(cwd, ({ tokens }) => {
        tokens.font = { family: { body: { $type: "fontFamily", $value: [family, "Inter"] } } };
      });
    };
    name("Calibri");
    const [wrong] = settingsOf((await check()).stderr);
    assert.equal(wrong?.source, "acme/design.json at /tokens/font/family/body");
    assert.match(wrong.message, /Calibri, which no PDF embeds.* Inter or JetBrains Mono/);

    name("Boxes TTF");
    const fonts = fontFolder("boxes-regular.ttf");
    t.after(fonts.remove);
    const env = { PAGESTONE_FONTS_DIR: fonts.dir };
    assert.equal((await check(env)).code, EXIT_CODES.ok);
    // also where the base is not known, and a design without references is checked on its own
    design(cwd, ({ tokens }) => {
      delete tokens.color;
    });
    writeFileSync(join(cwd, "acme", "template.json"), '{ "extends": "nobase" }');
    assert.equal(settingsOf((await check(env)).stderr).length, 1);
    assert.equal(settingsOf((await check()).stderr).length, 2);
  });
});

test("a broken logo is named with what does not print, also for a template that shows it from below", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    over(cwd);
    writeFileSync(join(cwd, "acme", "logo.svg"), "no picture");
    for (const name of ["acme", "over"]) {
      for (const command of ["check", "preview"]) {
        const { code, stderr } = await pagestone(["template", command, name], { cwd });
        assert.equal(code, EXIT_CODES.input);
        assert.match(
          stderr,
          new RegExp(`The logo of the template ${name} in .* is broken\\. Only a cover, `),
        );
        assert.match(stderr, /^ {2}acme\/logo\.svg: /m);
        assert.doesNotMatch(stderr, /cannot be used\. \(/);
      }
    }
    // a logo of its own takes the place of the broken one
    const logo =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>';
    writeFileSync(join(cwd, "over", "logo.svg"), logo);
    const own = await pagestone(["template", "check", "over"], { cwd });
    assert.match(own.stdout.toString(), /is right/, own.stderr);
  });
});

test("a template that is not there says which there are, and a missing folder that it is missing", async () => {
  await inFolder(async (cwd) => {
    for (const command of ["check", "preview"]) {
      const run = (...args: string[]) =>
        pagestone(["template", command, ...args, "--json"], { cwd });
      const unknown = problem((await run("acme")).stderr);
      assert.equal(unknown.code, "template-unknown");
      assert.match(unknown.hint ?? "", /report-landscape.*template new/);
      const missing = await run("./acme");
      assert.equal(missing.code, EXIT_CODES.file);
      assert.equal(problem(missing.stderr).code, "file-not-found");
      assert.equal((await run()).code, EXIT_CODES.usage);
      assert.equal((await run("a", "b", "c")).code, EXIT_CODES.usage);
    }
    mkdirSync(join(cwd, "empty"));
    const check = (given: string) =>
      pagestone(["template", "check", given, "--json"], { cwd }).then((run) => problem(run.stderr));
    assert.equal((await check("empty")).code, "template-unknown");
    assert.equal((await check("./empty")).code, "template-broken");
    writeFileSync(join(cwd, "empty", "design.json"), "{}");
    const file = await check("./empty/design.json");
    assert.match(file.message ?? "", /is a file/);
    assert.match(file.hint ?? "", /: \.\/empty$/);
  });
});

test("the folders to copy are those a server lacks, with the one the template extends", async () => {
  await inFolder(async (cwd) => {
    await made(cwd);
    over(cwd);
    const copied = async (env = {}) =>
      /copy the .* into/.exec(
        (await pagestone(["template", "check", "over"], { cwd, env })).stdout.toString(),
      )?.[0];
    assert.equal(await copied(), "copy the folders over and acme into");
    const server = join(cwd, "server");
    mkdirSync(server);
    renameSync(join(cwd, "acme"), join(server, "acme"));
    assert.equal(await copied({ PAGESTONE_TEMPLATES_DIR: server }), "copy the folder over into");
    // one named by its path in templates.dir is there already
    renameSync(join(cwd, "over"), join(server, "over"));
    const there = await pagestone(["template", "check", "server/over"], {
      cwd,
      env: { PAGESTONE_TEMPLATES_DIR: "server" },
    });
    assert.equal(there.code, EXIT_CODES.ok, there.stderr);
    assert.doesNotMatch(there.stdout.toString(), /For a server/);
  });
});
