// A report's HTML document: each block rendered to an HTML fragment (blocks/render.ts), then
// placed by the template the request picks, with the bundled fonts, the design tokens and the
// blocks' stylesheet as CSS. The fragments are safe by construction where they are made; a
// template places them with `raw` and never as template source.
import { readFileSync } from "node:fs";
import type { BlockContext } from "../blocks/context.ts";
import type { ChartPlacement } from "../blocks/chart.ts";
import { checkBlockLimits } from "../blocks/limits.ts";
import {
  blockPlace,
  blockStylesheet,
  countReport,
  inBlock,
  renderBlockInTurns,
  warnedAt,
} from "../blocks/render.ts";
import { chartDesign, type ChartDesign } from "../charts/theme.ts";
import { renderPagebreak } from "../blocks/page.ts";
import type { DiagramLimits } from "../diagram/limits.ts";
import { diagramTheme } from "../diagram/theme.ts";
import type { MermaidRenderer } from "../diagram/renderer.ts";
import { budgetCounter, printBudget, type PrintBudget } from "../budget.ts";
import {
  fontNeeds,
  fontStylesheet,
  ownStylesheet,
  symbolStylesheet,
  type FontNeeds,
} from "../fonts/embed.ts";
import type { OperatorFonts } from "../fonts/folder.ts";
import { ENGINE_ID_PREFIX } from "../html/html.ts";
import { untimedJob, type Job } from "../job.ts";
import type { DiagramBlock, Report, TokenDocument } from "../schema/types.ts";
import { tokensToCss } from "../tokens/css.ts";
import { resolveTokens } from "../tokens/dtcg.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";
import { warning } from "../warnings.ts";
import type { Catalogue, Template, TemplateField } from "./catalogue.ts";
import { chosenOf, linesOf, sourcesOf, withLogo, type Chosen } from "./chosen.ts";
import { inDesign } from "./design.ts";
import { diagramsOf, drawDiagrams } from "./diagrams.ts";
import { jobOf, runTemplate, templateError } from "./host.ts";
import { TEMPLATE_LIMITS, type TemplateLimits } from "./limits.ts";
import { logoOf } from "./look.ts";
import { LOGO_PICTURE } from "./page-lines.ts";
import type { TemplatePage } from "./page-room.ts";
import { markPictures } from "./pictures.ts";
import {
  breaksTwice,
  prints,
  sectionContexts,
  turnedSections,
  turnedStylesheet,
} from "./section-page.ts";

/** What a document is made of: the parts of a render request that passed validation. */
export interface DocumentInput {
  readonly report: Report;
  /** The template's name. Default: the operator's default template. */
  readonly template?: string | undefined;
}

export interface DocumentOptions {
  /** The templates to pick from. Default: the built-in templates. */
  readonly catalogue?: Catalogue;
  /** The operator's templates that have a problem: a request that names one is told so. */
  readonly brokenTemplates?: readonly BrokenEntry[];
  /** The template of a report that names none. Default `report`. */
  readonly defaultTemplate?: string;
  /** The alternative text of the template's logo on a cover: the branding's name. Default none. */
  readonly logoName?: string;
  /** The operator's fonts, which a design may name as it names the bundled ones. */
  readonly fonts?: OperatorFonts;
  /** Limits to use instead of the defaults in TEMPLATE_LIMITS. */
  readonly limits?: Partial<TemplateLimits>;
  /** Limits of each diagram to use instead of the defaults in DIAGRAM_LIMITS. */
  readonly diagramLimits?: Partial<DiagramLimits> | undefined;
  /** Limits of the report's print budget to use instead of the defaults in PRINT_BUDGET. */
  readonly budget?: Partial<PrintBudget>;
  /**
   * The job the render is a step of (job.ts): the blocks and the template render as its steps,
   * within its time limit, and the template's worker ends when the job's signal aborts.
   */
  readonly job?: Job;
  /**
   * What draws the report's diagram blocks, such as the Chromium engine. A report with a diagram
   * block needs one.
   */
  readonly mermaid?: MermaidRenderer | undefined;
}

let defaultCss: string | undefined;

/** What colours the headings (blocks.css) in the design `tokens`: nothing unless it sets their colour. */
const headings = (tokens: TokenDocument) =>
  resolveTokens(tokens.tokens).some(({ path }) => path.join(".") === "color.text.heading")
    ? ":root { --ps-heading-set: var(--ps-color-text-heading); --ps-quiet-cell: initial; }\n"
    : "";

/**
 * The CSS a template places first: the fonts, the default design and `tokens` over it, the blocks.
 * The operator's fonts come along as far as the document prints in them, the symbol font only when it
 * `needs` it, the turned page only for a section
 * that prints on it.
 */
