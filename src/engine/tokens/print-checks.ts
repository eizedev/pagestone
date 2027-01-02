// What a design needs to print beyond its own rules (check.ts): the values a chart and a diagram can be
// drawn with, and fonts the PDFs embed. A design in a template's folder (design-file.ts) is checked for both, since
// any report may print in it. One sent with a request (schema/template-checks.ts) is checked for its fonts: a
// value its report's charts and diagrams cannot be drawn with fails when they are drawn.
import { ChartDesignError } from "../charts/limits.ts";
import { chartDesign, chartTheme, givenIn } from "../charts/theme.ts";
import { DiagramDesignError } from "../diagram/errors.ts";
import { diagramTheme } from "../diagram/theme.ts";
import type { FontFolder } from "../fonts/folder.ts";
import { familiesOf } from "../fonts/in-use.ts";
import type { SchemaError } from "../schema/errors.ts";
import type { TokenDocument } from "../schema/types.ts";
import type { HintReader } from "../settings/raise.ts";
import { isFolder } from "../util/operator-folder.ts";
import { tokenPath } from "./drawing.ts";
import { resolveTokens, type TokenGroup } from "./dtcg.ts";
import { otherFamilies } from "./font-family.ts";
import { withoutTokens } from "./without.ts";

/** Something that does not print, at its place in the design as a JSON Pointer. */
export type PrintIssue = Omit<SchemaError, "schemaPath">;

/** Why `draw` refuses the design, or undefined. */
function refusal(draw: (tokens: TokenGroup) => unknown, tokens: TokenGroup) {
  try {
    draw(tokens);
    return undefined;
  } catch (error) {
    if (!(error instanceof ChartDesignError || error instanceof DiagramDesignError)) throw error;
    return { path: error.path, code: error.code, message: error.message, hint: "" };
  }
}

const DRAWINGS: readonly ((tokens: TokenGroup) => unknown)[] = [
  (tokens) => chartTheme(chartDesign(tokens)),
  (tokens) => diagramTheme(tokens),
];

/** The places in `tokens` of the token at `path` and of every one that takes its value from it. */
function takersOf(tokens: TokenGroup, path: string): string[] {
  const givenBy = givenIn(tokens);
  return resolveTokens(tokens)
    .map((token) => token.path.join("."))
    .filter((name) => tokenPath(givenBy(name)) === path)
    .map(tokenPath);
}

/** What a chart or a diagram cannot be drawn with, at the token, each once. */
export function drawingIssues(design: TokenDocument): PrintIssue[] {
  const problems = new Map<string, PrintIssue>();
  for (const draw of DRAWINGS) {
    // a drawing stops at the first token it refuses: without that one, it gets to the next
    let rest: TokenDocument | undefined = design;
    while (rest !== undefined) {
      const problem = refusal(draw, rest.tokens);
      if (problem === undefined) break;
      if (!problems.has(problem.path)) problems.set(problem.path, problem);
      rest = withoutTokens({ ...rest }, takersOf(rest.tokens, problem.path));
    }
  }
  return [...problems.values()];
}

/** The most families of fonts.dir, and the most broken files in it, that a problem names. */
const FAMILIES_SHOWN = 10;
const BROKEN_SHOWN = 3;

/** The families a list may start with, as the end of a sentence. */
function usable({ files }: FontFolder): string {
  const bundled = ["Inter", "JetBrains Mono"];
  const own = [...new Set(Object.values(files).map(({ family }) => family))];
  const more = own.length - FAMILIES_SHOWN;
  const names = [
    ...bundled,
    ...own.slice(0, FAMILIES_SHOWN),
    ...(more > 0 ? [`one of ${String(more)} more in fonts.dir`] : []),
  ];
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""}`;
}

/** What of fonts.dir cannot be used, the folder or files in it, as the end of a message: the font may be there. */
function unusable({ broken }: FontFolder): string {
  const folder = broken.find(isFolder);
  if (folder !== undefined) return ` fonts.dir: ${folder.problems[0]?.message ?? ""}`;
  const files = broken
    .slice(0, BROKEN_SHOWN)
    .map(({ file, problems }) => `${file}: ${problems[0]?.message ?? ""}`);
  return files.length === 0 ? "" : ` Files there that cannot be used: ${files.join(" ")}`;
}

/**
 * The fonts of the design no PDF embeds: it would print in another one on each machine. A caller is not told
 * the font's name, which comes from the request.
 */
export const fontIssues = (
  design: TokenDocument,
  below: TokenDocument | undefined,
  fonts: FontFolder,
  reader: HintReader = "operator",
): PrintIssue[] =>
  otherFamilies(design, familiesOf(fonts.files), below).map(({ path, family }) => ({
    path: `/tokens/${path.join("/")}`,
    code: "fontMissing",
    message: `The list starts with ${reader === "operator" ? `the font ${family}, which` : "a font"} no PDF embeds: no usable file in fonts.dir has this family.`,
    hint: `Add one, or start the list with ${usable(fonts)}.${unusable(fonts)}`,
  }));
