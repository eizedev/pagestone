// Markdown to HTML, without raw HTML: CommonMark with GitHub's tables and strikethrough. Raw HTML in
// the source stays text, and an image becomes its alternative text. The HTML is not yet safe to
// print: the sanitiser (sanitise.ts) checks it like any HTML fragment.
import markdownit from "markdown-it";
import type { Env, MarkdownIt, StateBlock, StateCore, StateInline, Token } from "markdown-it";
import { placeholderAt } from "../values/placeholders.ts";
import { TextLimitError, type TextLimits } from "./limits.ts";

/**
 * What one parse carries through the rules and the renderer: the limits, the table cells counted
 * so far, and the images that became their alternative text.
 */
interface ParseEnv extends Env {
  limits: TextLimits;
  tableCells: number;
  images: number;
  /** Whether the report declares named values, so a placeholder is one piece of text. */
  placeholders: boolean;
}

// a GitHub table's delimiter row, such as `| :-- | --: |`; with one column it needs no pipe. A dash
// alone or before a space is a heading's underline or a list
const DELIMITER_ROW = /^(?!-(?:\s|$))\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

function lineText(state: StateBlock, line: number): string {
  const start = (state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0);
  return state.src.slice(start, state.eMarks[line]).trim();
}

/** The cells written in a table's row: a pipe parts them, unless a backslash stands before it. */
function cellsInRow(row: string): number {
  return row.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).length;
}

/**
 * Counts the cells of a table that starts at `startLine` against the limit, before the table rule
 * builds it, and fails the parse when the block's tables together have too many. It reads the rows
 * up to the next blank line, at least as far as the table rule, so it counts at least the cells the
 * table gets. It never takes the line itself: the table rule still decides whether a table starts here.
 */
function countTableCells(state: StateBlock, startLine: number, endLine: number, silent: boolean) {
  const env = state.env as ParseEnv;
  const delimiterLine = startLine + 1;
  // a silent call only asks whether a table could end a paragraph; the real call follows
  if (silent || delimiterLine >= endLine) return false;
  // as in the table rule, a line indented by four spaces or more is code, not the start of a table
  const isCode = (line: number) => (state.sCount[line] ?? 0) - state.blkIndent >= 4;
  if (isCode(startLine) || isCode(delimiterLine)) return false;
  const delimiter = lineText(state, delimiterLine);
  if (!DELIMITER_ROW.test(delimiter)) return false;
  // as in the table rule, the header row has a pipe and as many columns as the delimiter row
  const header = lineText(state, startLine);
  const columns = cellsInRow(delimiter);
  if (!header.includes("|") || cellsInRow(header) !== columns) return false;
  const limit = env.limits.tableCells;
  let line = delimiterLine + 1;
  while (line < endLine && !state.isEmpty(line) && env.tableCells <= limit) {
    env.tableCells += columns;
    line++;
  }
  env.tableCells += columns; // the header row
  if (env.tableCells > limit) throw new TextLimitError("text-table-too-large", limit);
  return false;
}

/** Moves a table cell's alignment from a `style` attribute, which the sanitiser drops, to `align`. */
function alignCells(state: StateCore) {
  for (const token of state.tokens) {
    if (token.type !== "th_open" && token.type !== "td_open") continue;
    const style = token.attrGet("style");
    if (style === null) continue;
    token.attrs = (token.attrs ?? []).filter(([name]) => name !== "style");
    token.attrSet("align", String(style).replace("text-align:", ""));
  }
}

/**
 * Takes the language off a fenced code block, such as the `js` of a fence written as three
 * backticks and js. The renderer would make it a `class`, which the sanitiser drops: the author
 * wrote no class, so the block would warn that it lost something (text-content-dropped) while it
 * prints as written.
 */
function plainFences(state: StateCore) {
  for (const token of state.tokens) if (token.type === "fence") token.info = "";
}

/**
 * Parses the text inside the blocks. It replaces markdown-it's rule of the same name to leave out
 * its budget for the addresses of link references: past it, a reference prints as its source, such
 * as `[text][label]`, without a word. Here textLength bounds the same growth, and the render fails
 * with the reason.
 */
function parseInline({ tokens, md, env }: StateCore) {
  for (const token of tokens) {
    if (token.type === "inline") md.inline.parse(token.content, md, env, (token.children ??= []));
  }
}

/** Takes a placeholder as text, so an `_` in its name is never read as emphasis. */
function placeholderText(state: StateInline, silent: boolean): boolean {
  const found = (state.env as ParseEnv).placeholders ? placeholderAt(state.src, state.pos) : "";
  if (found === "") return false;
  if (!silent) state.pending += found;
  state.pos += found.length;
  return true;
}

function createParser(): MarkdownIt {
  // the default preset is CommonMark with tables and strikethrough; linkify and typographer stay off
  const md = markdownit("default", { html: false, linkify: false, typographer: false });
  md.block.ruler.before("table", "table_cells", countTableCells, {
    alt: ["paragraph", "reference"],
  });
  md.core.ruler.at("inline", parseInline);
  md.inline.ruler.before("escape", "placeholder", placeholderText);
  md.core.ruler.push("align_cells", alignCells);
  md.core.ruler.push("plain_fences", plainFences);
  // images come only as image blocks, with their own limits; in text an image is its alt text
  md.renderer.rules.image = (tokens, index, options, env, renderer) => {
    (env as ParseEnv).images += 1;
    return md.utils.escapeHtml(
      renderer.renderInlineAsText(tokens[index]?.children ?? [], options, env),
    );
  };
  return md;
}

const parser = createParser();

/**
 * The least number of characters the tokens become as HTML: their text and attribute values. A
 * link reference used many times repeats its address each time, so this finds an output over the
 * limit before the renderer builds it.
 */
function textLength(tokens: readonly Token[]): number {
  let length = 0;
  for (const token of tokens) {
    // an inline token's content is its source; its children hold what it becomes
    length += token.children ? textLength(token.children) : token.content.length;
    for (const [, value] of token.attrs ?? []) length += String(value).length;
  }
  return length;
}

/**
 * The HTML of a Markdown text, raw HTML in it escaped, and how many of its images became their
 * alternative text. With `placeholders`, each `{{name}}` stays whole. Throws a TextLimitError over
 * a limit.
 */
export function markdownToHtml(
  source: string,
  limits: TextLimits,
  placeholders = false,
): { html: string; images: number } {
  const env: ParseEnv = { limits, tableCells: 0, images: 0, placeholders };
  const tokens = parser.parse(source, env);
  // characters are at most as many as UTF-8 bytes, so a text over the limit is surely over it
  if (textLength(tokens) > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes);
  }
  const html = parser.renderer.render(tokens, parser.options, env);
  return { html, images: env.images };
}