function stylesheet(
  tokens: TokenDocument | undefined,
  needs: FontNeeds,
  chosen: Chosen,
  {
    title,
    sections,
  }: { readonly title: string | undefined; readonly sections: readonly Section[] },
): string {
  defaultCss ??= readFileSync(new URL("../tokens/generated/default.css", import.meta.url), "utf8");
  const design = tokens === undefined ? "" : tokensToCss(tokens.tokens) + headings(tokens);
  const symbols = symbolStylesheet(needs);
  // the template turns sections to the one way its own page does not lie
  const orientation = sections.find((section) => section.orientation !== undefined)?.orientation;
  const turned =
    orientation === undefined
      ? ""
      : turnedStylesheet(chosen.template.page ?? "portrait", orientation);
  const own = ownStylesheet(printedText(title, sections), sourcesOf(chosen));
  const fonts = [fontStylesheet(), own, symbols];
  return [...fonts, defaultCss, design, blockStylesheet(), turned].join("\n");
}

/**
 * What the document needs of the fonts: what it prints, `title` and `sections`, and the template's
 * own files. Warns when it prints characters no bundled font has; the warning gives how many, never
 * which, since a warning holds nothing of the data (warnings.ts), and no path, since the
 * characters may also come from the template.
 */
function fontsOf(
  title: string | undefined,
  sections: readonly Section[],
  chosen: Chosen,
  context: BlockContext,
): FontNeeds {
  const needs = fontNeeds(printedText(title, sections), sourcesOf(chosen));
  if (needs.missing > 0) {
    const count = needs.missing;
    const characters = count === 1 ? "a character" : `${String(count)} different characters`;
    context.warn?.(
      warning(
        "text-glyph-missing",
        `The report or its template prints ${characters} that no bundled font has.`,
      ),
    );
  }
  return needs;
}

const bytes = (text: string) => Buffer.byteLength(text, "utf8");

/** A section as the template gets it: its title, its orientation and its blocks as HTML. */
interface Section {
  readonly title?: string;
  /** Which way its pages lie, where that is not the template's page. */
  readonly orientation?: TemplatePage;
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
 * The fields of the template's contract, and nothing else, from what the render offers. Throws a
 * TemplateError "template-contract" for a required field the render does not offer.
 */
function contractData(
  fields: Template["fields"],
  offered: Record<TemplateField, unknown>,
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [field, need] of Object.entries(fields)) {
    // a catalogue built by hand may name any field: only the offered ones count
    const value = Object.hasOwn(offered, field) ? offered[field as TemplateField] : undefined;
    if (value === undefined && need === "required") throw templateError("template-contract");
    if (value !== undefined) data[field] = value;
  }
  return data;
}

/**
 * Every chart of the document takes the design `tokens`, built once the first chart needs it,
 * and an id in the order charts render.
 */
function chartPlacement(tokens: TokenDocument | undefined): ChartPlacement {
  let charts = 0;
  let design: ChartDesign | undefined;
  return {
    get design() {
      design ??= chartDesign(tokens?.tokens);
      return design;
    },
    nextId: () => `${ENGINE_ID_PREFIX}chart-${String((charts += 1))}`,
  };
}

/**
 * Whether the section at `index` ends with a page break that the report's `newPagePerSection` asks
 * for: a page break block at its end, so the next section's title starts the page in any template.
 * Only a section that prints, with one that prints after it, needs one; and a section that ends
 * with a page break or a cover, which stands on its own page, has one already: a second would
 * print an empty page.
 */
function breaksAfter(report: Report, index: number): boolean {
  const section = report.sections[index];
  if (report.newPagePerSection !== true || section === undefined || !prints(section)) return false;
  if (!report.sections.slice(index + 1).some(prints)) return false;
  const last = section.blocks.at(-1)?.type;
  return last !== "pagebreak" && last !== "cover";
}

/**
 * The blocks of the report as HTML, section by section, each counting what it prints; countReport
 * has counted what each places as a whole. `contextOf` gives what the blocks of a section need to
 * know, such as the room on its page. A block renders on the main thread and cannot be stopped while
 * it does; between blocks the event loop runs, so the job's deadline fires and `signal` stops the
 * render at the next block, and a server serves other work meanwhile.
 * docs/concepts/index.md gives the time one block takes.
 * A template places the fragments it gets, so they are over its limit once they pass `most` bytes
 * together: the render ends there, before the rest of them fill the memory.
 */
async function renderSections(
  report: Report,
  contextOf: (section: number) => BlockContext,
  turned: readonly (TemplatePage | undefined)[],
  most: number,
  signal: AbortSignal,
) {
  const turn = async () => {
    await nextTurn();
    signal.throwIfAborted();
  };
  const sections: Section[] = [];
  let made = 0;
  for (const [index, { title, blocks }] of report.sections.entries()) {
    const html: string[] = [];
    const context = contextOf(index);
    const twice = breaksTwice(report, turned, index);
    for (const [at, block] of blocks.entries()) {
      if (at === 0 && twice) continue;
      const place = blockPlace(index, at);
      // a warning names its place in the request, as a caller's error does (errors.ts)
      const placed = warnedAt(context, `/report${place}`);
      const fragment = await inBlock(place, () => renderBlockInTurns(block, placed, turn));
      made += bytes(fragment);
      if (made > most) throw templateError("template-output");
      html.push(fragment);
    }
    if (breaksAfter(report, index)) html.push(renderPagebreak().text);
    const orientation = turned[index];
    sections.push({
      ...(title === undefined ? {} : { title }),
      ...(orientation === undefined ? {} : { orientation }),
      blocks: html,
    });
  }
  return sections;
}

