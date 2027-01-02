// A render request to a PDF: the one path every interface takes, so the same request gives the
// same PDF from the command line, REST and MCP (PRODUCT.md). The request must have passed
// validateRequest; this resolves the locale, reads the data sets, renders the document from its
// template and prints it in the engine it is given, which checks the finished PDF. All of it runs
// as one job within one time limit (job.ts). The report's print budget (budget.ts) holds over all
// of it: the blocks count against it before the engine is touched, and the engine prints no more
// than its pages. What prints but looks poor is a warning (warnings.ts): the blocks collect them,
// and the render stops on them before it prints when its level says so.
import { BlockError, checkBlockLimits, type BlockLimits } from "./blocks/limits.ts";
import { DEFAULT_BRANDING, type Branding, type BrandingError } from "./branding.ts";
import { withCodeDocs } from "./codes/index.ts";
import type { TableParts } from "./blocks/context.ts";
import { printBudget, ReportTooLargeError, type PrintBudget } from "./budget.ts";
import { CHART_LIMITS, type ChartLimits } from "./charts/limits.ts";
import { DATA_LIMITS, type DataLimits } from "./data/limits.ts";
import { readDataSets, REQUEST_DATA_LIMITS, type RequestDataLimits } from "./data/sets.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "./diagram/limits.ts";
import type { MermaidRenderer } from "./diagram/renderer.ts";
import { JOB_LIMITS, runJob, type Job } from "./job.ts";
import { resolveLocale, type LocaleSettings } from "./locale/resolve.ts";
import { withNames } from "./problem-names.ts";
import type { PdfEngine } from "./pdf/pdf-engine.ts";
import type { Logo, RenderRequest, TokenDocument } from "./schema/types.ts";
import type { Catalogue } from "./templates/catalogue.ts";
import { checkDocument, renderDocument } from "./templates/document.ts";
import { TemplateError } from "./templates/limits.ts";
import { TEXT_LIMITS, type TextLimits } from "./text/limits.ts";
import type { OperatorFonts } from "./fonts/folder.ts";
import type { DesignFileError } from "./tokens/design-file.ts";
import { limitsWith } from "./util/limits.ts";
import { valueWarnings } from "./values/check.ts";
import type { BrokenEntry } from "./util/operator-folder.ts";
import { fillRequest } from "./values/fill.ts";
import { failOnOf, stopOnWarnings, type FailOn, type RenderWarning } from "./warnings.ts";

