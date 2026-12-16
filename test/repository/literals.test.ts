// No colour or length literals outside the design tokens. Colours (hex, colour functions and, in
// CSS, colour names) and absolute lengths (px, pt, pc, mm, cm, in) live only in the token source,
// src/engine/tokens/default.ts, and in the files generated from it. Everywhere else, CSS reads a
// custom property and TypeScript reads the generated constants. Relative units (em, rem, %) stay
// allowed: they scale with the tokens.
//
// The check reads every TypeScript, JavaScript and CSS file git tracks or would track. In code it
// reads string and template literals, and a number given to a style property such as
// `fontSize: 12` or `"line-height": 1.5` (such a number is a length, a weight or a height that
// belongs in a token); comments do not
// count. The style properties are those of STYLE_PROPERTY below; others, such as `width` or `top`,
// pass. In CSS it reads everything outside comments, and colour names in declaration values. The
// template files of #19 join it with their file type.
//
// Known limits: a colour name in a code string (`"red"`) passes, because such words are also
// ordinary text; a literal built at run time (`"#" + hex`, `${size}px`) passes; a CSS value that is
// a font or keyword named like a colour (`Gold`) fails, and so does an id selector that reads as
// hex (`#bad`).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { suite, test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { GENERATED, SOURCE } from "../../scripts/tokens.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

/**
 * The files that hold literals by design: the token source, the files generated from it, and this
 * check's own examples. They come from the generator and this file's own address, so no file can
 * join them without changing what the generator writes.
 */
const STRUCTURAL = new Set([
  SOURCE,
  ...Object.values(GENERATED),
  relative(root, fileURLToPath(import.meta.url)).replaceAll("\\", "/"),
]);

interface Exception {
  file: string;
  /**
   * The literals as the check reports them, or `*` for every literal of a file made of colours or
   * lengths throughout. Name them one by one where you can: a new one then fails.
   */
  literals: readonly string[] | "*";
  reason: string;
}

/**
 * Literals the check lets through, with their reasons. The list only shrinks. MOST_EXCEPTIONS
 * counts each named literal and each `*` once: a new one fails the test below until a maintainer
 * raises the limit, and one that no longer matches fails until it is removed and the limit
 * lowered. Prefer a token.
 */
const EXCEPTIONS: readonly Exception[] = [
  {
    file: "test/engine/tokens.test.ts",
    literals: "*",
    reason: "colours and lengths as input and expected output of the token walk and its CSS",
  },
  {
    file: "scripts/doc-images/palette.ts",
    literals: "*",
    reason: "the doc images' light and dark brand palette; the default design has no dark variant",
  },
  {
    file: "scripts/doc-images/flow.ts",
    literals: ["gap: 16", "radius: 2", "radius: 3", "radius: 8", "radius: 10", "radius: 12"],
    reason: "the flow diagram's geometry in SVG user units, not measures of a printed page",
  },
];
const MOST_EXCEPTIONS = 8;

const COLOUR =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const LENGTH = /(?<![\w.#-])-?(?:\d+\.?\d*|\.\d+)(?:px|pt|pc|mm|cm|in)\b/gi;
// the named colours of CSS Color 4, without transparent and currentcolor, which are no colour
const NAMED = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
  darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
  darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
  darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
  forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
  hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue
  lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime
  limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple
  mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue
  mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen
  seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/),
);
// style properties of CSS-in-JS and chart options, whose number is a length or a weight; a
// kebab-case key (`font-size`) is read in camel case
const STYLE_PROPERTY =
  /^(?:font(?:Size|Weight)|lineHeight|letterSpacing|border(?:Radius|Width)?|radius|(?:margin|padding)(?:Top|Right|Bottom|Left)?|gap|lineWidth|symbolSize|itemGap)$/;
const camelCase = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function inText(text: string): string[] {
  return [...text.matchAll(COLOUR), ...text.matchAll(LENGTH)].map((match) => match[0]);
}

/**
 * The colour names in the declaration values of a stylesheet, outside strings, var() and url().
 * A piece of text that ends with `{` is a selector; one that ends with `;` or `}` is a
 * declaration, at any depth of nesting.
 */
function namedColours(code: string): string[] {
  const plain = code.replace(/"[^"]*"|'[^']*'/g, "").replace(/(?:var|url)\([^)]*\)/g, "");
  return [...plain.matchAll(/([^{};]*)([{};]|$)/g)]
    .filter(([, , end]) => end !== "{")
    .flatMap(
      ([, declaration]) =>
        (declaration ?? "")
          .split(":")
          .slice(1)
          .join(":")
          .match(/[a-z]+/gi) ?? [],
    )
    .filter((word) => NAMED.has(word.toLowerCase()));
}

/** The colour and length literals in a stylesheet, outside its comments. */
function cssLiterals(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...inText(code), ...namedColours(code)];
}

/** A number literal, also a negative one, as written. */
function numberText(node: ts.Expression): string | undefined {
  if (ts.isNumericLiteral(node)) return node.text;
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return `-${node.operand.text}`;
  }
  return undefined;
}

