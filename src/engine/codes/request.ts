// The codes of a report's warnings, of the request as a whole and of its data sets (entry.ts).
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
    "Sanitising left out of a text block what a report does not print. It may be a link address, whose link text prints: one other than `https`, `mailto` or `#`, one that is no valid address, or a `mailto` one with a field other than `subject`, `body`, `cc` and `bcc`. It may be an image, whose alternative text prints in Markdown, an element such as a form, or an attribute such as `style`. The message counts each kind and names nothing of the text.",
    "Link to `https` addresses, send pictures as `image` or `svg` blocks, and leave the look to the design; or leave out of the text what does not print.",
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

export const DATA_CODES = inArea(
  "data",
  "concepts/data.md#errors",
  {
    "data-too-large": overLimit(
      "A data set is over its byte limit, or all data sets of the request together are over theirs.",
      ["Send less data, such as one row per month instead of one per day"],
      "limits.data.bytes",
      {
        note: "For all data sets together, it is limits.data.totalBytes.",
        see: "concepts/data.md#limits",
      },
    ),
    "data-too-many-rows": overLimit(
      "A data set has more rows than its limit.",
      ["Send fewer rows, such as one per month instead of one per day"],
      "limits.data.rows",
      { see: "concepts/data.md#limits" },
    ),
    "data-too-many-columns": overLimit(
      "A data set has more columns than its limit.",
      ["Send only the columns the report shows"],
      "limits.data.columns",
      { see: "concepts/data.md#limits" },
    ),
    "data-too-many-cells": overLimit(
      "A data set has more cells, rows times columns, than its limit, or all data sets of the request together have more than theirs.",
      ["Send fewer rows or columns"],
      "limits.data.cells",
      {
        note: "For all data sets together, it is limits.data.totalCells.",
        see: "concepts/data.md#limits",
      },
    ),
    "data-encoding": entry(
      "critical",
      "The bytes of a data set are not UTF-8.",
      "Save the data as UTF-8.",
    ),
    "data-syntax": entry(
      "critical",
      "A data set is no valid JSON, or its CSV has a quote not closed or text after a closing quote.",
      "Check the data with a JSON or CSV tool; the message names the line.",
    ),
    "data-shape": entry(
      "critical",
      "A data set is not a table: JSON that is no array of objects, a nested value, or a CSV row of another width.",
      "Send one object per row with plain values, or CSV rows of one width. For CSV, check the data set's `delimiter`: the message says when the first row holds another one.",
    ),
    "data-header": entry(
      "critical",
      "A CSV column without a name, or two columns with the same name.",
      "Give each column a name of its own.",
      { see: "concepts/data.md#csv" },
    ),
    "data-value": entry(
      "critical",
      "A value does not have the form of its column's type, such as text in a number column.",
      "Fix the value at the row and column the message names, or change the column's type.",
      { see: "concepts/data.md#types" },
    ),
    "data-value-missing": entry(
      "critical",
      "A value is blank in a column the data set declares as `required`.",
      "Send the value at the row and column the message names, or take `required` off the column's entry in `types` if a blank value is right.",
      { see: "concepts/data.md#checks" },
    ),
    "data-too-few-rows": entry(
      "critical",
      "A data set has fewer rows than its `minRows`.",
      "Check that the data is complete, such as an export that stopped early, or lower `minRows` if so few rows are right.",
      { see: "concepts/data.md#checks" },
    ),
    "data-option": entry(
      "critical",
      "An option the reader cannot use, such as an unknown delimiter, column type or time zone, or a declared column the data does not have.",
      "Fix the option the message names.",
    ),
    "data-content": entry(
      "critical",
      "A data set without content, with content both inline and as an upload or a file, or an upload or a file for a name the request does not have.",
      "Give each data set its content once, by its name: inline as `content`, or as a file or an upload of that name.",
      { see: "concepts/data.md#data-sets-in-a-request" },
    ),
  },
  ENGINE_ANSWERS,
);
