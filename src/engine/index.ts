// The engine: data, a report schema and design tokens in, a PDF out. It imports nothing from
// cli, server or mcp, so each of them can use it alone (eslint.config.js checks it).

// the operator's branding: the name, links and texts people see in place of Pagestone's
export {
  BRANDING_LIMITS,
  BrandingError,
  BrandingFileError,
  COMMAND,
  DEFAULT_BRANDING,
  docsLink,
  renamed,
  resolveBranding,
  type Branding,
  type BrandingSetting,
  type BrandingSettings,
} from "./branding.ts";
export { brandingLogo, readBrandingLogo } from "./logo.ts";
export { DesignFileError } from "./tokens/design-file.ts";
// text from outside the code, checked before it reaches a terminal or a PDF
export { UNPRINTABLE } from "./util/printable.ts";
// the default design tokens as CSS text, for code that draws without CSS (charts, SVG)
export { tokens } from "./tokens/generated/default.ts";
// the JSON Schemas with an $id from a base URL, and the validation of what a caller sends
export { buildDescriptionSchema, buildSchemas, DEFAULT_SCHEMA_BASE } from "./schema/schemas.ts";
export {
  validateReport,
  validateRequest,
  validateTokens,
  validateWith,
} from "./schema/validate.ts";
export { unreadableText, type Envelope } from "./schema/text-scan.ts";
export { LIMITS as SCHEMA_LIMITS } from "./schema/limits.ts";
export { notJson, type SyntaxFault } from "./schema/syntax.ts";
export {
  checkedRequest,
  parseDocument,
  parseRequest,
  type InvalidRequest,
  type ParsedRequest,
  type RequestFault,
} from "./schema/parse.ts";
export { isPlainObject } from "./util/plain-object.ts";
export type { ValidateOptions } from "./schema/data-checks.ts";
export { namesSuffix } from "./problem-names.ts";
export type { SchemaError } from "./schema/errors.ts";
export type { Validation } from "./schema/validate.ts";
export type {
  AddressBlock,
  Block,
  ChartBlock,
  ColumnsBlock,
  ContentBlock,
  CoverBlock,
  DataSet,
  HeadingBlock,
  ImageBlock,
  KeyValueBlock,
  KeyValuePair,
  KpiBlock,
  LineItem,
  LineItemsBlock,
  PagebreakBlock,
  Logo,
  PivotBlock,
  Report,
  RenderRequest,
  Section,
  SvgBlock,
  TableBlock,
  TableColumn,
  TokenDocument,
} from "./schema/types.ts";

// the blocks of a report as HTML fragments for a template, and the stylesheet of their classes
export { blockStylesheet, renderBlock } from "./blocks/render.ts";
export type { BlockContext } from "./blocks/context.ts";
export {
  BLOCK_LIMITS,
  BlockError,
  type BlockErrorCode,
  type BlockLimits,
} from "./blocks/limits.ts";
export { PivotViewError, type ViewIssue } from "./blocks/pivot/view.ts";