export interface RenderOptions {
  /** The engine that prints, such as createChromiumEngine(). The caller starts and closes it. */
  readonly engine: PdfEngine;
  /**
   * What draws the report's diagram blocks: the Chromium engine is one, so a caller passes the
   * engine here too. A report with a diagram block needs one.
   */
  readonly mermaid?: MermaidRenderer;
  /**
   * The content of the data sets the request names without content, by name: an upload, or a
   * file the command line was given.
   */
  readonly contents?: ReadonlyMap<string, Uint8Array>;
  /**
   * The templates a request picks from, by name: the built-in ones and the operator's own, as
   * loadSettings reads them from templates.dir. Default: the built-in templates.
   */
  readonly catalogue?: Catalogue;
  /** The operator's templates that cannot be used, as loadSettings finds them. */
  readonly brokenTemplates?: readonly BrokenEntry[];
  /** The template of a request that names none: the setting templates.default. Default `report`. */
  readonly defaultTemplate?: string;
  /**
   * The operator's design, as loadSettings reads it from design.file: its tokens print where the
   * request's design has none.
   */
  readonly design?: TokenDocument;
  /** The operator's fonts, as loadSettings reads them from fonts.dir: a design may name them. */
  readonly fonts?: OperatorFonts;
  /** Why the operator's design cannot be used: every render fails with it. */
  readonly brokenDesign?: DesignFileError;
  /**
   * The most milliseconds the whole render may take, in place of JOB_LIMITS.timeoutMs (60 s). The
   * operator sets it, never a caller: the server's setting limits.jobTimeoutMs.
   */
  readonly timeoutMs?: number;
  /**
   * Limits of the print budget in place of PRINT_BUDGET. The operator sets them, never a caller:
   * the server's settings limits.budget.*.
   */
  readonly budget?: Partial<PrintBudget>;
  /** Limits of each block in place of BLOCK_LIMITS, set by the operator as the budget is. */
  readonly blockLimits?: Partial<BlockLimits>;
  /** Limits of each data set in place of DATA_LIMITS: the settings limits.data.*. */
  readonly dataLimits?: Partial<DataLimits>;
  /**
   * Limits of all data sets of the request together in place of REQUEST_DATA_LIMITS: its `bytes`
   * and `cells` are the settings limits.data.totalBytes and limits.data.totalCells.
   */
  readonly requestDataLimits?: Partial<RequestDataLimits>;
  /** Limits of each text block in place of TEXT_LIMITS: the settings limits.text.*. */
  readonly textLimits?: Partial<TextLimits>;
  /** Limits of each diagram in place of DIAGRAM_LIMITS: the settings limits.diagram.*. */
  readonly diagramLimits?: Partial<DiagramLimits>;
  /** Limits of each chart in place of CHART_LIMITS: the settings limits.chart.*. */
  readonly chartLimits?: Partial<ChartLimits>;
  /**
   * The operator's locale defaults, the settings locale.*: each aspect the request leaves open
   * takes them before `en-US` and UTC (resolveLocale).
   */
  readonly locale?: LocaleSettings;
  /**
   * The operator's branding, from resolveBranding, in place of DEFAULT_BRANDING. The PDF names
   * its pdfProducer in its metadata. Its `logo` setting is a path, which the engine does not read:
   * the interface reads the file and gives it as `logo`.
   */
  readonly branding?: Branding;
  /**
   * The operator's logo, from brandingLogo (logo.ts): a cover that sends no logo of its own
   * shows it.
   */
  readonly logo?: Logo;
  /** Why the operator's logo cannot be used: a cover that sends none of its own fails with it. */
  readonly brokenLogo?: BrandingError;
  /**
   * Stops the render when it aborts, as its time limit does, and the render rejects with the
   * signal's reason: a REST job its caller cancels (#32).
   */
  readonly signal?: AbortSignal;
  /**
   * The level the render fails from, as the operator's setting render.failOn and a command's
   * option make it: `warning` stops it on any warning, before it prints. The request's own
   * `failOn` can only make it stricter (failOnOf). Default `critical`.
   */
  readonly failOn?: FailOn;
  /**
   * Whether a problem names the columns and the data set it is about, as the operator's setting
   * render.namesInProblems makes it (problem-names.ts). Default false: both can be customer data.
   */
  readonly namesInProblems?: boolean;
  /**
   * The names a problem names also without namesInProblems: those of the report on the server the
   * request names, which are the operator's (reports/stored.ts).
   */
  readonly operatorNames?: ReadonlySet<string>;
  /**
   * Gets the report's warnings once its blocks have rendered, before it prints: an empty list
   * when there are none. Not called when the render stops on them. Called again with the final list
   * when the parts of a table take the print over its pages, and the report prints without them.
   */
  readonly onWarnings?: (warnings: readonly RenderWarning[]) => void;
}

/**
 * What a check of a request takes: a render's options, without what prints. Its branding sets the
 * docs links.
 */
export type CheckOptions = Omit<RenderOptions, "engine" | "mermaid" | "onWarnings">;

/** The request's warnings as its blocks render, and the check of them against its level. */
function warningsOf(request: RenderRequest, options: CheckOptions) {
  const warnings: RenderWarning[] = [];
  const failOn = failOnOf(options.failOn ?? "critical", request.failOn);
  const branding = options.branding ?? DEFAULT_BRANDING;
  return {
    warn: (warning: RenderWarning) => warnings.push(warning),
    /** What drops the warnings after this moment, for blocks that render again. */
    mark: () => {
      const { length } = warnings;
      return () => (warnings.length = length);
    },
    /** The warnings with their docs links, or a RenderWarningsError when the render fails on them. */
    settle: (): readonly RenderWarning[] => {
      const linked = warnings.map((warning) => withCodeDocs(warning, branding));
      stopOnWarnings(failOn, linked);
      return linked;
    },
  };
}

