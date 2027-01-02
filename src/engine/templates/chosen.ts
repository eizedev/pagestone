// What a document prints with: the template its request names or the operator's default one, and the look
// it prints in (docs/concepts/templates.md#the-order-of-the-look).
import type { BlockContext } from "../blocks/context.ts";
import type { SentTemplate, TokenDocument } from "../schema/types.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";
import type { Warn } from "../warnings.ts";
import { builtinTemplates, DEFAULT_TEMPLATE } from "./builtin.ts";
import { findDefault, findTemplate, type Catalogue, type Template } from "./catalogue.ts";
import type { DocumentInput } from "./document.ts";
import { logoError, logoOf, lookOver, type Look } from "./look.ts";
import { pageLinesCss, pageLineTexts } from "./page-lines.ts";
import type { TemplatePage } from "./page-room.ts";

/** The templates an operator offers a document. */
export interface Offered {
  /** The templates to pick from. Default: the built-in templates. */
  readonly catalogue?: Catalogue;
  /** The operator's templates that have a problem: a request that names one is told so. */
  readonly brokenTemplates?: readonly BrokenEntry[];
  /** The template of a report that names none. Default `report`. */
  readonly defaultTemplate?: string;
}

/** What a document prints with: its template, and the look with the default template's under it. */
export interface Chosen {
  readonly template: Template;
  readonly look: Look | undefined;
}

/**
 * The template the request sends as content, over `base`. It is made for this document alone and joins
 * no catalogue.
 */
function sentOver(base: Template, { design }: SentTemplate): Template {
  if (design === undefined) return base;
  return { ...base, look: lookOver(base.look, { design }) ?? { design }, base };
}

/**
 * The template the input names or sends, or the operator's default one, and the look it prints in: its
 * own over the one of the default template, which every report needs. What is sent lies over the
 * template it extends, or else over the one that would print without it.
 */
export function chosenOf(
  { template: asked }: Pick<DocumentInput, "template">,
  { catalogue = builtinTemplates(), brokenTemplates, defaultTemplate = DEFAULT_TEMPLATE }: Offered,
): Chosen {
  const name = typeof asked === "object" ? asked.extends : asked;
  // a catalogue made in code may have no default: a request that names a template needs none
  const needed = name === undefined || defaultTemplate !== DEFAULT_TEMPLATE;
  const usual = needed ? findDefault(catalogue, defaultTemplate, brokenTemplates) : undefined;
  const base = name === undefined ? usual : findTemplate(catalogue, name, brokenTemplates);
  if (base === undefined) throw new TypeError("A render without a name has a default.");
  const template = typeof asked === "object" ? sentOver(base, asked) : base;
  return { template, look: lookOver(usual?.look, template.look) };
}

/** `context` with the logo of the look, which a cover without one shows, or why it cannot be used. */
export function withLogo(context: BlockContext, { look }: Chosen, name: string): BlockContext {
  const [logo, brokenLogo] = [logoOf(look), logoError(look)];
  return {
    ...context,
    ...(logo !== undefined && { logo: { ...logo, alt: name } }),
    ...(brokenLogo !== undefined && { brokenLogo }),
  };
}

/** The text of every file the document may print from, and of the look's header and footer. */
export const sourcesOf = ({ template: { files, styles = {} }, look }: Chosen) => [
  ...Object.values(files),
  ...Object.values(styles),
  ...pageLineTexts(look),
];

/** The CSS of the look's header and footer, as they fit on the pages of `sections`. */
export const linesOf = (
  { look, template: { page } }: Chosen,
  tokens: TokenDocument | undefined,
  title: string | undefined,
  sections: readonly { readonly orientation?: TemplatePage }[],
  warn: Warn | undefined,
) => {
  const turned = sections.some(({ orientation }) => orientation !== undefined);
  return pageLinesCss(look, tokens, { title, page, turned }, warn);
};
