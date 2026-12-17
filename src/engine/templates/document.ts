// A report's HTML document: each block rendered to an HTML fragment (blocks/render.ts), then
// placed by the template the request picks, with the bundled fonts, the design tokens and the
// blocks' stylesheet as CSS. The fragments are safe by construction where they are made; a
// template places them with `raw` and never as template source.
import { readFileSync } from "node:fs";
import type { BlockContext } from "../blocks/context.ts";
import { checkBlockLimits } from "../blocks/limits.ts";
import { blockStylesheet, countBlock, inBlock, renderBlockInTurns } from "../blocks/render.ts";
import { budgetCounter, printBudget, type BudgetCounter, type PrintBudget } from "../budget.ts";
import { fontStylesheet, symbolStylesheet } from "../fonts/embed.ts";
import { untimedJob, type Job } from "../job.ts";
import type { Report, TokenDocument } from "../schema/types.ts";
import { tokensToCss } from "../tokens/css.ts";
import { builtinTemplates, DEFAULT_TEMPLATE } from "./builtin.ts";
import { findTemplate, type Catalogue, type TemplateField } from "./catalogue.ts";
import { runTemplate, templateError } from "./host.ts";
import { TEMPLATE_LIMITS, type TemplateLimits } from "./limits.ts";
import { pageRoom } from "./page-room.ts";

/** What a document is made of: the parts of a render request that passed validation. */
export interface DocumentInput {
  readonly report: Report;
  /** The template's name. Default "report". */
  readonly template?: string | undefined;
  /** A design whose tokens take the place of the default design's. */
  readonly tokens?: TokenDocument | undefined;
}

export interface DocumentOptions {
  /** The templates to pick from. Default: the built-in templates. */
  readonly catalogue?: Catalogue;
  /** Limits to use instead of the defaults in TEMPLATE_LIMITS. */
  readonly limits?: Partial<TemplateLimits>;
  /** Limits of the report's print budget to use instead of the defaults in PRINT_BUDGET. */
  readonly budget?: Partial<PrintBudget>;
  /**
   * The job the render is a step of (job.ts): the blocks and the template render as its steps,
   * within its time limit, and the template's worker ends when the job's signal aborts.
   */
  readonly job?: Job;
}

let defaultCss: string | undefined;

/**
 * The CSS a template places first: the fonts, the default and the request's design, the blocks.
 * The symbol font comes along only when `text`, what the document prints, or the template's own
 * `files` need it.
 */
function stylesheet(
  tokens: TokenDocument | undefined,
  text: string,
  files: Readonly<Record<string, string>>,
): string {
  defaultCss ??= readFileSync(new URL("../tokens/generated/default.css", import.meta.url), "utf8");
  const design = tokens === undefined ? "" : tokensToCss(tokens.tokens);
  const symbols = symbolStylesheet(text, Object.values(files));
  return [fontStylesheet(), symbols, defaultCss, design, blockStylesheet()].join("\n");
}

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

/** A section as the template gets it: its title and its blocks as HTML. */
interface Section {
  readonly title?: string;
  readonly blocks: readonly string[];
}

/** What a document prints as text: its title and its sections, their markup included. */
const printedText = (title: string | undefined, sections: readonly Section[]) =>
  [title ?? "", ...sections.flatMap((section) => [section.title ?? "", ...section.blocks])].join(
    "\n",
  );

/** The next turn of the event loop, where timers, such as the job's deadline, and other work run. */
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * The blocks of the report as HTML, section by section, counted against one print budget: first
 * what each places as a whole, before any renders, then what each prints as it renders. A block
 * renders on the main thread and cannot be stopped while it does; between blocks the event loop
 * runs, so the job's deadline fires and `signal` stops the render at the next block, and a server
 * serves other work meanwhile. docs/concepts/index.md gives the time one block takes.
 */
async function renderSections(
  report: Report,
  context: BlockContext,
  budget: BudgetCounter,
  signal: AbortSignal,
) {
  const place = (index: number, at: number) => `/sections/${String(index)}/blocks/${String(at)}`;
  report.sections.forEach(({ blocks }, index) => {
    blocks.forEach((block, at) => {
      inBlock(place(index, at), () => {
        countBlock(block, budget);
      });
    });
  });
  const counted = { ...context, budget };
  const turn = async () => {
    await nextTurn();
    signal.throwIfAborted();
  };
  const sections: Section[] = [];
  for (const [index, { title, blocks }] of report.sections.entries()) {
    const html: string[] = [];
    for (const [at, block] of blocks.entries()) {
      html.push(await inBlock(place(index, at), () => renderBlockInTurns(block, counted, turn)));
    }
    sections.push(title === undefined ? { blocks: html } : { title, blocks: html });
  }
  return sections;
}

/**
 * The HTML document of a report, from the template the input names, with every block rendered in
 * `context`. Throws a TemplateError when the template is unknown, its contract is not met, or the
 * render fails or meets a limit, the error of a block that cannot be rendered: a BlockError or a
 * TextLimitError with a path into the report, such as `/sections/0/blocks/2/limit`, and a
 * ReportTooLargeError when the blocks together are over the print budget (budget.ts), with the
 * place of the block that went over it. Throws a RangeError for a budget limit or a block limit
 * that printBudget or checkBlockLimits refuses.
 */
export async function renderDocument(
  input: DocumentInput,
  context: BlockContext,
  options: DocumentOptions = {},
): Promise<string> {
  const templateLimits: TemplateLimits = { ...TEMPLATE_LIMITS, ...options.limits };
  const template = findTemplate(
    options.catalogue ?? builtinTemplates(),
    input.template ?? DEFAULT_TEMPLATE,
  );
  const job = options.job ?? untimedJob();
  const page = template.page && pageRoom(input.tokens, template.page);
  const budget = budgetCounter(printBudget(options.budget), page);
  // the blocks render only for a template that places them
  const placesBlocks = Object.hasOwn(template.fields, "sections");
  // the template's page may hold more than the defaults; a limit the operator set wins
  const limits = { ...template.blockLimits, ...checkBlockLimits(context.limits) };
  const sections = await job.step("blocks", (signal) =>
    placesBlocks ? renderSections(input.report, { ...context, limits }, budget, signal) : [],
  );
  const offered: Record<TemplateField, unknown> = {
    title: input.report.title,
    lang: context.locale.language,
    sections,
    stylesheet: stylesheet(input.tokens, printedText(input.report.title, sections), template.files),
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
  const given = sections.reduce(
    (sum, section) => sum + section.blocks.reduce((total, block) => total + bytes(block), 0),
    0,
  );
  if ("sections" in data && given > templateLimits.outputBytes)
    throw templateError("template-output");
  return job.step("template", (signal) =>
    runTemplate(
      { files: template.files, entry: template.entry, data, limits: templateLimits },
      { signal },
    ),
  );
}
