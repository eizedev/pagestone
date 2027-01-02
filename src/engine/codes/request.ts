// The codes of the request as a whole (entry.ts).
import { ENGINE_ANSWERS, entry, inArea, overLimit } from "./entry.ts";

export const REQUEST_CODES = inArea(
  "request",
  "reference/schemas.md#errors",
  {
    "request-syntax": entry(
      "critical",
      "The request is not JSON in UTF-8, or its multipart body cannot be read.",
      "Check the request with a JSON tool, such as jq.",
      { exit: 1, status: 400 },
    ),
    "request-invalid": entry(
      "critical",
      "The request, or the arguments of an MCP tool, do not match the schemas. `errors` lists every error with its path, its code and a hint.",
      "Fix each error at its path.",
    ),
    "value-missing": entry(
      "critical",
      "The report declares a named value, and the request does not give it. It is one of the `errors` of `request-invalid`; its path names the value.",
      "Give the value under its name in the request's `values`.",
      {
        example: 'A report that declares the value "customer", and a request without `values`.',
        see: "concepts/values.md",
      },
    ),
    "value-undeclared": entry(
      "critical",
      "A text, a key figure or a target of the report holds a placeholder, such as {{customer}}, for a value the report does not declare. Or a text block picks its text by such a value. It is one of the `errors` of `request-invalid`; its path names the text.",
      "Declare the value in the report's `values`, or correct the name where it is used.",
      { see: "concepts/values.md" },
    ),
    "value-type": entry(
      "critical",
      "A named value is not of the type the report declares, such as a text where it declares a number. Or a key figure or a target names a value that is no `number`, or a text block picks its text by one that is no `text`. It is one of the `errors` of `request-invalid`.",
      "Give a number such as 99.95, a date such as 2026-12-31 or a text, as the report declares the value.",
      { example: 'The number "99,95", with a comma.', see: "concepts/values.md#types" },
    ),
    "text-choice-missing": entry(
      "critical",
      "A text block has several texts of which a named value picks one, and it has none for the value the request gives. It is one of the `errors` of `request-invalid`; its path names the block's `content`.",
      "Give a value the block has a text for, written the same, or add its text to `texts`.",
      {
        example: 'The status "late", where `texts` holds "met" and "missed".',
        see: "concepts/values.md#pick-one-of-several-texts",
      },
    ),
    "report-unknown": entry(
      "critical",
      "The request names its report, and the server has none of this name, or has no reports at all. It is one of the `errors` of `request-invalid`; the message leaves out the name that was sent.",
      "Use a name from the list of reports, or send the whole report.",
      {
        example: '"report": "monthly-sla", on a server without `reports.dir`.',
        see: "concepts/reports.md#the-list",
      },
    ),
    "report-broken": entry(
      "critical",
      "The request names a report on the server whose file has a problem, or which is over a limit of the folder, or an uploaded one whose stored file is damaged or no longer valid. It is one of the `errors` of `request-invalid`, one for each problem, with its place in the file. The command `reports` ends with this code where the folder holds a broken report.",
      "Tell the operator, who corrects the file: a running server takes that over by itself. The command `reports` names every problem. An uploaded report is corrected by uploading a new version.",
      {
        example: "A `template` the server does not have.",
        see: "concepts/reports.md#a-broken-report",
      },
    ),
    "report-version-unknown": entry(
      "critical",
      "The request names a version its report does not have or no longer has, or a version without the name of an uploaded report. It is one of the `errors` of `request-invalid`, and the code itself where a version is read or restored.",
      "Leave out `reportVersion` for the newest version, or use a number from the list of versions. The server keeps the newest `reports.keepVersions` of a report.",
      {
        example: '"reportVersion": 3, of a report whose oldest version is 5.',
        see: "concepts/uploaded-reports.md#versions",
      },
    ),
    "report-field-fixed": entry(
      "critical",
      "The request names a report on the server, and sends something that report decides: `template`, `tokens`, `locale`, or the `types` or `minRows` of a data set. It is one of the `errors` of `request-invalid`.",
      "Leave the field out, or send the whole report.",
      { see: "concepts/reports.md#rendering-a-report-by-its-name" },
    ),
    "report-data-unknown": entry(
      "critical",
      "The request names a report on the server, and sends a data set that report does not have. It is one of the `errors` of `request-invalid`; its hint names those it has.",
      "Name the data set as the report does, or leave it out.",
      { see: "concepts/reports.md#rendering-a-report-by-its-name" },
    ),
    "request-too-large": overLimit(
      "The request is over `limits.requestBytes`.",
      ["Send less data"],
      "limits.requestBytes",
      { see: "concepts/limits.md#the-size-of-a-request", status: 413 },
    ),
    "request-media-type": entry(
      "critical",
      "The body is neither JSON nor multipart.",
      "Send `Content-Type: application/json`, or `multipart/form-data` with the request as a part.",
      { see: "reference/rest-api.md#sending-a-request", status: 415 },
    ),
    "render-warnings": entry(
      "critical",
      "The report has warnings, and the render fails on warnings: `render.failOn`, the request's `failOn` or `--fail-on` is `warning`. `warnings` lists them.",
      "Fix each warning, or render without failing on warnings where the operator allows it.",
      {
        example: 'A request with "failOn": "warning" and a line chart over 365 days.',
        see: "reference/problems.md#failing-on-warnings",
      },
    ),
    "report-too-large": entry(
      "critical",
      "The report is over a limit of its print budget, such as its pages or the cells it prints. `budget` names the setting, its limit and what was counted.",
      "Print less, such as fewer rows with a table's `limit`, split the report, or ask the operator to raise the setting `budget` names.",
      { see: "concepts/limits.md#a-report-over-its-budget" },
    ),
    "job-timeout": overLimit(
      "The render took longer than its time limit. The message names the step that was running.",
      ["Render a smaller report"],
      "limits.jobTimeoutMs",
      { see: "concepts/index.md#the-time-limit-of-a-render" },
    ),
    "locale-invalid": entry(
      "critical",
      "A language tag that is not a BCP 47 tag, carries an extension (`-u-`, `-t-` or `-x-`), or names a language without locale data, such as `xx` or `und`.",
      "Give a BCP 47 tag such as de-CH, without extensions.",
      { see: "concepts/locale.md" },
    ),
    "time-zone-invalid": entry(
      "critical",
      "A time zone that is neither an IANA time zone nor a fixed offset.",
      "Give a zone such as Europe/Zurich or UTC, or an offset such as +01:00.",
      { see: "concepts/locale.md" },
    ),
    "currency-invalid": entry(
      "critical",
      "A currency format without a currency code, or with a code the locale data does not know.",
      "Give an ISO 4217 code, such as EUR.",
      { see: "concepts/locale.md" },
    ),
    "format-invalid": entry(
      "critical",
      "A number or date format the formatters cannot use, such as too many fraction digits.",
      "Correct the format the message names.",
      { see: "reference/formats.md" },
    ),
  },
  ENGINE_ANSWERS,
);
