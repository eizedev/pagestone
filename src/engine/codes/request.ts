// The codes of a report's warnings and of the request as a whole (entry.ts).
import { ENGINE_ANSWERS, entry, inArea, overLimit } from "./entry.ts";

export const WARNING_CODES = inArea("warnings", "concepts/charts.md#pie", {
  "chart-labels-ambiguous": entry(
    "warning",
    "Two different categories, rows, columns or series print as the same label, once formatted, such as two hours of one day in a date format, or shortened to their room. A reader cannot tell them apart.",
    "Shorten the names so they differ early on, or give dates a format that tells them apart, such as one with the hour.",
    {
      example:
        'Two categories "Customer portal reporting north" and "... south" in a narrow bar chart.',
      see: "concepts/charts.md#labels-are-text",
    },
  ),
  "chart-labels-skipped": entry(
    "warning",
    "The axis has no room for every label, so only every k-th label prints.",
    "Show fewer categories, such as weeks instead of days, or a line chart instead of bars.",
    { example: "A bar chart over 365 days.", see: "concepts/charts.md#labels-are-text" },
  ),
  "chart-data-empty": entry(
    "warning",
    "A line, bar or heatmap chart's data set has no rows, so it prints an empty plot with a dash.",
    "Check the data set, or leave the chart out of a report without data.",
    { see: "reference/blocks.md#chart" },
  ),
  "columns-stacked": entry(
    "warning",
    "A block needs a wider column than its columns block gives it, such as three bar charts side by side on A4, so the columns print one below the other at the full width. The message says how many columns, or whether a landscape page, would fit.",
    "Use as many columns as the message says would fit, or give the section the `orientation` `landscape`, or give the block a wider column with `width`.",
    {
      example: "Three bar charts side by side on an A4 page.",
      see: "reference/layout-blocks.md#when-columns-stack",
    },
  ),
  "data-delimiter": entry(
    "warning",
    "A CSV data set reads as one column, and another delimiter splits its first two rows into as many values, such as `;` in data read with the default `,`. Each line prints as one value.",
    "Set the data set's `delimiter` to the one the data uses, such as `;`.",
    {
      example: 'A CSV data set with the header "region;sales;target" and no `delimiter`.',
      see: "concepts/data.md#csv",
    },
  ),
  "gauge-above-max": entry(
    "warning",
    "A gauge's value is above its scale's `max`: the arc shows it full, and an arrow after the value marks it.",
    "Give a `max` that holds the value, or check the value.",
    { see: "concepts/charts.md#fields" },
  ),
  "gauge-below-min": entry(
    "warning",
    "A gauge's value is below its scale's `min`: the arc shows it empty, and an arrow after the value marks it.",
    "Give a `min` that holds the value, or check the value.",
    { see: "concepts/charts.md#fields" },
  ),
  "pie-all-zero": entry(
    "warning",
    "Every slice of a pie is 0, so the pie draws no slice.",
    "Give at least one slice a value above 0, or check the data set.",
  ),
  "pie-many-slices": entry(
    "warning",
    "A pie has more than 12 slices: their labels crowd together and move away from their slices.",
    "Show the data as a bar chart, or group the small slices into one slice in the data set.",
  ),
  "pie-percent-sum": entry(
    "warning",
    "A pie in the percent format has slices that do not add up to 100, give or take one point, so each label shows a percentage its slice does not have.",
    "Give percentages that add up to 100, or plain values with share, which prints each slice's share.",
    { example: "Slices of 4.2 and 10 with the number format percent." },
  ),
  "pie-slice-unlabelled": entry(
    "warning",
    "Some slices of a pie are 0: they have no area and print no label, so their categories are missing from the pie.",
    "Leave the categories of 0 out of the data set, or show them in a bar chart or a table.",
  ),
  "section-not-turned": entry(
    "warning",
    "A section has an `orientation` that its template does not print, or does not say it prints. The template turns no sections, so the section prints on the template's page. Every built-in template turns sections; one of the operator's own does only when its `template.json` says so.",
    "Name a built-in template, or ask the operator to let the template turn sections with `turnsSections` in its `template.json`.",
    { see: "concepts/templates.md#writing-a-template" },
  ),
  "table-split": entry(
    "warning",
    "The columns of a table do not fit side by side, also not in smaller text, so they print in several parts, one below the other. Each part repeats the first column and shows every row. The message says how many parts there are, and whether a landscape page would hold the columns side by side.",
    "Read the parts together, or show fewer columns or a shorter number or date format, such as fewer digits; or, on an upright page, give its section the `orientation` `landscape`, which every built-in template prints.",
    {
      example: "Twelve months of amounts such as £1,450,000.50 on an A4 page.",
      see: "concepts/tables.md#wide-tables",
    },
  ),
  "table-too-wide": entry(
    "warning",
    "A table, a pivot or a list of line items needs more width than it has, also in smaller text, so one or more columns are narrower than their longest number or date. It may break across lines, where a reader can take its parts for two values. A table splits its columns over several parts first. So there a value is too long beside the first column, or the parts would take the report over a limit, which the message names. It also says how many columns are too narrow, and whether a landscape page would hold them. A table of very many columns of words warns too, once a column has no room for its text.",
    "Show fewer columns, or a shorter number or date format, such as fewer digits; or, on an upright page, give its section the `orientation` `landscape`, which every built-in template prints. Where the message names a limit, ask the operator to raise it.",
    {
      example: "A pivot of twelve months with amounts such as £1,450,000.50 on an A4 page.",
      see: "concepts/tables.md#wide-tables",
    },
  ),
  "text-content-dropped": entry(
    "warning",
    "Sanitising left out of a text block what a report does not print. It may be a link address, whose link text prints: one other than `https`, `mailto` or `#`, one that is no valid address, or a `mailto` one with a field other than `subject`, `body`, `cc` and `bcc`. It may be an address with double braces, and the message says so: a named value would break it, lead elsewhere, such as to another host, or make it too long, or the braces hold no name. It may be an image, whose alternative text prints in Markdown, an element such as a form, or an attribute such as `style`. The message counts each kind and names nothing of the text.",
    "Link to `https` addresses. Where a named value is the cause, send a short one that fills only a part of the path, the query or the fragment, or a mail address, and write its placeholder without spaces. Send pictures as `image` or `svg` blocks, and leave the look to the design; or leave out of the text what does not print.",
    {
      example:
        'A Markdown link to "http://example.com", or an HTML fragment with `style` attributes.',
      see: "concepts/text.md",
    },
  ),
  "diagram-content-dropped": entry(
    "warning",
    "A diagram has a link, in a label or on an element, or a `click` that calls a script. The diagram prints without it, since it is an image in the PDF. A diagram warns once, however many it has, and only when a render draws it: a check does not. The message names nothing of the diagram.",
    "Put the link into a text block beside the diagram, or write the address as plain text; or leave it out of the diagram.",
    {
      example: "A flowchart with the label `[Orders](https://example.com)` in backticks.",
      see: "concepts/diagrams.md#what-a-diagram-can-and-cannot-do",
    },
  ),
  "text-font-unavailable": entry(
    "warning",
    "The design names first a font family that not every document embeds, such as Source Sans 3, sans-serif or DejaVu Sans. Its text prints in a font of the machine where it has one, so the PDF differs from machine to machine.",
    "Name Inter or JetBrains Mono first; DejaVu Sans after them keeps the symbols.",
    {
      example: 'A design whose font.family.body is ["Source Sans 3", "sans-serif"].',
      see: "concepts/templates.md#fonts",
    },
  ),
  "text-glyph-missing": entry(
    "warning",
    "The report prints characters that no bundled font has, such as Chinese or Japanese ones. They print in a font of the machine where it has one, and in the container image as missing-glyph signs.",
    "Check the PDF, since a font of the machine may still print them, and leave them out where it shows missing-glyph signs.",
    { example: "A report titled in Chinese.", see: "concepts/templates.md#fonts" },
  ),
  "text-too-small": entry(
    "warning",
    "The design sets font.size.small or font.size.chart below 7 pt. A report with this design prints captions, a KPI's label, the page's header and number, or a chart's labels, axes and legend too small to read well on paper.",
    "Give the token a size of at least 7 pt, such as the default design's 7.5 pt.",
    {
      example: "A design whose font.size.chart is 6 pt.",
      see: "concepts/design-tokens.md#what-a-design-must-keep",
    },
  ),
  "value-placeholder-invalid": entry(
    "warning",
    "A text of a report that declares named values holds `{{...}}` with something other than the name of a value in it, such as a name with a space, a dot or an umlaut. It prints as typed. The message says how often the text holds one. It shows what stands there only with the setting `render.namesInProblems`.",
    "Write the name as the report declares it: letters, digits, `_` and `-`. Where the braces are meant as text, ignore the warning, or send them as a value.",
    {
      example: 'A title "Report for {{ customer name }}" beside the value "customer".',
      see: "concepts/values.md#where-a-value-stands",
    },
  ),
  "value-unused": entry(
    "warning",
    "The request gives a named value the report does not declare, or the report declares one that none of its texts and key figures uses. The report prints without it.",
    "Correct the name, or leave the value out.",
    { example: 'A request that gives "custmer" beside "customer".', see: "concepts/values.md" },
  ),
});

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
      "A text or a key figure of the report holds a placeholder, such as {{customer}}, for a value the report does not declare. Or a text block picks its text by such a value. It is one of the `errors` of `request-invalid`; its path names the text.",
      "Declare the value in the report's `values`, or correct the name where it is used.",
      { see: "concepts/values.md" },
    ),
    "value-type": entry(
      "critical",
      "A named value is not of the type the report declares, such as a text where it declares a number. Or a key figure names a value that is no `number`, or a text block picks its text by one that is no `text`. It is one of the `errors` of `request-invalid`.",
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
      "The request names a report on the server whose file has a problem, or which is over a limit of the folder. It is one of the `errors` of `request-invalid`, one for each problem, with its place in the file. The command `reports` ends with this code where the folder holds a broken report.",
      "Tell the operator, who corrects the file: a running server takes that over by itself. The command `reports` names every problem.",
      {
        example: "A `template` the server does not have.",
        see: "concepts/reports.md#a-broken-report",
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
