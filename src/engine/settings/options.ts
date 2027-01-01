// What the engine's functions take of the operator's settings (settings.ts): the options of the check
// of a request, of the print browser and of a render, the same for every interface.
import type { ChromiumEngineOptions } from "../pdf/chromium/engine.ts";
import type { RenderOptions } from "../render.ts";
import { storedReport } from "../reports/stored.ts";
import type { ValidateOptions } from "../schema/data-checks.ts";
import type { Settings } from "./settings.ts";

/**
 * The options of validateRequest that the settings fill: whether a problem names names, the
 * operator's reports and design. Throws a TypeError for settings whose reports.dir loadSettings has
 * not read.
 */
export function validateOptionsOf({ render, reports, design }: Settings): ValidateOptions {
  const { dir, stored, broken } = reports;
  if (dir !== "" && stored === undefined) throw new TypeError("reports.dir is not read yet.");
  return {
    namesInProblems: render.namesInProblems,
    ...(stored === undefined ? {} : { reports: stored, broken }),
    ...(design.value === undefined ? {} : { design: design.value }),
  };
}

/**
 * The options of createChromiumEngine that the settings fill: its start limit and its sandbox, and
 * where a caller without a ready line hears of a sandbox its level cannot vouch for.
 */
export function chromiumOptionsOf(
  settings: Settings,
  onSandboxWarning?: (warning: string) => void,
): Pick<ChromiumEngineOptions, "startTimeoutMs" | "sandbox" | "onSandboxWarning"> {
  const options = { startTimeoutMs: settings.browserStartMs, sandbox: settings.browser.sandbox };
  return onSandboxWarning === undefined ? options : { ...options, onSandboxWarning };
}

/**
 * What a render takes of the operator's design and logo: the last good state of each, or why it has
 * none. Throws a TypeError for a file loadSettings has not read: a render would quietly go without.
 */
function filesOf({ design, branding, logo }: Settings) {
  for (const [key, named, { value, error }] of [
    ["design.file", design.file, design],
    ["branding.logo", branding.logo, logo],
  ] as const) {
    if (named !== null && value === undefined && error === undefined) {
      throw new TypeError(`${key} is not read yet.`);
    }
  }
  return {
    ...(design.value === undefined ? {} : { design: design.value }),
    ...(logo.value === undefined ? {} : { logo: logo.value }),
    ...(design.value === undefined && design.error && { brokenDesign: design.error }),
    ...(logo.value === undefined && logo.error && { brokenLogo: logo.error }),
  };
}

/**
 * What a render takes of the operator's folders: the templates, with the default one, and the fonts.
 * Throws a TypeError for a folder loadSettings has not read, as filesOf does for a file.
 */
function foldersOf({ templates, fonts }: Settings) {
  const { dir, catalogue, broken, default: defaultTemplate } = templates;
  if (dir !== "" && catalogue === undefined) throw new TypeError("templates.dir is not read yet.");
  if (fonts.dir !== "" && fonts.files === undefined) {
    throw new TypeError("fonts.dir is not read yet.");
  }
  return {
    defaultTemplate,
    ...(catalogue === undefined ? {} : { catalogue, brokenTemplates: broken }),
    ...(fonts.files === undefined ? {} : { fonts: fonts.files }),
  };
}

/**
 * The options of renderPdf that the settings fill, the branding among them, for a request that
 * names the report `report` of the server, or none. Throws a TypeError for
 * settings whose folder or file loadSettings has not read: a render would quietly offer only the
 * built-in templates.
 */
export function renderOptionsOf(
  settings: Settings,
  report?: string,
): Pick<
  RenderOptions,
  | "catalogue"
  | "brokenTemplates"
  | "defaultTemplate"
  | "design"
  | "fonts"
  | "brokenDesign"
  | "logo"
  | "brokenLogo"
  | "timeoutMs"
  | "budget"
  | "blockLimits"
  | "dataLimits"
  | "requestDataLimits"
  | "textLimits"
  | "diagramLimits"
  | "chartLimits"
  | "failOn"
  | "namesInProblems"
  | "operatorNames"
  | "locale"
  | "branding"
> {
  const stored = storedReport(settings.reports.stored, report);
  return {
    ...(stored === undefined ? {} : { operatorNames: stored.names }),
    ...foldersOf(settings),
    ...filesOf(settings),
    timeoutMs: settings.jobTimeoutMs,
    failOn: settings.render.failOn,
    namesInProblems: settings.render.namesInProblems,
    locale: settings.locale,
    branding: settings.branding,
    // the whole budget: no template sets budget limits, so there is nothing for defaults to hide
    budget: settings.budget,
    blockLimits: settings.blockLimits,
    dataLimits: settings.dataLimits,
    requestDataLimits: settings.requestDataLimits,
    textLimits: settings.textLimits,
    diagramLimits: settings.diagramLimits,
    chartLimits: settings.chartLimits,
  };
}