/** The colour and length literals in code: in strings, and as numbers of style properties. */
function tsLiterals(source: string, fileName = "file.ts"): string[] {
  const found: string[] = [];
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false);
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      found.push(...inText(node.text));
    } else if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      STYLE_PROPERTY.test(camelCase(node.name.text))
    ) {
      const number = numberText(node.initializer);
      if (number !== undefined && Number(number) !== 0) found.push(`${node.name.text}: ${number}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

const CODE = ["ts", "mts", "cts", "tsx", "js", "mjs", "cjs", "jsx"];

/** Every file the check reads: tracked, or new and not ignored. */
function checkedFiles(): string[] {
  const out = execFileSync(
    "git",
    // -z: names as they are, without git's quoting of unusual characters
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"].concat(
      [...CODE, "css"].map((extension) => `*.${extension}`),
    ),
    { cwd: root, encoding: "utf8" },
  );
  return [...new Set(out.split("\0"))].filter((file) => file !== "" && !STRUCTURAL.has(file));
}

function read(file: string): string | undefined {
  try {
    return readFileSync(join(root, file), "utf8");
  } catch (error) {
    // deleted in the working tree, not yet in the index
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function findings(): Finding[] {
  return checkedFiles().flatMap((file) => {
    const text = read(file);
    if (text === undefined) return [];
    const literals = file.endsWith(".css") ? cssLiterals(text) : tsLiterals(text, file);
    return literals.map((literal) => ({ file, literal }));
  });
}

suite("the check itself", () => {
  test("finds colours and lengths in CSS, outside comments", () => {
    const css = `/* #fff 4px */
      .a { color: #1a2b3c; margin: 4px -0.5pt; width: 20mm; }
      .b { background: rgb(0 0 0 / 50%); border-color: White; fill: oklch(0.5 0.1 200); }
      .n { color: red; .m { top: 1em; } }`;
    assert.deepEqual(cssLiterals(css), [
      "#1a2b3c",
      "rgb(",
      "oklch(",
      "4px",
      "-0.5pt",
      "20mm",
      "White",
      "red",
    ]);
  });

  test("lets tokens, relative units and words through in CSS", () => {
    const css = `.red:hover, #main, li:not(.pink) a.tan { color: var(--ps-color-text-default);
      margin: 1.5em 2rem 0; width: 50%; background: transparent; border-color: currentColor;
      font-weight: 700; fill: var(--ps-color-chart-gold); }
      .q::before { content: "red"; } .u { background: url(img/red.png); }`;
    assert.deepEqual(cssLiterals(css), []);
  });

  test("finds colours and lengths in TypeScript strings and style numbers", () => {
    const source = `// #fff 4px in a comment
      const a = { color: "#abc", fontSize: 12, borderRadius: 4, gap: 0, marginTop: -4 };
      const k = { "font-size": 9 };
      const b = \`width: \${w}px; height: 3mm\`;
      const c = "hsl(10 50% 50%)";`;
    assert.deepEqual(tsLiterals(source), [
      "#abc",
      "fontSize: 12",
      "borderRadius: 4",
      "marginTop: -4",
      "font-size: 9",
      "3mm",
      "hsl(",
    ]);
  });

  test("lets tokens, words and other numbers through in TypeScript", () => {
    const source = `const a = { color: tokens.color.accent, width: 3, label: "red", issue: "#11" };
      const b = "1.5em"; const c = { fontSize: tokens.font.size.body };`;
    assert.deepEqual(tsLiterals(source), []);
  });
});

interface Finding {
  file: string;
  literal: string;
}

/** Whether an exception covers a finding: the same file, and one of its literals or `*`. */
function covers(exception: Exception, finding: Finding): boolean {
  return (
    exception.file === finding.file &&
    (exception.literals === "*" || exception.literals.includes(finding.literal))
  );
}

suite("the repository", () => {
  test("has no colour or length literal outside the design tokens", () => {
    const found = findings().filter((finding) => !EXCEPTIONS.some((e) => covers(e, finding)));
    assert.deepEqual(found, [], "use a design token, see docs/concepts/design-tokens.md");
  });

  test("each exception has a reason, and each of its literals is still there", () => {
    const found = findings();
    for (const { file, literals, reason } of EXCEPTIONS) {
      assert.ok(reason.trim() !== "", `${file}: give a reason`);
      const inFile = found.filter((finding) => finding.file === file).map((f) => f.literal);
      const stale =
        literals === "*"
          ? inFile.length > 0
            ? []
            : ["*"]
          : literals.filter((l) => !inFile.includes(l));
      assert.deepEqual(stale, [], `${file}: remove what is gone and lower MOST_EXCEPTIONS`);
    }
  });

  test("the exception list does not grow, and the limit follows when it shrinks", () => {
    const count = EXCEPTIONS.reduce(
      (sum, e) => sum + (e.literals === "*" ? 1 : e.literals.length),
      0,
    );
    assert.equal(count, MOST_EXCEPTIONS);
  });

  test("every structural exemption names a file that exists", () => {
    for (const file of STRUCTURAL) {
      assert.ok(readFileSync(join(root, file), "utf8").length > 0, file);
    }
  });
});
