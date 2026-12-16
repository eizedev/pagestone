// A report's HTML document: the blocks, already rendered to HTML fragments, placed by the template
// the request picks, with the bundled fonts and the design tokens as CSS. The fragments are safe by
// construction where they are made (the blocks of #14, the text blocks); a template places them
// with `raw` and never as template source.
import { readFileSync } from "node:fs";
import { fontStylesheet } from "../fonts/embed.ts";
import type { TokenDocument } from "../schema/types.ts";
import { tokensToCss } from "../tokens/css.ts";
import { builtinTemplates, DEFAULT_TEMPLATE } from "./builtin.ts";
import { findTemplate, type Catalogue, type TemplateField } from "./catalogue.ts";
import { runTemplate, templateError } from "./host.ts";
import { TEMPLATE_LIMITS, type TemplateLimits } from "./limits.ts";

/** A section of a report, with its blocks as HTML fragments. */
export interface RenderedSection {
  readonly title?: string;
  readonly blocks: readonly string[];
}

/** What a template places: the report's parts, rendered, and the design they print in. */
export interface DocumentInput {
  /** The template's name. Default "report". */
  readonly template?: string | undefined;
  readonly title?: string | undefined;
  readonly sections: readonly RenderedSection[];
  /** A design that passed validation; its tokens override the default design's. */
  readonly tokens?: TokenDocument | undefined;
}

export interface DocumentOptions {
  /** The templates to pick from. Default: the built-in templates. */
  readonly catalogue?: Catalogue;
  /** Limits to use instead of the defaults in TEMPLATE_LIMITS. */
  readonly limits?: Partial<TemplateLimits>;
  /** Ends the render when it aborts (the whole-render timeout of #28). */
  readonly signal?: AbortSignal;
}

let defaultCss: string | undefined;

/** The CSS a template places first: the fonts, the default design and the request's design. */
function stylesheet(tokens: TokenDocument | undefined): string {
  defaultCss ??= readFileSync(new URL("../tokens/generated/default.css", import.meta.url), "utf8");
  const design = tokens === undefined ? "" : tokensToCss(tokens.tokens);
  return [fontStylesheet(), defaultCss, design].join("\n");
}

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

/**
 * The HTML document of a report, from the template the input names. Throws a TemplateError when
 * the template is unknown, its contract is not met, or the render fails or meets a limit.
 */
export async function renderDocument(
  input: DocumentInput,
  options: DocumentOptions = {},
): Promise<string> {
  const limits: TemplateLimits = { ...TEMPLATE_LIMITS, ...options.limits };
  const template = findTemplate(
    options.catalogue ?? builtinTemplates(),
    input.template ?? DEFAULT_TEMPLATE,
  );
  const offered: Record<TemplateField, unknown> = {
    title: input.title,
    sections: input.sections.map(({ title, blocks }) =>
      title === undefined ? { blocks: [...blocks] } : { title, blocks: [...blocks] },
    ),
    stylesheet: stylesheet(input.tokens),
  };
  // the template gets the fields of its contract and nothing else
  const data: Record<string, unknown> = {};
  for (const [field, need] of Object.entries(template.fields)) {
    // a catalogue built by hand may name any field: only the offered ones count
    const value = Object.hasOwn(offered, field) ? offered[field as TemplateField] : undefined;
    if (value === undefined && need === "required") throw templateError("template-contract");
    if (value !== undefined) data[field] = value;
  }
  // a template places the fragments it gets: when they alone are past the cap, no worker starts
  const given = input.sections.reduce(
    (sum, section) => sum + section.blocks.reduce((total, block) => total + bytes(block), 0),
    0,
  );
  if ("sections" in data && given > limits.outputBytes) throw templateError("template-output");
  return runTemplate(
    { files: template.files, entry: template.entry, data, limits },
    { signal: options.signal },
  );
}
