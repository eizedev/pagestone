// A design in the file design.json of a template (docs/concepts/design-tokens.md). It is checked when
// it is read, so a mistake in it shows then and not in the first report: by the token schema and the
// rules of every design, and by what a chart and a diagram need of one. A font it names has to be one
// the PDFs embed.
import type { FontFolder } from "../fonts/folder.ts";
import { parseDocument } from "../schema/parse.ts";
import { notJson } from "../schema/syntax.ts";
import type { SchemaError } from "../schema/errors.ts";
import type { TokenDocument } from "../schema/types.ts";
import { validateTokens } from "../schema/validate.ts";
import { isPlainObject } from "../util/plain-object.ts";
import { checkTokens } from "./check.ts";
import { layered } from "./layers.ts";
import { drawingIssues, fontIssues } from "./print-checks.ts";
import { causedBy, withoutTokens } from "./without.ts";

/** A problem of the file, with its place in it as a JSON Pointer, "" for the file itself. */
export interface FileProblem {
  readonly path: string;
  readonly message: string;
}

const shown = ({
  path,
  message,
  hint,
}: Pick<SchemaError, "path" | "message" | "hint">): FileProblem => ({
  path,
  message: hint === "" ? message : `${message} ${hint}`,
});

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
        ...drawingIssues(printed).map(shown),
        ...fontIssues(checked.value, below, fonts).map(shown),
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
    ...drawingIssues(together).map(shown),
  ];
}
