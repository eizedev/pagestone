// A design in the file design.json of a template (docs/concepts/design-tokens.md). It is checked when
// it is read, so a mistake in it shows then and not in the first report: by the token schema and the
// rules of every design, and by what a chart and a diagram need of one. A font it names has to be one
// the PDFs embed.
import { ChartDesignError } from "../charts/limits.ts";
import { chartDesign, chartTheme } from "../charts/theme.ts";
import { DiagramDesignError } from "../diagram/errors.ts";
import { diagramTheme } from "../diagram/theme.ts";
import type { FontFolder } from "../fonts/folder.ts";
import { familiesOf } from "../fonts/in-use.ts";
import { parseDocument } from "../schema/parse.ts";
import { notJson } from "../schema/syntax.ts";
import type { SchemaError } from "../schema/errors.ts";
import type { TokenDocument } from "../schema/types.ts";
import { validateTokens } from "../schema/validate.ts";
import { isPlainObject } from "../util/plain-object.ts";
import { isFolder } from "../util/operator-folder.ts";
import { checkTokens } from "./check.ts";
import { otherFamilies } from "./font-family.ts";
import type { TokenGroup } from "./dtcg.ts";
import { layered } from "./layers.ts";
import { causedBy, withoutTokens } from "./without.ts";

/** A problem of the file, with its place in it as a JSON Pointer, "" for the file itself. */
export interface FileProblem {
  readonly path: string;
  readonly message: string;
}

const shown = ({ path, message, hint }: SchemaError): FileProblem => ({
  path,
  message: hint === "" ? message : `${message} ${hint}`,
});

/** Why `draw` refuses the design, or undefined. */
function refusal(draw: (tokens: TokenGroup) => unknown, tokens: TokenGroup) {
  try {
    draw(tokens);
    return undefined;
  } catch (error) {
    if (!(error instanceof ChartDesignError || error instanceof DiagramDesignError)) throw error;
    return { path: error.path, message: error.message };
  }
}

const DRAWINGS: readonly ((tokens: TokenGroup) => unknown)[] = [
  (tokens) => chartTheme(chartDesign(tokens)),
  (tokens) => diagramTheme(tokens),
];

/** What a chart or a diagram cannot be drawn with, at the token, each once. */
function drawingProblems(design: TokenDocument): FileProblem[] {
  const problems = new Map<string, FileProblem>();
  for (const draw of DRAWINGS) {
    // a drawing stops at the first token it refuses: without that one, it gets to the next
    let rest: TokenDocument | undefined = design;
    while (rest !== undefined) {
      const problem = refusal(draw, rest.tokens);
      if (problem === undefined) break;
      if (!problems.has(problem.path)) problems.set(problem.path, problem);
      rest = withoutTokens({ ...rest }, [problem.path]);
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

/** The fonts of the design no PDF embeds: it would print in another one on each machine. */
const fontProblems = (
  design: TokenDocument,
  below: TokenDocument | undefined,
  fonts: FontFolder,
): FileProblem[] =>
  otherFamilies(design, familiesOf(fonts.files), below).map(({ path, family }) => ({
    path: `/tokens/${path.join("/")}`,
    message: `The list starts with the font ${family}, which no PDF embeds: no usable file in fonts.dir has this family. Add one, or start the list with ${usable(fonts)}.${unusable(fonts)}`,
  }));

/**
 * Every problem of the design `document`, of each check. A check needs a design the ones before it
 * passed: so the tokens with a problem are left out for the next.
 */
function problemsIn(document: unknown, below: TokenDocument | undefined, fonts: FontFolder) {
  const problems: FileProblem[] = [];
  const left: string[] = [];
  let rest = document;
  for (;;) {
    const checked = validateTokens(rest, below);
    if (checked.valid) {
      const printed = layered(below, checked.value) ?? checked.value;
      return [
        ...problems,
        ...drawingProblems(printed),
        ...fontProblems(checked.value, below, fonts),
      ];
    }
    const paths = checked.errors.map(({ path }) => path);
    problems.push(...checked.errors.filter((error) => !causedBy(error, rest, left)).map(shown));
    const next = isPlainObject(rest) ? withoutTokens(rest, paths) : undefined;
    if (next === undefined) return problems;
    left.push(...paths);
    rest = next;
  }
}

/**
 * The design in `bytes`, or every problem it has. It is checked as it prints, over the design `below`,
 * and may name the bundled fonts and the operator's, `fonts`.
 */
export function designIn(
  bytes: Uint8Array,
  below?: TokenDocument,
  fonts: FontFolder = { files: {}, broken: [] },
): TokenDocument | readonly FileProblem[] {
  const parsed = parseDocument(bytes);
  if ("code" in parsed) {
    if (parsed.code === "request-invalid") return parsed.errors.map(shown);
    const empty = parsed.fault.kind === "empty";
    const message = empty ? "The file is empty." : notJson("The file", parsed.fault).message;
    return [{ path: "", message }];
  }
  const problems = problemsIn(parsed.document, below, fonts);
  return problems.length > 0 ? problems : Object.freeze(parsed.document as TokenDocument);
}

/** Every problem `design`, which is right on its own, has over the design `below`. */
export function problemsOver(below: TokenDocument, design: TokenDocument): readonly FileProblem[] {
  const together = layered(below, design) ?? design;
  return [
    ...checkTokens(design.tokens, Number.POSITIVE_INFINITY, below.tokens).map(
      ({ path, message, hint }) => ({
        path: `/tokens/${path.join("/")}`,
        message: `${message}. ${hint}`,
      }),
    ),
    ...drawingProblems(together),
  ];
}