/**
 * The limit of `error` when a table in parts can go over it and the same table as a whole may not:
 * the parts repeat cells, with their text, and rows. Undefined for any other error, which printing again cannot help.
 */
function partsLimit(error: unknown): string | undefined {
  if (error instanceof ReportTooLargeError) {
    const { setting } = error;
    const repeated = ["printedCells", "totalOtherTextBytes", "pages"].includes(setting);
    return repeated ? `limits.budget.${setting}` : undefined;
  }
  if (error instanceof BlockError) {
    const setting = error.met?.setting;
    return setting === "limits.block.outputBytes" ? setting : undefined;
  }
  const output = error instanceof TemplateError && error.code === "template-output";
  return output ? "the most HTML a template may make" : undefined;
}

/**
 * `attempt` with tables that may print in parts, and once more with every table as a whole when
 * their parts took the report over a limit: the parts are no reason to be over it. Both attempts
 * share the job's time limit. `again` runs before the second one.
 */
async function withParts<T>(
  attempt: (parts: TableParts) => Promise<T>,
  again: () => void,
): Promise<T> {
  const split = { some: false };
  const made = new Map<object, unknown>();
  const once = <T>(block: object, work: () => T): T => {
    if (!made.has(block)) made.set(block, work());
    return made.get(block) as T;
  };
  try {
    return await attempt({ printed: () => (split.some = true), once });
  } catch (error) {
    const over = partsLimit(error);
    if (!split.some || over === undefined) throw error;
    again();
    return attempt({ over, printed: () => undefined, once });
  }
}

/** `work`, whose error names its columns and data set when the options say so (problem-names.ts). */
async function naming<T>(request: RenderRequest, options: CheckOptions, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const { namesInProblems, operatorNames } = options;
    if (namesInProblems === true) withNames(error, request);
    else if (operatorNames !== undefined) withNames(error, request, operatorNames);
    throw error;
  }
}

/**
 * The limits of each step the options give, over their defaults, checked with the budget's and the
 * blocks' before any data is read: each a whole number of at least 1.
 */
function stepLimits(options: CheckOptions) {
  return {
    block: checkBlockLimits(options.blockLimits),
    data: limitsWith(DATA_LIMITS, options.dataLimits, { option: "dataLimits" }),
    dataTotal: limitsWith(REQUEST_DATA_LIMITS, options.requestDataLimits, {
      option: "requestDataLimits",
    }),
    text: limitsWith(TEXT_LIMITS, options.textLimits, { option: "textLimits" }),
    diagram: limitsWith(DIAGRAM_LIMITS, options.diagramLimits, { option: "diagramLimits" }),
    chart: limitsWith(CHART_LIMITS, options.chartLimits, { option: "chartLimits" }),
  };
}

/** What the operator offers a document: the templates, with the default one, the design and the fonts. */
const offeredOf = ({
  catalogue,
  brokenTemplates,
  defaultTemplate,
  design,
  fonts,
  branding = DEFAULT_BRANDING,
}: CheckOptions) => ({
  logoName: branding.name,
  ...(catalogue === undefined ? {} : { catalogue }),
  ...(brokenTemplates === undefined ? {} : { brokenTemplates }),
  ...(defaultTemplate === undefined ? {} : { defaultTemplate }),
  ...(design === undefined ? {} : { design }),
  ...(fonts === undefined ? {} : { fonts }),
});

type StepLimits = ReturnType<typeof stepLimits>;

/**
 * What renders of a request: its report with its named values filled in (values/fill.ts), and the
 * context of its blocks: its locale, its data sets read within the job, its limits.
 */
