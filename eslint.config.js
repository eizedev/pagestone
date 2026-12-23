// ESLint with typescript-eslint's strict, type-checked rules: they find real errors (floating
// promises, unsafe `any`, unnecessary conditions). Formatting is Prettier's job (npm run lint runs
// both), so no rule here is about layout.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// The import boundaries between the four parts of the source. The engine imports none of the
// others. mcp is a library over the engine that cli (stdio) and server (HTTP) mount, so they may
// import it, and it imports neither; cli and server do not import from each other. A later split
// into packages then keeps `pagestone` as the package people install. Code that cli and server
// both need goes into the engine.
const AREAS = ["engine", "cli", "server", "mcp"];

/** What each area may not import: every other area but the engine, and mcp for cli and server. */
const FORBIDDEN = {
  engine: ["cli", "server", "mcp"],
  cli: ["server"],
  server: ["cli"],
  mcp: ["cli", "server"],
};

// The locale rule (docs/concepts/locale.md): no output may depend on the machine's locale or time
// zone, so every call that would fall back to them names its locale, and every date formatter its
// time zone. The formatters in src/engine/locale/ do; other code uses them. The selectors read the
// call's text, so they guard against mistakes, not against intent: they do not see a formatter
// taken out of Intl (`const { DateTimeFormat } = Intl`), Intl reached through another object or
// name (`globalThis.Intl`), a computed name (`d["toLocaleString"]()`), spread arguments, or
// `timeZone: undefined`; any `timeZone` key anywhere inside the call counts. Options in a variable
// are refused: write `timeZone` in the call. The names toLocaleDateString and toLocaleTimeString
// belong to a date alone; toLocaleString does not, so DATE_TIME_ZONE below reads its receiver's type.
const CALL = ":matches(NewExpression, CallExpression)";
/** @param {number} index the place of the locale argument */
const NO_LOCALE = (index) => {
  const locale = `arguments.${String(index)}`;
  // esquery reads a missing name as the text "undefined", so the type is checked as well
  return `:matches(:not([${locale}]), [${locale}.type='Identifier'][${locale}.name='undefined'])`;
};
const NO_TIME_ZONE = ":not(:has(Property[key.name='timeZone']))";
const LOCALE_HINT = "otherwise the machine's decides (docs/concepts/locale.md)";
const LOCALE_SELECTORS = [
  {
    selector: `${CALL}[callee.object.name='Intl']${NO_LOCALE(0)}`,
    message: `Name the locale of an Intl call: ${LOCALE_HINT}.`,
  },
  {
    selector: `${CALL}[callee.object.name='Intl'][callee.property.name='DateTimeFormat']${NO_TIME_ZONE}`,
    message: `Write \`timeZone\` in the options of Intl.DateTimeFormat: ${LOCALE_HINT}.`,
  },
  {
    selector: `CallExpression[callee.property.name=/^toLocale/]${NO_LOCALE(0)}`,
    message: `Name the locale of a toLocale* call: ${LOCALE_HINT}.`,
  },
  {
    selector: `CallExpression[callee.property.name=/^toLocale(Date|Time)String$/]${NO_TIME_ZONE}`,
    message: `Write \`timeZone\` in the options of a date's toLocale* call: ${LOCALE_HINT}.`,
  },
  {
    selector: `CallExpression[callee.property.name='localeCompare']${NO_LOCALE(1)}`,
    message: `Name the locale of localeCompare: ${LOCALE_HINT}.`,
  },
];

/**
 * The locale rule's check that needs types: a Date's toLocaleString writes `timeZone`, as the
 * selectors ask of the other date formatters, while a number's needs none. It reads the type of
 * the receiver from TypeScript: a Date, a union or intersection that holds one, a type parameter
 * bound to one and a class that extends Date count. A union such as `Date | number` is refused as
 * a whole: write `timeZone`, which a number ignores. A value typed `any` is not seen; the type-checked rules refuse
 * calls on it.
 * @type {import("eslint").Rule.RuleModule}
 */
