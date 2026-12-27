// Every regular expression of the source against long hostile texts: one that can split a run of
// characters in more than one way takes time with the square of its length, and no time limit can
// stop it on the main thread. The texts are made from each expression itself: what it reads before
// a repeated part, that part's characters thousands of times, and an end it does not accept.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { fileURLToPath } from "node:url";
import { AST, RegExpParser } from "@eslint-community/regexpp";
import ts from "typescript";

const root = new URL("../../", import.meta.url);

/** The characters tried for a class of characters, each a kind of its own. */
const CHARACTERS = Array.from(" \t\n\r\fa\u00e9Zf1-+._/@<>\"'():;,|#%=&{}[]\\*`~!?$^\u0001😀");

/**
 * The lengths of the hostile texts, tried in turn: short steps first, where the time of the worst
 * expressions doubles with a character or two, so that none runs for hours. At the longest, what
 * takes the square of it takes from half a second to many.
 */
const LENGTHS = [20, 24, 28, 34, 40, 46, 52, 60, 400, 3000, 30_000, 200_000];
/** What an expression that reads its text once stays far below, also on a busy computer. */
const SLOW_MS = 60;

/**
 * Expressions that are slow with a text no caller can send, each with the reason and its file. The
 * list only shrinks.
 */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  // reads the SVG Mermaid drew, which closes each link, in the browser's page and its time limit
  [String.raw`/<a [^>]*>(?:<title>[^<]*<\/title>)?(<tspan.*?)<\/a>/gs`]: "mermaid-page.ts",
};

interface Expression {
  readonly source: string;
  readonly flags: string;
  readonly from: string;
}

const files = globSync("src/**/*.ts", { cwd: fileURLToPath(root) }).map((file) =>
  file.replaceAll("\\", "/"),
);

/** The places in functions that make an expression from parts, which the import below does not see. */
const MADE_LATER = new Set([
  // the characters of UNPRINTABLE, which is a literal
  "src/engine/branding.ts",
  // the patterns of the schemas, tried below
  "src/engine/schema/errors.ts",
  // the operator's own template files, read once at the start
  "src/engine/templates/folder.ts",
]);

/** The literals of the source, and the files with a `new RegExp` in a function. */
function inSource(): { literals: Expression[]; later: Set<string> } {
  const literals: Expression[] = [];
  const later = new Set<string>();
  for (const from of files) {
    const text = readFileSync(new URL(from, root), "utf8");
    const visit = (node: ts.Node, inFunction: boolean): void => {
      if (ts.isRegularExpressionLiteral(node)) {
        const end = node.text.lastIndexOf("/");
        literals.push({ source: node.text.slice(1, end), flags: node.text.slice(end + 1), from });
      }
      if (inFunction && ts.isNewExpression(node) && node.expression.getText() === "RegExp") {
        later.add(from);
      }
      const inside = inFunction || ts.isFunctionLike(node);
      ts.forEachChild(node, (child) => {
        visit(child, inside);
      });
    };
    visit(ts.createSourceFile(from, text, ts.ScriptTarget.Latest, true), false);
  }
  return { literals, later };
}

/** A file of this repository in a line of a stack trace, and none of a dependency. */
const OWN = /(?<!node_modules\/.*)(?<=\/)src\/(?:cli|engine|mcp|server)\/[^:?)]+/;

/** The expressions the modules make from parts as they load. */
async function madeAtLoad(): Promise<Expression[]> {
  const made: Expression[] = [];
  const Original = globalThis.RegExp;
  globalThis.RegExp = new Proxy(Original, {
    construct(target, given: [string, string?]) {
      const one = new target(...given);
      const from = OWN.exec(new Error().stack?.split("\n")[2] ?? "")?.[0];
      if (from !== undefined) made.push({ source: one.source, flags: one.flags, from });
      return one;
    },
  });
  try {
    const entries = ["src/engine/index.ts", "src/server/index.ts", "src/engine/svg/style.ts"];
    for (const entry of entries) await import(new URL(entry, root).href);
  } finally {
    globalThis.RegExp = Original;
  }
  return made;
}

/** The patterns of the published schemas, which a request is checked against. */
function inSchemas(): Expression[] {
  const patterns: Expression[] = [];
  for (const file of globSync("docs/schemas/*.json", { cwd: fileURLToPath(root) })) {
    JSON.parse(readFileSync(new URL(file, root), "utf8"), (key, value: unknown) => {
      if (key === "pattern" && typeof value === "string") {
        patterns.push({ source: value, flags: "u", from: file });
      }
      return value;
    });
  }
  return patterns;
}

/** The characters of CHARACTERS that `element` reads. */
const readBy = (element: AST.Element, flags: string): string[] => {
  const one = new RegExp(`^(?:${element.raw})$`, flags.replace(/[gy]/g, ""));
  return CHARACTERS.filter((character) => one.test(character));
};

/** A short text `element` reads, each repeated part of it at least `least` times. */
function shortest(element: AST.Element, flags: string, least: number): string {
  switch (element.type) {
    case "Quantifier":
      return shortest(element.element, flags, least).repeat(Math.max(element.min, least));
    case "Group":
    case "CapturingGroup":
      return allOf(element.alternatives[0]?.elements ?? [], flags, least);
    case "Assertion":
    case "Backreference":
      return "";
    case "Character":
      return String.fromCodePoint(element.value);
    default:
      return readBy(element, flags)[0] ?? "";
  }
}