async function preparedOf(
  request: RenderRequest,
  options: CheckOptions,
  limits: StepLimits,
  { job, budget, warn }: { job: Job; budget: PrintBudget; warn: (warning: RenderWarning) => void },
) {
  if (options.brokenDesign !== undefined) throw options.brokenDesign;
  const locale = resolveLocale(request.locale, options.locale);
  // before the data is read: a text over its limit once filled fails at once
  const { request: filled, values } = fillRequest(request, locale, budget);
  for (const found of valueWarnings(request, options)) warn(found);
  const data = await job.step("data", () =>
    readDataSets(request.data, {
      timeZone: locale.timeZone,
      limits: limits.data,
      total: limits.dataTotal,
      warn,
      onServer: options.operatorNames !== undefined,
      ...(options.contents === undefined ? {} : { contents: options.contents }),
    }),
  );
  const context = {
    locale,
    data: (name: string) => data.get(name),
    limits: limits.block,
    textLimits: limits.text,
    chartLimits: limits.chart,
    warn,
    ...(values === undefined ? {} : { values }),
    ...(options.logo === undefined ? {} : { logo: options.logo }),
    ...(options.brokenLogo === undefined ? {} : { brokenLogo: options.brokenLogo }),
  };
  return { filled, context };
}

/**
 * The PDF of a render request that passed validation. Throws the engine's coded errors, such as a
 * FilledReportError, a DataError, a TemplateError, a BlockError or a TextLimitError with a path into the report, a
 * ReportTooLargeError or a PdfEngineError, and a JobTimeoutError naming the step that was running
 * when the time ran out; describeError (errors.ts) turns each into what a caller is told. The job's template worker and
 * browser context are ended before it rejects; the engine's shared browser stays. Throws a
 * RangeError, before it reads any data, for a budget limit that is no whole number of at least 0,
 * a limit of a block, a data set, a text block, a diagram or a chart that is no whole number of at
 * least 1, or a name that is neither.
 */
export async function renderPdf(
  request: RenderRequest,
  options: RenderOptions,
): Promise<Uint8Array> {
  const timeoutMs = options.timeoutMs ?? JOB_LIMITS.timeoutMs;
  const budget = printBudget(options.budget);
  // a wrong limit fails before any data is read
  const limits = stepLimits(options);
  const work = () =>
    runJob(
      async (job) => {
        const date = new Date();
        const warnings = warningsOf(request, options);
        const { filled, context } = await preparedOf(request, options, limits, {
          job,
          budget,
          warn: warnings.warn,
        });
        return withParts(async (parts) => {
          const document = { ...context, parts };
          const html = await renderDocument(filled, document, {
            job,
            budget,
            ...offeredOf(options),
            mermaid: options.mermaid,
            diagramLimits: limits.diagram,
          });
          options.onWarnings?.(warnings.settle());
          const title = filled.report.title;
          return job.step("print", (signal) => {
            const producer = (options.branding ?? DEFAULT_BRANDING).pdfProducer;
            const print = { date, signal, maxPages: budget.pages, producer };
            return options.engine.print(html, title === undefined ? print : { ...print, title });
          });
        }, warnings.mark());
      },
      { timeoutMs, signal: options.signal },
    );
  return naming(request, options, work);
}

/**
 * Checks a request that passed validation as renderPdf would render it, and prints nothing: it
 * reads the data sets and renders the blocks, charts included, within the same time limit
 * (checkDocument says what it leaves to the render). Gives the report's warnings. Throws what
 * renderPdf throws for those steps, a RenderWarningsError among them.
 */
export async function checkRender(
  request: RenderRequest,
  options: CheckOptions,
): Promise<readonly RenderWarning[]> {
  const budget = printBudget(options.budget);
  // a wrong limit fails before any data is read
  const limits = stepLimits(options);
  const work = () =>
    runJob(
      async (job) => {
        const warnings = warningsOf(request, options);
        const { filled, context } = await preparedOf(request, options, limits, {
          job,
          budget,
          warn: warnings.warn,
        });
        await withParts(
          (parts) =>
            checkDocument(
              filled,
              { ...context, parts },
              { job, budget, ...offeredOf(options), diagramLimits: limits.diagram },
            ),
          warnings.mark(),
        );
        return warnings.settle();
      },
      { timeoutMs: options.timeoutMs ?? JOB_LIMITS.timeoutMs, signal: options.signal },
    );
  return naming(request, options, work);
}
