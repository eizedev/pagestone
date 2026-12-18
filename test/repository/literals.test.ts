// No colour or length literals outside the design tokens. Colours (hex, colour functions and, in
// CSS, colour names) and absolute lengths (px, pt, pc, mm, cm, in) live only in the token source,
// src/engine/tokens/default.ts, in the files generated from it, and in the files EXCEPTIONS lists.
// Everywhere else, CSS reads a custom property and TypeScript reads the generated constants.
// Relative units (em, rem, %) stay allowed: they scale with the tokens.
//
// The check reads every TypeScript, JavaScript and CSS file git tracks or would track, so it runs
// in a git checkout. In code it reads string and template literals, and a number written straight
// into a style property of an object literal, such as `fontSize: 12` or `"line-height": 1.5`: such
// a number is a length, a weight or a height that belongs in a token. STYLE_PROPERTY below lists
// those properties; others, such as `width` or `top`, pass. Comments do not count. In CSS it reads
// everything outside comments and url(), and colour names in declaration values. Template files
// join the check when the templates of #19 bring their own file type.
//
// Known limits:
// - a colour name in a code string (`"red"`) passes, because such words are also ordinary text
// - a literal built at run time (`"#" + hex`, `${size}px`) passes
// - a style number written another way passes: an assignment (`el.style.fontSize = 12`), a
//   computed key, `12 as number`, `(12)`, `+12`, arithmetic, a JSX attribute (`fontSize={12}`)
// - a CSS value that is a font or keyword named like a colour (`Gold`) fails, and so does an id
//   selector that reads as hex (`#bad`); in code, a string that cites an issue with three or four
//   digits (`"#123"`) or says `color(` fails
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
  /** How many literals the file holds; one more or one fewer fails. */
  count: number;
  reason: string;
}

/**
 * Files that may hold literals, with how many and why. The list only shrinks. MOST_EXCEPTIONS is
 * the sum of the counts: a new literal fails the tests below until a maintainer raises the count
 * and the limit, and a removed one fails until both are lowered. Prefer a token.
 */
const EXCEPTIONS: readonly Exception[] = [
  {
    file: "test/engine/tokens.test.ts",
    count: 9,
    reason: "colours and lengths as input and expected output of the token walk and its CSS",
  },
  {
    file: "scripts/doc-images/palette.ts",
    count: 14,
    reason: "the doc images' light and dark brand palette; the default design has no dark variant",
  },
  {
    file: "scripts/doc-images/flow-parts.ts",
    count: 7,
    reason: "the flow diagrams' geometry in SVG user units, not measures of a printed page",
  },
  {
    file: "scripts/doc-images/flow.ts",
    count: 1,
    reason: "the wide flow diagram's geometry in SVG user units, not measures of a printed page",
  },
  {
    file: "test/engine/svg/exports.test.ts",
    count: 25,
    reason:
      "drawings as drawing programs export them, with their colours and units, as the check's input",
  },
];
const MOST_EXCEPTIONS = 56;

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
  // comments, and url() addresses, which are names of files or fragments, not values
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\([^)]*\)/g, "url()");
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

suite("the repository", () => {
  test("has no colour or length literal outside the design tokens and the exceptions", () => {
    const listed = new Set(EXCEPTIONS.map((e) => e.file));
    const found = findings().filter((finding) => !listed.has(finding.file));
    assert.deepEqual(found, [], "use a design token, see docs/concepts/design-tokens.md");
  });

  test("each exception has a reason and the number of literals its file holds", () => {
    const found = findings();
    for (const { file, count, reason } of EXCEPTIONS) {
      assert.ok(reason.trim() !== "", `${file}: give a reason`);
      const literals = found.filter((finding) => finding.file === file).map((f) => f.literal);
      assert.equal(literals.length, count, `${file} holds ${literals.join(", ")}`);
    }
  });

  test("the exceptions do not grow, and the limit follows when they shrink", () => {
    assert.equal(
      EXCEPTIONS.reduce((sum, e) => sum + e.count, 0),
      MOST_EXCEPTIONS,
    );
  });

  test("every structural exemption names a file that exists", () => {
    for (const file of STRUCTURAL) {
      assert.ok(readFileSync(join(root, file), "utf8").length > 0, file);
    }
  });
});
