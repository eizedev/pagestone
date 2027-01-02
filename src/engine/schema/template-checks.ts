// The checks of a design beyond its schema, as it prints over what lies below it, and those of a template
// sent with a request: the template it extends has to be on offer, and its design passes the rules for tokens
// and fonts of one in a template's folder (tokens/design-file.ts). No message holds a value of the request.
import { checkTokens } from "../tokens/check.ts";
import { fontIssues } from "../tokens/print-checks.ts";
import type { OperatorFonts } from "../fonts/folder.ts";
import { builtinTemplates } from "../templates/builtin.ts";
import { findTemplate } from "../templates/catalogue.ts";
import { chosenOf, type Offered } from "../templates/chosen.ts";
import { TemplateError } from "../templates/limits.ts";
import type { HintReader } from "../settings/raise.ts";
import type { SchemaError } from "./errors.ts";
import { LIMITS } from "./limits.ts";
import type { SentRequest, TokenDocument } from "./types.ts";

/** What a template sent with a request is checked against: the operator's templates and fonts. */
export interface SentTemplateOptions extends Offered {
  readonly fonts?: OperatorFonts;
}

/** The errors of `design`, over the design `below` checked before, each at its place under `at`, for `reader`. */
export const designErrors = (
  design: TokenDocument,
  below: TokenDocument | undefined,
  at = "",
  reader: HintReader = "operator",
): SchemaError[] =>
  checkTokens(design.tokens, LIMITS.tokens, below?.tokens, reader).map(
    ({ path, code, message, hint }) => ({
      path: [`${at}/tokens`, ...path].join("/"),
      schemaPath: "",
      code,
      message: `${message}.`,
      hint,
    }),
  );

/** Why `work` refuses a template, or undefined. */
function refusal(work: () => unknown): TemplateError | undefined {
  try {
    work();
    return undefined;
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
}

/**
 * The errors of the template `request` sends as content. A request that names its report is checked
 * twice: as sent, for the template it extends, then with the report (`onServer`), for the design over
 * the template the report names.
 */
export function sentTemplateErrors(
  { template, report }: Pick<SentRequest, "template" | "report">,
  options: SentTemplateOptions & { readonly onServer?: boolean },
): SchemaError[] {
  if (template === undefined || typeof template === "string") return [];
  const { extends: base, design } = template;
  const { catalogue = builtinTemplates(), brokenTemplates } = options;
  const wrong =
    base === undefined ? undefined : refusal(() => findTemplate(catalogue, base, brokenTemplates));
  if (wrong !== undefined) {
    // then it is the report that names it: the render says so, as without a sent template
    if (options.onServer) return [];
    const { code, message } = wrong;
    const hint = "Extend a template on offer, or leave out `extends`.";
    return [{ path: "/template/extends", schemaPath: "", code, message, hint }];
  }
  // a default template that cannot be used refuses every print, whatever it sends: the render says so
  if (design === undefined || typeof report === "string") return [];
  if (refusal(() => chosenOf({}, options)) !== undefined) return [];
  const below = chosenOf({ template: base }, options).look?.design;
  const at = "/template/design";
  const errors = designErrors(design, below, at, "caller");
  if (errors.length > 0) return errors;
  // the broken files of fonts.dir are for the operator to know
  const fonts = { files: options.fonts ?? {}, broken: [] };
  return fontIssues(design, below, fonts, "caller").map((issue) => ({
    ...issue,
    path: `${at}${issue.path}`,
    schemaPath: "",
  }));
}
