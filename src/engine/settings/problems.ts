// What is wrong with the operator's files, for the log and the command line: each problem with its
// file, its reason, whether the state before still prints, and the code of a request that meets it.
// The settings keep what is broken beside what prints (folders.ts).
import { basename } from "node:path";
import type { BrandingError } from "../branding.ts";
import { DRAWING_FONT_BYTES } from "../fonts/carried.ts";
import { incompleteFamilies } from "../fonts/in-use.ts";
import { builtinTemplates, ownTemplates } from "../templates/builtin.ts";
import { findDefault } from "../templates/catalogue.ts";
import { TemplateError } from "../templates/limits.ts";
import { brokenProblems, isFolder, lastOf, shownAt } from "../util/operator-folder.ts";
import type { SettingsProblem } from "./check.ts";
import type { Settings } from "./settings.ts";

/**
 * A problem of one of the operator's files, with the code a request that needs it fails with. A font
 * has none: no request fails for it, only a design of the operator's that names it is broken.
 */
export interface OperatorProblem extends SettingsProblem {
  readonly code?:
    | "template-broken"
    | "report-broken"
    | "template-unknown"
    | "design-broken"
    | BrandingError["code"];
}

/** Every problem of the operator's broken templates, then of the broken reports. */
export function folderProblems({ templates, reports }: Settings): readonly OperatorProblem[] {
  const own = ownTemplates(templates.catalogue ?? {});
  const { stored = {} } = reports;
  return [
    ...brokenProblems(
      templates.broken,
      "templates.dir",
      "templates",
      (entry) => lastOf(entry, own).length > 0,
    ).map((problem) => ({ ...problem, code: "template-broken" }) as const),
    ...brokenProblems(
      reports.broken,
      "reports.dir",
      "reports",
      (entry) => lastOf(entry, stored).length > 0,
    ).map((problem) => ({ ...problem, code: "report-broken" }) as const),
  ];
}

/** What a problem of a single file ends with: whether the state before still prints. */
const since = (value: unknown, refused: string) =>
  value === undefined ? `${refused} until it is corrected.` : "Its last good state still prints.";

/** Every problem of the operator's design, then the one of the logo and of the default template. */
function singleProblems({ design, branding, logo, templates }: Settings): OperatorProblem[] {
  const problems: OperatorProblem[] = [];
  for (const { path, message } of design.error?.problems ?? []) {
    const source = `design.file, ${design.error?.file ?? ""}${path === "" ? "" : ` at ${path}`}`;
    const after = since(design.value, "No report prints");
    problems.push({ source, message: `${message} ${after}`, code: "design-broken" });
  }
  if (logo.error !== undefined) {
    const source = `branding.logo, ${shownAt(basename(branding.logo ?? ""))}`;
    const after = since(logo.value, "A cover without a logo of its own does not print");
    problems.push({ source, message: `${logo.error.message} ${after}`, code: logo.error.code });
  }
  const { catalogue = builtinTemplates(), broken, default: name } = templates;
  try {
    findDefault(catalogue, name, broken);
  } catch (error) {
    if (!(error instanceof TemplateError)) throw error;
    const message = `${error.message} A request that names no template does not print until it is corrected.`;
    const code = error.code === "template-broken" ? error.code : "template-unknown";
    problems.push({ source: "templates.default", message, code });
  }
  return problems;
}

/** Every problem of the operator's fonts. */
function fontProblems({ fonts }: Settings): readonly OperatorProblem[] {
  const { broken, files = {} } = fonts;
  return brokenProblems(broken, "fonts.dir", "fonts", (entry) =>
    isFolder(entry) ? Object.keys(files).length > 0 : lastOf(entry, files).length > 0,
  );
}

/**
 * What the operator should know of fonts that print: a family without a file for bold or regular
 * text, and a file too large for a drawing.
 */
export const fontNotes = ({ fonts: { files = {} } }: Settings): readonly SettingsProblem[] => [
  ...incompleteFamilies(files).map(({ family, lacks }) => ({
    source: "fonts.dir",
    message:
      lacks === "bold"
        ? `The font ${family} has no bold file, so bold text prints in its regular one, thickened.`
        : `The font ${family} has no regular file, so regular text prints in its bold one.`,
  })),
  ...Object.entries(files)
    .filter(([, { content }]) => content.length > DRAWING_FONT_BYTES)
    .map(([name]) => ({
      source: `fonts.dir, ${shownAt(name)}`,
      message: `The file has more than ${String(DRAWING_FONT_BYTES)} bytes, so diagrams and SVG drawings print in Inter instead of its family. A WOFF2 file is smaller.`,
    })),
];

/** What a print that succeeds leaves unsaid of the operator's fonts: their problems, then the notes. */
export const fontFindings = (settings: Settings): readonly SettingsProblem[] => [
  ...fontProblems(settings),
  ...fontNotes(settings),
];

/** Every problem of the operator's files: of the folders, the fonts, the design, the logo and the default template. */
export const operatorProblems = (settings: Settings): readonly OperatorProblem[] => [
  ...folderProblems(settings),
  ...fontProblems(settings),
  ...singleProblems(settings),
];