const allOf = (elements: readonly AST.Element[], flags: string, least: number): string =>
  elements.map((element) => shortest(element, flags, least)).join("");

/** What stands before `element` in the expression, as a short text. */
function before(element: AST.Element, flags: string): string {
  const { parent } = element;
  if (parent.type === "Quantifier") return before(parent, flags);
  if (parent.type !== "Alternative") return "";
  const own = allOf(parent.elements.slice(0, parent.elements.indexOf(element)), flags, 0);
  const above = parent.parent;
  return above.type === "Group" || above.type === "CapturingGroup"
    ? before(above, flags) + own
    : own;
}

/** The hostile texts for an expression: each a start, and a part to repeat. */
function hostile({ source, flags }: Expression): [string, string][] {
  const parsed = new RegExpParser().parsePattern(source, 0, source.length, {
    unicode: flags.includes("u"),
    unicodeSets: flags.includes("v"),
  });
  const starts = new Set([""]);
  const parts = new Set<string>();
  /** What the expression looks ahead or back for. */
  const looked: AST.Alternative[] = [];
  const visit = (node: AST.Alternative | AST.Element): void => {
    if (node.type === "Alternative") {
      node.elements.forEach(visit);
      return;
    }
    if (node.type === "Quantifier") {
      if (node.max > 1000) {
        starts.add(before(node, flags));
        const inner = node.element;
        if (inner.type === "Group" || inner.type === "CapturingGroup") {
          for (const { elements } of inner.alternatives) {
            parts.add(allOf(elements, flags, 0)).add(allOf(elements, flags, 1));
          }
        } else for (const character of readBy(inner, flags)) parts.add(character);
      }
      visit(node.element);
    } else if ("alternatives" in node) {
      if (node.type === "Assertion") looked.push(...node.alternatives);
      node.alternatives.forEach(visit);
    } else if (node.type === "Character") parts.add(String.fromCodePoint(node.value));
  };
  parsed.alternatives.forEach(visit);
  if (starts.size === 1 && parts.size === 0) return [];
  // the whole expression up to each of its last parts: a search starts again at every copy
  for (const { elements } of [...parsed.alternatives, ...looked]) {
    for (let end = 1; end <= elements.length; end += 1) {
      parts.add(allOf(elements.slice(0, end), flags, 0));
    }
  }
  parts.delete("");
  return [...starts].flatMap((start) => [...parts].map((part): [string, string] => [start, part]));
}

/** The time an expression takes for a text, in milliseconds: the least of up to three runs. */
function timeOf({ source, flags }: Expression, text: string): number {
  const expression = new RegExp(source, flags);
  let least = Infinity;
  for (let run = 0; run < 3 && least > SLOW_MS; run += 1) {
    const start = performance.now();
    if (expression.global) text.replace(expression, "");
    else expression.test(text);
    least = Math.min(least, performance.now() - start);
  }
  return least;
}

/** The first hostile text an expression is slow with, in words, or none. */
const slowText = (expression: Expression): string | undefined => {
  for (const [start, part] of hostile(expression)) {
    for (const length of LENGTHS) {
      const text = `${start}${part.repeat(Math.ceil(length / part.length))}\u0001`;
      if (timeOf(expression, text) > SLOW_MS) {
        return `${JSON.stringify(start)}, then ${JSON.stringify(part)} again and again`;
      }
    }
  }
  return undefined;
};

suite("a regular expression reads a long text in one pass", () => {
  test("the test finds one that does not", () => {
    for (const source of [
      String.raw`^\s*(\d+)\s*([a-z]*)\s*$`,
      String.raw`^\d+\.?\d*!$`,
      String.raw`\s+,$`,
      String.raw`^(?:a|b|ab)*c$`,
      // takes the square of the length too, but quickly: only the longest text shows it
      String.raw`<script>([\s\S]*?)<\/script[^>]*>`,
      String.raw`_SERVICE_HOST$|_SERVICE_PORT(?:_\w+)?$|_PORT_\d+_(?:TCP|UDP|SCTP)(?:_\w+)?$`,
    ]) {
      assert.ok(slowText({ source, flags: "", from: "" }), source);
    }
  });

  test("every one of the source and the schemas", async () => {
    const { literals, later } = inSource();
    assert.deepEqual([...later].sort(), [...MADE_LATER].sort());
    const all = [...literals, ...(await madeAtLoad()), ...inSchemas()];
    assert.ok(all.length > 250, String(all.length));
    const tried = new Map(all.map((one) => [`/${one.source}/${one.flags}`, one]));
    const slow = [...tried].flatMap(([name, one]) => {
      const text = slowText(one);
      return text === undefined ? [] : [{ name, from: one.from, text }];
    });
    assert.deepEqual(
      slow.filter(({ name }) => !Object.hasOwn(EXCEPTIONS, name)),
      [],
    );
    const names = new Set(slow.map(({ name }) => name));
    assert.deepEqual(
      Object.keys(EXCEPTIONS).filter((name) => !names.has(name)),
      [],
      "an exception that is no longer slow",
    );
  });
});