// a text block, Markdown or an HTML fragment, as sanitised HTML for a template
export {
  renderTextBlock,
  type TextBlock,
  type TextBlockOptions,
  type TextFormat,
} from "./text/text-block.ts";
export { TEXT_LIMITS, TextLimitError, type TextLimitCode, type TextLimits } from "./text/limits.ts";
// printing HTML to PDF, behind an interface another engine can implement
export {
  PdfEngineError,
  type PdfEngine,
  type PdfEngineErrorCode,
  type PdfJob,
} from "./pdf/pdf-engine.ts";
export {
  createChromiumEngine,
  type ChromiumEngine,
  type ChromiumEngineOptions,
} from "./pdf/chromium/engine.ts";
export { describeLayers, type SandboxLayers } from "./pdf/chromium/sandbox-layers.ts";
// how much of its sandbox the browser needs before it prints (decision 0008)
export { sandboxWarning, type SandboxLevel } from "./pdf/chromium/sandbox-level.ts";
// the print browser: where it is, whether its build is there, and its install (decision 0007)
export {
  browsersFolder,
  buildName,
  missingMessage,
  printBrowser,
  type BrowserState,
  type PrintBrowser,
} from "./pdf/chromium/browsers-folder.ts";
export {
  BrowserInstallError,
  installPlan,
  installPrintBrowser,
  installWays,
} from "./pdf/chromium/install.ts";
// a Mermaid diagram block as an image for a template, drawn in a page of its own
export {
  renderDiagramBlock,
  type DiagramBlock,
  type DiagramBlockOptions,
  type DiagramFormat,
} from "./diagram/diagram-block.ts";
export type { MermaidRenderer, RenderMermaidOptions } from "./diagram/renderer.ts";
export { DIAGRAM_LIMITS, type DiagramLimits } from "./diagram/limits.ts";
export {
  DiagramDesignError,
  DiagramError,
  type DiagramErrorCode,
  type DiagramErrorDetails,
} from "./diagram/errors.ts";
// data readers: JSON and CSV into a table, with limits and errors that hold no data values
export { createCsvReader, csvReader, type CsvDelimiter, type CsvOptions } from "./data/csv.ts";
export { createJsonReader, jsonReader, type JsonReader } from "./data/json.ts";
export type { Reader, ReaderFactory } from "./data/reader.ts";
// the data sets of a request, inline or as uploads and files, read into a table per name
export {
  readDataSets,
  REQUEST_BYTES,
  REQUEST_DATA_LIMITS,
  type DataSetOptions,
  type RequestDataLimits,
} from "./data/sets.ts";
export type { ReadOptions } from "./data/options.ts";
export { DataError, type DataErrorCode, type DataErrorPlace } from "./data/errors.ts";
export { DATA_LIMITS, type DataLimits } from "./data/limits.ts";
export type { Cell, ColumnType, Table, WallTime } from "./data/table.ts";
// locale per aspect and the one formatter module for numbers, amounts, dates and times
export {
  LOCALE_DEFAULTS,
  LOCALE_LIMITS,
  resolveLocale,
  type LocaleSettings,
  type ResolvedLocale,
} from "./locale/resolve.ts";
export {
  instantFormat,
  numberFormat,
  wallTimeFormat,
  type DateFormatSpec,
  type NumberFormatOptions,
  type NumberFormatSpec,
} from "./locale/format.ts";
export { LocaleError, type LocaleErrorCode } from "./locale/errors.ts";
// charts: line, bar, pie, gauge and heatmap as SVG, drawn by ECharts on the server
export type { Renderer } from "./charts/renderer.ts";
export { echartsRenderer, type ChartRenderOptions } from "./charts/echarts/renderer.ts";
export type {
  BarChart,
  Category,
  CategoryAxis,
  ChartSpec,
  ChartType,
  GaugeChart,
  HeatmapChart,
  LineChart,
  PieChart,
  Series,
  Slice,
  ValueAxis,
} from "./charts/spec.ts";
export type { ChartDesign } from "./charts/theme.ts";
export {
  CHART_LIMITS,
  CHART_SIZE_PT,
  ChartDesignError,
  ChartError,
  type ChartErrorCode,
  type ChartLimits,
} from "./charts/limits.ts";
// a validated render request to a PDF, the path every interface takes, as one job in one time
// limit, and what its errors tell
export { checkRender, renderPdf, type CheckOptions, type RenderOptions } from "./render.ts";
export {
  failOnOf,
  FAIL_ON,
  RenderWarningsError,
  type FailOn,
  type RenderWarning,
  type WarningCode,
  WARNINGS_SCHEMA,
} from "./warnings.ts";
// the operator's settings for every interface: their table, their sources and their check
export { chromiumOptionsOf, renderOptionsOf, validateOptionsOf } from "./settings/options.ts";
export {
  SETTINGS,
  settingsWith,
  type DocsSettings,
  type IntegerSetting,
  type LogSettings,
  type ServerSettings,
  type Setting,
  type Settings,
  type SettingValues,
} from "./settings/settings.ts";
export type { TemplateSettings } from "./settings/operator-folders.ts";
export { UNBOUNDED, VARIABLE_PREFIXES, variableOf } from "./settings/define.ts";
export { BRANDING_VARIABLES } from "./settings/branding.ts";
export type { ConcurrencySettings } from "./settings/concurrency.ts";
export type { JobSettings } from "./settings/jobs.ts";
export { WEBHOOK_DOCS, type WebhookSettings } from "./settings/webhooks.ts";
export {
  resolveSettings,
  settingsFromEnvironment,
  settingsSkippingProblems,
  wrongCount,
  settingsFromObject,
  type SettingsLayer,
  type SettingsProblem,
} from "./settings/check.ts";
export { CONFIG_BYTES, CONFIG_VARIABLE, readSettings, settingsFromFile } from "./settings/load.ts";
export { CLI_NAME_VARIABLE } from "./settings/define.ts";
export { loadSettings, reloadFolders } from "./settings/folders.ts";
export {
  folderProblems,
  fontFindings,
  fontNotes,
  operatorProblems,
  type OperatorProblem,
} from "./settings/problems.ts";
export { LastGood, lastGoodDir } from "./settings/last-good.ts";
// static API tokens (#34): how one is made and hashed, and the check of an entry
export {
  expiresProblem,
  hashBytes,
  isExpired,
  nameProblem,
  newToken,
  TOKEN_NAME_LENGTH,
  tokenHash,
  type TokenEntry,
} from "./auth/tokens.ts";
// what a token may allow: the scopes, and the sets that grant several
export { GRANTS, isGrant, scopesOf, type Grant, type Scope } from "./auth/scopes.ts";
// OpenID Connect issuers (#35): what an entry of auth.issuers holds, and its check
export { ISSUER_LIMITS, type IssuerEntry } from "./auth/issuers.ts";
// the version every interface reports, and the versions of the libraries the package carries
export { bundledVersions, packageVersion, type BundledVersions } from "./version.ts";
// HTML with every value escaped, for the pages the server writes itself
export { markup, type Html } from "./html/html.ts";
export { describeError, type BudgetProblem, type EngineProblem } from "./errors.ts";
// what to do about a limit, in one wording on every interface, for whoever reads it
export { limitHint, type HintReader, type LimitAdvice } from "./settings/raise.ts";
// every code with its level, meaning and what to do: the reference page, explain and the links
export {
  CODE_AREAS,
  CODES,
  codeDocs,
  codeEntry,
  nearestCodes,
  sitePage,
  withCodeDocs,
  type Code,
  type CodeArea,
  type CodeEntry,
  type CodeLevel,
} from "./codes/index.ts";
export {
  JOB_LIMITS,
  JOB_STATES,
  JOB_STEPS,
  JobTimeoutError,
  runJob,
  type Job,
  type JobLimits,
  type JobState,
  type JobStep,
} from "./job.ts";
// the print budget of a whole report, over all its blocks, and the error of a report over it
export {
  PRINT_BUDGET,
  ReportTooLargeError,
  type BudgetSetting,
  type PrintBudget,
} from "./budget.ts";
// templates: the report's HTML document from an operator's template, rendered in a worker
export { renderDocument, type DocumentInput, type DocumentOptions } from "./templates/document.ts";
export {
  createCatalogue,
  TEMPLATE_FIELDS,
  type Catalogue,
  type Template,
  type TemplateField,
} from "./templates/catalogue.ts";
export { builtinTemplates, DEFAULT_TEMPLATE, ownTemplates } from "./templates/builtin.ts";
// the operator's own templates, from the folder templates.dir names
export { readTemplateFolder, TEMPLATE_FOLDER_LIMITS } from "./templates/folder.ts";
export { lookAt } from "./util/folder-look.ts";
export { OperatorFolderError } from "./util/operator-folder.ts";
// the reports on the server, the operator's and those people upload
export * from "./reports/index.ts";
export { brokenNamed, isFolder } from "./util/operator-folder.ts";
export { printableName } from "./util/printable.ts";
export { warning } from "./warnings.ts";
export { EXAMPLES, exampleRequest, readExampleFile, type Example } from "./examples.ts";
export type { TemplatePage } from "./templates/page-room.ts";
export {
  TEMPLATE_LIMITS,
  TemplateError,
  type TemplateErrorCode,
  type TemplateLimits,
  type TemplatePosition,
} from "./templates/limits.ts";
