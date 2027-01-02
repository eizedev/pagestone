// The trial render of an operator's template when its folder is read: what fails in it shows then, and
// not in the first report.
import { OperatorFolderError } from "../util/operator-folder.ts";
import type { Template, TemplateField } from "./catalogue.ts";
import { jobOf, runTemplate } from "./host.ts";
import { positionText, TEMPLATE_LIMITS, TemplateError } from "./limits.ts";
import { markPictures } from "./pictures.ts";

/**
 * What a trial render gives each field: the shortest report that prints, a title and one section
 * that holds one empty block, so the template's loops and its `if` on the title run.
 */
const TRIAL = {
  title: "Trial",
  lang: "en",
  sections: [{ title: "Trial", blocks: [""] }],
  stylesheet: "",
} satisfies Readonly<Record<TemplateField, unknown>>;

/**
 * The sections of the bare trial: a section prints with a title or with blocks, so one has a title
 * and no block, the other a block and no title.
 */
const BARE_SECTIONS = [{ title: "Trial", blocks: [] }, { blocks: [""] }];

/** The ways a section can turn. */
const WAYS = ["landscape", "portrait"] as const;

/** The errors of a trial render that come from the machine at that moment, not from the template. */
const PASSING = new Set(["template-timeout", "template-crash"]);

/**
 * The data of a trial render with the fields of a contract: TRIAL, or when `bare`, without what a
 * report may leave out. A render passes no optional field it does not offer.
 */
function trialData({ fields, turnsSections }: Template, bare: boolean): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [field, need] of Object.entries(fields) as [TemplateField, string][]) {
    if (bare && need === "optional") continue;
    data[field] = bare && field === "sections" ? BARE_SECTIONS : TRIAL[field];
  }
  if (!bare && turnsSections === true) {
    // both ways: a design's page may be wide already, and its sections turn upright
    data.sections = WAYS.flatMap((orientation) =>
      TRIAL.sections.map((section) => ({ ...section, orientation })),
    );
  }
  return data;
}

/**
 * Why a trial render failed: the field of the contracts the template used without having it, by
 * what its contract says of the field, or else the error's own message.
 */
function trialProblem(error: TemplateError, fields: Template["fields"]): string {
  const { field } = error;
  const need = field === undefined ? undefined : fields[field];
  // a required field is in every trial, so only an optional or a missing one can be the cause
  if (field === undefined || need === "required") return error.message;
  const why =
    need === "optional"
      ? `The template uses the optional field ${field} outside an {% if %}, and a report may leave it out.`
      : `The template uses the field ${field}, which its contract does not name: add it to fields in template.json.`;
  return why + positionText(error.position);
}

/** Whether an element of `html` has the class `name`, in a quoted attribute; CSS may name it too. */
const marks = (html: string, name: string) =>
  new RegExp(`<[^<]*\\sclass\\s*=\\s*(["'])[^"'<>]*\\b${name}\\b`).test(html);

/**
 * Renders the template in its worker, within its limits, with TRIAL and once more bare: a Liquid
 * error, a partial or a variable that does not exist shows at the start, not in the first report. A path
 * only longer content takes, such as a second section, is left to the render.
 */
export async function tried(template: Template, at: (file: string) => string): Promise<void> {
  const { entry, fields, turnsSections } = template;
  for (const bare of [false, true]) {
    let html: string;
    try {
      html = await runTemplate({
        ...jobOf(template, markPictures(template.pictures ?? {}).marks),
        data: trialData(template, bare),
        limits: TEMPLATE_LIMITS,
      });
    } catch (error) {
      // anything else is a programmer error of the job, such as limits that cannot hold
      if (!(error instanceof TemplateError)) throw error;
      throw new OperatorFolderError(
        at(error.position?.file ?? entry),
        `A trial render failed: ${trialProblem(error, fields)}`,
        PASSING.has(error.code),
      );
    }
    // else its sections would be laid out for a page they do not print on
    if (bare || turnsSections !== true) continue;
    const missing = WAYS.map((way) => `ps-section-${way}`).find((marked) => !marks(html, marked));
    if (missing !== undefined) {
      throw new OperatorFolderError(
        at(entry),
        `Its turnsSections is true, but it does not give a section with an orientation the class ${missing}, in quotes.`,
      );
    }
  }
}
