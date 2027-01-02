// The look of a template: what it sets besides its layout. A template's look lies over the one of the
// template it extends, and that of the operator's default template lies under both, value by value
// (docs/concepts/templates.md#the-order-of-the-look).
import type { TokenDocument } from "../schema/types.ts";
import { layered } from "../tokens/layers.ts";
import type { TemplatePicture } from "./pictures.ts";

/** What a template adds to the top or the foot of every page but a cover. */
export interface PageLine {
  /** Whether the template's logo stands there. */
  readonly logo?: boolean;
  /** One line of text; "" takes away the one of the template below. */
  readonly text?: string;
}

export interface Look {
  /** Its design tokens, over those of the default design. */
  readonly design?: TokenDocument;
  /** The logo of a cover that has none of its own, and of the page lines that ask for it. */
  readonly logo?: TemplatePicture;
  readonly header?: PageLine;
  readonly footer?: PageLine;
}

/** The look `over` with the values of `under` where it has none. */
export function lookOver(under: Look | undefined, over: Look | undefined): Look | undefined {
  if (under === undefined || over === undefined || under === over) return over ?? under;
  const design = layered(under.design, over.design);
  return Object.freeze({
    ...under,
    ...over,
    ...(design !== undefined && { design }),
    ...(under.header !== undefined && { header: { ...under.header, ...over.header } }),
    ...(under.footer !== undefined && { footer: { ...under.footer, ...over.footer } }),
  });
}