const DATE_TIME_ZONE = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      timeZone: `Write \`timeZone\` in the options of a Date's toLocaleString: ${LOCALE_HINT}.`,
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (!services?.program || !services.getTypeAtLocation) {
      throw new Error(
        "pagestone/date-time-zone needs type information (parserOptions.projectService)",
      );
    }
    const checker = services.program.getTypeChecker();
    /** @param {import("typescript").Type} type */
    const isDate = (type) => {
      // a generic class such as `Day<T>` is reached through its type reference's target
      const declared = /** @type {import("typescript").TypeReference} */ (type).target ?? type;
      return (
        declared.getSymbol()?.getName() === "Date" ||
        (declared.isClassOrInterface() && checker.getBaseTypes(declared).some(isDate))
      );
    };
    return {
      /** @param {import("estree").CallExpression & { callee: import("estree").MemberExpression }} node */
      [`CallExpression[callee.property.name='toLocaleString']${NO_TIME_ZONE}`](node) {
        const type = services.getTypeAtLocation(node.callee.object);
        const parts = type.isUnionOrIntersection() ? type.types : [type];
        if (parts.some((part) => isDate(checker.getApparentType(part)))) {
          context.report({ node, messageId: "timeZone" });
        }
      },
    };
  },
};

/**
 * The rules that keep one area's files (in src/ and test/) from importing the areas it must not
 * reach. The pattern matches the text of the import, not the file it resolves to: a relative path
 * that leaves the area and enters another one, from src/ (`../cli/x.ts`) or from test/
 * (`../../src/cli/x.ts`), and the package's own name (`pagestone/cli`). So a folder inside an area
 * is never named after another area: `../server/` from `src/cli/sub/` counts as the server. The
 * rules guard against mistakes, not against intent: they do not see a computed import(),
 * `import.meta.resolve()`, a detour such as `../engine/../cli/`, or a file beside the area folders.
 * @param {string} area
 * @returns {import("eslint").Linter.Config[]}
 */
function boundary(area) {
  const forbidden = FORBIDDEN[area];
  // "/" is written as \x2F: the pattern also goes into an esquery selector, where "/" ends it
  const target = `(${forbidden.join("|")})(\\x2F|$)`;
  const regex = `^((\\.\\x2F)?(\\.\\.\\x2F)+(src\\x2F)?|pagestone\\x2F)${target}`;
  const message =
    area === "engine"
      ? "engine imports nothing from cli, server or mcp"
      : `${area} does not import from ${forbidden.join(" or ")}: code they share goes into engine`;
  // static imports, `import type` and `export ... from`
  const imports = ["error", { patterns: [{ regex, message }] }];
  // import(), which no-restricted-imports does not see
  const dynamic = { selector: `ImportExpression[source.value=/${regex}/]`, message };
  // one config object per folder: a later object replaces a rule's options instead of adding to
  // them, so the source's object holds the locale rule beside the boundary
  return [
    {
      files: [`test/${area}/**`],
      rules: { "no-restricted-imports": imports, "no-restricted-syntax": ["error", dynamic] },
    },
    {
      files: [`src/${area}/**`],
      rules: {
        "no-restricted-imports": imports,
        "no-restricted-syntax": ["error", dynamic, ...LOCALE_SELECTORS],
      },
    },
  ];
}

export default defineConfig(
  {
    ignores: [
      "node_modules/",
      "dist/",
      "docs/assets/",
      "coverage/",
      "site/",
      ".stryker-tmp/",
      "reports/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    // the project's own rules; each is switched on for the files it holds for
    plugins: { pagestone: { rules: { "date-time-zone": DATE_TIME_ZONE } } },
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
    // JavaScript, outside the TypeScript project: this file and the container's health check
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  // the locale rule for a file of src/ outside the areas; the areas' objects repeat its selectors,
  // and its typed check has a name of its own, so this object holds it for all of src/
  {
    files: ["src/**"],
    rules: {
      "no-restricted-syntax": ["error", ...LOCALE_SELECTORS],
      "pagestone/date-time-zone": "error",
    },
  },
  ...AREAS.flatMap(boundary),
);
