// ESLint with typescript-eslint's strict, type-checked rules: they find real errors (floating
// promises, unsafe `any`, unnecessary conditions). Formatting is Prettier's job (npm run lint runs
// both), so no rule here is about layout.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// The import boundaries between the four parts of the source. The engine imports none of the
// others, and cli, server and mcp do not import from each other: a later split into packages then
// keeps `pagestone` as the package people install. Code that two of them need goes into the engine.
const AREAS = ["engine", "cli", "server", "mcp"];

/**
 * The rules that keep one area's files (in src/ and test/) from importing the areas it must not
 * reach. The pattern matches the text of the import, not the file it resolves to: a relative path
 * that leaves the area and enters another one, from src/ (`../cli/x.ts`) or from test/
 * (`../../src/cli/x.ts`), and the package's own name (`pagestone/cli`). So a folder inside an area
 * is never named after another area: `../server/` from `src/cli/sub/` counts as the server. The
 * rules guard against mistakes, not against intent: they do not see a computed import(),
 * `import.meta.resolve()`, a detour such as `../engine/../cli/`, or a file beside the area folders.
 * @param {string} area
 */
function boundary(area) {
  const forbidden = area === "engine" ? AREAS.slice(1) : AREAS.slice(1).filter((a) => a !== area);
  // "/" is written as \x2F: the pattern also goes into an esquery selector, where "/" ends it
  const target = `(${forbidden.join("|")})(\\x2F|$)`;
  const regex = `^((\\.\\x2F)?(\\.\\.\\x2F)+(src\\x2F)?|pagestone\\x2F)${target}`;
  const message =
    area === "engine"
      ? "engine imports nothing from cli, server or mcp"
      : `${area} does not import from ${forbidden.join(" or ")}: shared code goes into engine`;
  return {
    files: [`src/${area}/**`, `test/${area}/**`],
    rules: {
      // static imports, `import type` and `export ... from`
      "no-restricted-imports": ["error", { patterns: [{ regex, message }] }],
      // import(), which no-restricted-imports does not see
      "no-restricted-syntax": [
        "error",
        { selector: `ImportExpression[source.value=/${regex}/]`, message },
      ],
    },
  };
}

export default defineConfig(
  { ignores: ["node_modules/", "dist/", "coverage/", "site/"] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // node:test's test() and suite() return promises that the test runner handles
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            { from: "package", name: ["test", "suite"], package: "node:test" },
          ],
        },
      ],
    },
  },
  {
    // this file is JavaScript, outside the TypeScript project
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  ...AREAS.map(boundary),
);