/** A report's blocks as its template gets them. */
interface Rendered {
  readonly sections: Section[];
  readonly job: Job;
}

/**
 * Every block rendered in `context` and in the design `tokens`, for a `template` that places them.
 * `draw` false leaves each diagram empty instead of drawing it in the browser: a check that prints
 * nothing. Throws what renderDocument throws for the template and the blocks.
 */
async function sectionsOf(
  input: DocumentInput,
  template: Template,
  tokens: TokenDocument | undefined,
  context: BlockContext,
  options: DocumentOptions,
  draw: boolean,
): Promise<Rendered> {
  const job = options.job ?? untimedJob();
  const budget = budgetCounter(printBudget(options.budget));
  // the blocks render only for a template that places them
  if (!Object.hasOwn(template.fields, "sections")) return { sections: [], job };
  const own = checkBlockLimits(context.limits);
  // what each block places is counted first, so a report with too many diagrams draws none
  countReport(input.report, budget, context);
  const diagrams = diagramsOf(input.report);
  // the design is checked for the diagrams also in a check, which draws none
  const theme = diagrams.length === 0 ? undefined : diagramTheme(tokens?.tokens);
  const drawn = draw
    ? await job.step("diagrams", (signal) =>
        drawDiagrams(
          diagrams,
          options.mermaid,
          { budget, theme, limits: options.diagramLimits, warn: context.warn },
          signal,
        ),
      )
    : undefined;
  const diagram = (block: DiagramBlock) => (drawn === undefined ? "" : drawn.get(block));
  const charts = chartPlacement(tokens);
  const turned = turnedSections(input.report, template, tokens, context.warn);
  const contextOf = sectionContexts(
    { ...context, limits: own, budget, diagram, charts },
    template,
    tokens,
    turned,
  );
  const most = options.limits?.outputBytes ?? TEMPLATE_LIMITS.outputBytes;
  const sections = await job.step("blocks", (signal) =>
    renderSections(input.report, contextOf, turned, most, signal),
  );
  return { sections, job };
}

/**
 * Checks a report as renderDocument renders it, and prints nothing: the template it names, the
 * blocks with their data, charts drawn as SVG and the print budget. A diagram is not drawn, so its
 * Mermaid source and its size are left to the render, as is the template's own run, and so is a
 * diagram's text in the warning about characters no bundled font has. Throws what
 * renderDocument throws for those checks.
 */
export async function checkDocument(
  input: DocumentInput,
  context: BlockContext,
  options: DocumentOptions = {},
): Promise<void> {
  const chosen = chosenOf(input, options);
  const { template, look } = chosen;
  const inLook = withLogo(context, chosen, options.logoName ?? "");
  await inDesign(input, look, inLook, options, async (tokens) => {
    const { sections } = await sectionsOf(input, template, tokens, inLook, options, false);
    fontsOf(input.report.title, sections, chosen, inLook);
    linesOf(chosen, tokens, input.report.title, sections, inLook.warn);
  });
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
  const chosen = chosenOf(input, options);
  const inLook = withLogo(context, chosen, options.logoName ?? "");
  return inDesign(input, chosen.look, inLook, options, (tokens) =>
    documentOf(input, chosen, tokens, inLook, options),
  );
}

/** The HTML document of renderDocument in the design `tokens`. */
async function documentOf(
  input: DocumentInput,
  chosen: Chosen,
  tokens: TokenDocument | undefined,
  context: BlockContext,
  options: DocumentOptions,
): Promise<string> {
  const { template, look } = chosen;
  const logo = logoOf(look);
  const templateLimits: TemplateLimits = { ...TEMPLATE_LIMITS, ...options.limits };
  const { sections, job } = await sectionsOf(input, template, tokens, context, options, true);
  const { title } = input.report;
  const offered: Record<TemplateField, unknown> = {
    title,
    lang: context.locale.language,
    sections,
    stylesheet: stylesheet(tokens, fontsOf(title, sections, chosen, context), chosen, {
      title,
      sections,
    }),
  };
  const data = contractData(template.fields, offered);
  const css = linesOf(chosen, tokens, title, sections, context.warn);
  const { marks, place } = markPictures({
    ...template.pictures,
    ...(logo !== undefined && { [LOGO_PICTURE]: logo }),
  });
  const html = await job.step("template", (signal) =>
    runTemplate({ ...jobOf(template, marks), css, data, limits: templateLimits }, { signal }),
  );
  const placed = place(html, templateLimits.outputBytes);
  if (placed === undefined) throw templateError("template-output");
  return placed;
}
