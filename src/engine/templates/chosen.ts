// What a document prints with: the template its request names or the operator's default one, and the look
// it prints in (docs/concepts/templates.md#the-order-of-the-look).
import type { BlockContext } from "../blocks/context.ts";
import type { TokenDocument } from "../schema/types.ts";
import type { Warn } from "../warnings.ts";
import { builtinTemplates, DEFAULT_TEMPLATE } from "./builtin.ts";
import { findDefault, findTemplate, type Template } from "./catalogue.ts";
import type { DocumentInput, DocumentOptions } from "./document.ts";
import { logoError, logoOf, lookOver, type Look } from "./look.ts";
import { pageLinesCss, pageLineTexts } from "./page-lines.ts";
import type { TemplatePage } from "./page-room.ts";

/** What a document prints with: its template, and the look with the default template's under it. */
export interface Chosen {
  readonly template: Template;
  readonly look: Look | undefined;
}

/**
 * The template the input names, or the operator's default one, and the look it prints in: its own over
 * the one of the default template, which every report needs.
 */
export function chosenOf(
  { template: name }: DocumentInput,
  {
    catalogue = builtinTemplates(),
    brokenTemplates,
    defaultTemplate = DEFAULT_TEMPLATE,
  }: DocumentOptions,
): Chosen {
  // a catalogue made in code may have no default: a request that names a template needs none
  const needed = name === undefined || defaultTemplate !== DEFAULT_TEMPLATE;
  const usual = needed ? findDefault(catalogue, defaultTemplate, brokenTemplates) : undefined;
  const template = name === undefined ? usual : findTemplate(catalogue, name, brokenTemplates);
  if (template === undefined) throw new TypeError("A render without a name has a default.");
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
