// The operator's design, from the file the setting design.file names
// (docs/concepts/design-tokens.md#the-order-of-the-designs): the same document a request sends as its
// `tokens`. It is checked when it is read, so a mistake in it shows then and not in the first
// report: by the token schema and the rules of every design, and by what a chart and a diagram need
// of one. A font of its own it names has to be one the PDFs embed.
import { ChartDesignError } from "../charts/limits.ts";
import { chartDesign, chartTheme } from "../charts/theme.ts";
import { DiagramDesignError } from "../diagram/errors.ts";
import { diagramTheme } from "../diagram/theme.ts";
import { parseDocument } from "../schema/parse.ts";
import { notJson } from "../schema/syntax.ts";
import type { SchemaError } from "../schema/errors.ts";
import type { FontFolder } from "../fonts/folder.ts";
import { familiesOf } from "../fonts/in-use.ts";
import type { TokenDocument } from "../schema/types.ts";
import { validateTokens } from "../schema/validate.ts";
import { fileBytes, isFolder, OperatorFolderError } from "../util/operator-folder.ts";
import { checkTokens } from "./check.ts";
import { otherFamilies } from "./font-family.ts";
import { layered } from "./layers.ts";

/**
 * The most bytes of the design's file: far more than the most tokens with notes of other tools.
 * @internal exported for its test
 */
export const DESIGN_FILE_BYTES = 1024 * 1024;

/** A problem of the file, with its place in it as a JSON Pointer, "" for the file itself. */
export interface FileProblem {
  readonly path: string;
  readonly message: string;
}

/** Why the operator's design cannot be used: what a render that needs it fails with. */
export class DesignFileError extends Error {
  readonly code = "design-broken";
  /** The file's name, without its folder. */
  readonly file: string;
  readonly problems: readonly FileProblem[];
  /** Whether the same file may be fine at the next try, as after an error of the disk. */
  readonly passing: boolean;

  constructor(file: string, problems: readonly FileProblem[], passing = false) {
    const [first = { path: "", message: "" }, ...rest] = problems;
    const at = first.path === "" ? "" : ` at ${first.path}`;
    const more = rest.length === 0 ? "" : ` It has ${String(rest.length)} more.`;
    super(`The operator's design has a problem, ${file}${at}: ${first.message}${more}`);
    this.name = "DesignFileError";
    this.file = file;
    this.problems = problems;
    this.passing = passing;
  }
}

const shown = ({ path, message, hint }: SchemaError): FileProblem => ({
  path,
  message: hint === "" ? message : `${message} ${hint}`,
});

/** What a chart or a diagram cannot be drawn with, at the token, each once. */
function drawingProblems({ tokens }: TokenDocument): FileProblem[] {
  const problems = new Map<string, FileProblem>();
  for (const draw of [() => chartTheme(chartDesign(tokens)), () => diagramTheme(tokens)]) {
    try {
      draw();
    } catch (error) {
      if (!(error instanceof ChartDesignError || error instanceof DiagramDesignError)) throw error;
      // its path points into a request, which holds the design as `tokens`
      const path = error.path.slice("/tokens".length);
      if (!problems.has(path)) problems.set(path, { path, message: error.message });
    }
  }
  return [...problems.values()];
}

/** The most broken font files a problem of the design names. */
const BROKEN_SHOWN = 3;

/** What of fonts.dir cannot be used, the folder or files in it, as the end of a message: the font may be there. */
function unusable({ broken }: FontFolder): string {
  const folder = broken.find(isFolder);
  if (folder !== undefined) return ` fonts.dir: ${folder.problems[0]?.message ?? ""}`;
  const shown = broken
    .slice(0, BROKEN_SHOWN)
    .map(({ file, problems }) => `${file}: ${problems[0]?.message ?? ""}`);
  return shown.length === 0 ? "" : ` Files there that cannot be used: ${shown.join(" ")}`;
}

/** The fonts of the design no PDF embeds: it would print in another one on each machine. */
const fontProblems = (design: TokenDocument, fonts: FontFolder): FileProblem[] =>
  otherFamilies(design, familiesOf(fonts.files)).map(({ path, family }) => ({
    path: `/tokens/${path.join("/")}`,
    message: `The list starts with the font ${family}, which no PDF embeds: no usable file in fonts.dir has this family. Add one, or start the list with Inter or JetBrains Mono.${unusable(fonts)}`,
  }));

/**
 * The design in `bytes`, or every problem of the first check it does not pass. It is checked as it
 * prints, over the design `below`.
 */
export function designIn(
  bytes: Uint8Array,
  below?: TokenDocument,
): TokenDocument | readonly FileProblem[] {
  const parsed = parseDocument(bytes);
  if ("code" in parsed) {
    if (parsed.code === "request-invalid") return parsed.errors.map(shown);
    const empty = parsed.fault.kind === "empty";
    const message = empty ? "The file is empty." : notJson("The file", parsed.fault).message;
    return [{ path: "", message }];
  }
  const checked = validateTokens(parsed.document, below);
  if (!checked.valid) return checked.errors.map(shown);
  const problems = drawingProblems(layered(below, checked.value) ?? checked.value);
  return problems.length > 0 ? problems : Object.freeze(checked.value);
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

/**
 * The design in the file `path`, or a DesignFileError with every problem. It may name the bundled
 * fonts and the operator's, `fonts`.
 */
export async function readDesignFile(
  path: string,
  fonts: FontFolder = { files: {}, broken: [] },
): Promise<TokenDocument> {
  let read: Awaited<ReturnType<typeof fileBytes>>;
  try {
    read = await fileBytes(
      path,
      DESIGN_FILE_BYTES,
      `It has more than ${String(DESIGN_FILE_BYTES)} bytes.`,
    );
  } catch (error) {
    if (!(error instanceof OperatorFolderError)) throw error;
    throw new DesignFileError(error.at, [{ path: "", message: error.message }], error.passing);
  }
  const found = designIn(read.content);
  const problems = "tokens" in found ? fontProblems(found, fonts) : found;
  if ("tokens" in found && problems.length === 0) return found;
  throw new DesignFileError(read.file, problems);
}
