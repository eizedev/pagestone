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
  const { dir, catalogue, broken } = settings.templates;
  if (dir !== "" && catalogue === undefined) throw new TypeError("templates.dir is not read yet.");
  const stored = storedReport(settings.reports.stored, report);
  return {
    ...(catalogue === undefined ? {} : { catalogue, brokenTemplates: broken }),
    ...(stored === undefined ? {} : { operatorNames: stored.names }),
    defaultTemplate: settings.templates.default,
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
