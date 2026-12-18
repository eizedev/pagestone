// The import boundaries of eslint.config.js: the engine imports none of cli, server and mcp, mcp
// imports neither cli nor server, and cli and server do not import from each other, but may
// import mcp, the library they serve over stdio and HTTP. Each case lints a line of code as if it were a file
// at that path; the files need not exist.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ESLint } from "eslint";
import tseslint from "typescript-eslint";

const eslint = new ESLint({
  cwd: new URL("../../", import.meta.url).pathname,
  // the boundary rules need no type information, and the files of these cases do not exist; the
  // locale rule's typed check needs it, so it is switched off by name (locale-lint.test.ts tests it)
  overrideConfig: [
    tseslint.configs.disableTypeChecked,
    { rules: { "pagestone/date-time-zone": "off" } },
  ],
});

const BOUNDARY_RULES = new Set(["no-restricted-imports", "no-restricted-syntax"]);

/** Whether the boundary rules report `code` in a file at `filePath`. */
async function crossesBoundary(filePath: string, code: string): Promise<boolean> {
  const [result] = await eslint.lintText(code, { filePath });
  assert.ok(result);
  assert.deepEqual(
    result.messages.filter((m) => m.fatal),
    [],
    `${filePath} does not parse`,
  );
  return result.messages.some((m) => m.ruleId !== null && BOUNDARY_RULES.has(m.ruleId));
}

const imports = (target: string) => `import { x } from "${target}";\nexport { x };\n`;

test("engine imports nothing from cli, server or mcp", async () => {
  for (const area of ["cli", "server", "mcp"]) {
    assert.ok(await crossesBoundary("src/engine/a.ts", imports(`../${area}/index.ts`)), area);
  }
  assert.ok(await crossesBoundary("src/engine/deep/a.ts", imports("../../mcp/index.ts")));
});

test("cli and server do not import from each other, and mcp from neither", async () => {
  const pairs: [string, string][] = [
    ["cli", "server"],
    ["server", "cli"],
    ["mcp", "cli"],
    ["mcp", "server"],
  ];
  for (const [from, to] of pairs) {
    assert.ok(
      await crossesBoundary(`src/${from}/a.ts`, imports(`../${to}/index.ts`)),
      `${from} to ${to}`,
    );
  }
});

test("cli, server and mcp may import the engine, cli and server mcp, and every area its own files", async () => {
  for (const area of ["cli", "server", "mcp"]) {
    assert.equal(await crossesBoundary(`src/${area}/a.ts`, imports("../engine/index.ts")), false);
  }
  for (const area of ["cli", "server"]) {
    assert.equal(await crossesBoundary(`src/${area}/a.ts`, imports("../mcp/index.ts")), false);
  }
  for (const area of ["engine", "cli", "server", "mcp"]) {
    assert.equal(await crossesBoundary(`src/${area}/a.ts`, imports("./b.ts")), false);
  }
});

test("type imports, re-exports and import() count as imports", async () => {
  const file = "src/engine/a.ts";
  assert.ok(
    await crossesBoundary(file, 'import type { X } from "../cli/index.ts";\nexport type { X };\n'),
  );
  assert.ok(await crossesBoundary(file, 'export * from "../server/index.ts";\n'));
  assert.ok(await crossesBoundary(file, 'export const m = await import("../mcp/index.ts");\n'));
});

test("the package's own name and a folder named after another area count as that area", async () => {
  assert.ok(await crossesBoundary("src/engine/a.ts", imports("pagestone/cli")));
  assert.ok(await crossesBoundary("src/cli/sub/a.ts", imports("../server/a.ts")));
});

test("tests keep the boundaries of the area they test", async () => {
  assert.ok(await crossesBoundary("test/engine/a.test.ts", imports("../../src/cli/index.ts")));
  assert.equal(
    await crossesBoundary("test/cli/a.test.ts", imports("../../src/engine/index.ts")),
    false,
  );
});
