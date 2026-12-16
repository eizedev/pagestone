// No colour or length literals outside the design tokens. Colours (hex, colour functions and, in
// CSS, colour names) and absolute lengths (px, pt, pc, mm, cm, in) live only in the token source,
// src/engine/tokens/default.ts, and in the files generated from it. Everywhere else, CSS reads a
// custom property and TypeScript reads the generated constants. Relative units (em, rem, %) and
// unitless numbers stay allowed: they scale with the tokens.
//
// The check reads every .ts and .css file git tracks or would track. In TypeScript it reads string
// and template literals, and numbers given to a style property such as `fontSize: 12`; comments
// do not count. In CSS it reads everything outside comments. Templates join it when they come
// (#19).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { suite, test } from "node:test";
import ts from "typescript";

const root = new URL("../../", import.meta.url);

/** Files that hold literals by design, each with its reason. */
const STRUCTURAL: Record<string, string> = {
  "src/engine/tokens/default.ts": "the one source of the design tokens",
  "src/engine/tokens/generated/default.css": "generated from the token source",
  "src/engine/tokens/generated/default.ts": "generated from the token source",
  "test/repository/literals.test.ts": "this check's own examples",
  "test/engine/tokens.test.ts": "values that test the token walk and the CSS it writes",
};

interface Exception {
  file: string;
  /** The literal as the check reports it. */
  literal: string;
  reason: string;
}

/**
 * Literals the check lets through, each with its reason. The list only shrinks: a new entry fails
 * the test below until a maintainer raises MOST_EXCEPTIONS, and an entry that no longer matches
 * fails until it is removed and the limit lowered. Prefer a token.
 */
const EXCEPTIONS: readonly Exception[] = [];
const MOST_EXCEPTIONS = 0;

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
// style properties of CSS-in-JS and chart options, whose number is a length or a weight
const STYLE_PROPERTY =
  /^(?:font(?:Size|Weight)|lineHeight|letterSpacing|border(?:Radius|Width)?|radius|(?:margin|padding)(?:Top|Right|Bottom|Left)?|gap|lineWidth|symbolSize|itemGap)$/;

function inText(text: string): string[] {
  return [...text.matchAll(COLOUR), ...text.matchAll(LENGTH)].map((match) => match[0]);
}

/** The colour and length literals in a stylesheet, outside its comments. */
function cssLiterals(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const named = [...code.matchAll(/[\w-]+\s*:\s*([^;{}]+)/g)].flatMap(([, value]) =>
    (value?.match(/[a-z]+/gi) ?? []).filter((word) => NAMED.has(word.toLowerCase())),
  );
  return [...inText(code), ...named];
}

/** The colour and length literals in TypeScript: in strings, and as numbers of style properties. */
function tsLiterals(source: string): string[] {
  const found: string[] = [];
  const file = ts.createSourceFile("file.ts", source, ts.ScriptTarget.Latest, false);
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      found.push(...inText(node.text));
    } else if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      STYLE_PROPERTY.test(node.name.text) &&
      ts.isNumericLiteral(node.initializer) &&
      Number(node.initializer.text) !== 0
    ) {
      found.push(`${node.name.text}: ${node.initializer.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Every file the check reads: tracked, or new and not ignored. */
function checkedFiles(): string[] {
  const out = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "--", "*.ts", "*.css"],
    { cwd: root, encoding: "utf8" },
  );
  return out.split("\n").filter((file) => file !== "" && !(file in STRUCTURAL));
}

function findings(): { file: string; literal: string }[] {
  return checkedFiles().flatMap((file) => {
    let text: string;
    try {
      text = readFileSync(new URL(file, root), "utf8");
    } catch {
      return []; // deleted in the working tree, not yet in the index
    }
    const literals = file.endsWith(".css") ? cssLiterals(text) : tsLiterals(text);
    return literals.map((literal) => ({ file, literal }));
  });
}

suite("the check itself", () => {
  test("finds colours and lengths in CSS, outside comments", () => {
    const css = `/* #fff 4px */
      .a { color: #1a2b3c; margin: 4px -0.5pt; width: 20mm; }
      .b { background: rgb(0 0 0 / 50%); border-color: White; fill: oklch(0.5 0.1 200); }`;
    assert.deepEqual(cssLiterals(css), [
      "#1a2b3c",
      "rgb(",
      "oklch(",
      "4px",
      "-0.5pt",
      "20mm",
      "White",
    ]);
  });

  test("lets tokens, relative units and words through in CSS", () => {
    const css = `.red:hover, #main { color: var(--ps-color-text-default); margin: 1.5em 2rem 0;
      width: 50%; background: transparent; border-color: currentColor; font-weight: 700; }`;
    assert.deepEqual(cssLiterals(css), []);
  });

  test("finds colours and lengths in TypeScript strings and style numbers", () => {
    const source = `// #fff 4px in a comment
      const a = { color: "#abc", fontSize: 12, borderRadius: 4, gap: 0 };
      const b = \`width: \${w}px; height: 3mm\`;
      const c = "hsl(10 50% 50%)";`;
    assert.deepEqual(tsLiterals(source), [
      "#abc",
      "fontSize: 12",
      "borderRadius: 4",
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

suite("the repository", () => {
  test("has no colour or length literal outside the design tokens", () => {
    const allowed = new Set(EXCEPTIONS.map((e) => `${e.file}\n${e.literal}`));
    const found = findings().filter(({ file, literal }) => !allowed.has(`${file}\n${literal}`));
    assert.deepEqual(found, [], "use a design token, see docs/concepts/design-tokens.md");
  });

  test("each exception has a reason and still matches a literal", () => {
    const found = new Set(findings().map(({ file, literal }) => `${file}\n${literal}`));
    for (const exception of EXCEPTIONS) {
      assert.ok(exception.reason.trim() !== "", `${exception.file}: give a reason`);
      assert.ok(found.has(`${exception.file}\n${exception.literal}`), `${exception.file}: stale`);
    }
  });

  test("the exception list does not grow, and the limit follows when it shrinks", () => {
    assert.equal(EXCEPTIONS.length, MOST_EXCEPTIONS);
  });

  test("every structural exemption names a file that exists", () => {
    for (const file of Object.keys(STRUCTURAL)) {
      assert.ok(readFileSync(new URL(file, root), "utf8").length > 0, file);
    }
  });
});
