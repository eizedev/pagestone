// The codes of the warnings of a report and of an upload (entry.ts).
import { entry, inArea } from "./entry.ts";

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
  "report-visible-to-token": entry(
    "warning",
    "A report was uploaded as private by a caller who signed in with a static token. Whoever uses the same token sees it, prints it and may change it.",
    "Give each person or program a token of its own, or let people sign in with their own account.",
    {
      example: "Several people use one AI client whose token is in its settings.",
      see: "concepts/uploaded-reports.md#private-and-shared",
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
  "chart-values-skipped": entry(
    "warning",
    "Some bars have no room for their value (labels), so the chart leaves these values out. The message says how many.",
    "Give the chart more width, fewer bars or a shorter number format, such as compact, or show the values in a table.",
    {
      example: "A stacked bar with the parts 98 and 2.",
      see: "concepts/line-bar-charts.md#values",
    },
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
  "page-line-cut": entry(
    "warning",
    "The template's header or footer has no room for its logo or its whole text beside the report's title or the page number. The text ends with an ellipsis, or the line leaves out what does not fit.",
    "Give the report a shorter title, or the template's `header` or `footer` a shorter text.",
    {
      example:
        "A company's name and address in the header of a report with a title of 80 characters.",
      see: "concepts/templates.md#header-and-footer",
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
    { see: "concepts/template-layout.md#writing-the-liquid" },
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
  "report-fonts-too-large": entry(
    "warning",
    "The report's diagrams and SVG drawings print without a font of the operator's. Each of them carries a copy of the font's files, and the copies of the report together are over their limit. The rest of the report prints in the font.",
    "Ask the operator for the font as WOFF2, which is often less than half as large, or as WOFF2 with only the characters your reports need. Or put fewer drawings into the report.",
    {
      example: "A report with 20 diagrams in a font whose TTF files have 1 MB each.",
      see: "concepts/fonts.md#diagrams-and-drawings",
    },
  ),
  "text-font-unavailable": entry(
    "warning",
    "The design names first a font family that not every document embeds, such as sans-serif, DejaVu Sans, or one the operator has added no file of. Its text prints in a font of the machine where it has one, so the PDF differs from machine to machine.",
    "Name Inter or JetBrains Mono first, or a font the operator has added. DejaVu Sans after a font without a file keeps the symbols.",
    {
      example: 'A design whose font.family.body is ["Source Sans 3", "sans-serif"].',
      see: "concepts/fonts.md#a-font-without-a-file",
    },
  ),
  "text-glyph-missing": entry(
    "warning",
    "The report prints characters that neither a bundled font nor one of the operator's has, such as Chinese or Japanese ones. They print in a font of the machine where it has one, and in the container image as missing-glyph signs.",
    "Check the PDF, since a font of the machine may still print them. Where it shows missing-glyph signs, leave them out, or ask the operator to add a font that has them.",
    { example: "A report titled in Chinese.", see: "concepts/fonts.md#characters-no-font-has" },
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
    "The request gives a named value the report does not declare, or the report declares one that none of its texts, key figures and targets uses. The report prints without it.",
    "Correct the name, or leave the value out.",
    { example: 'A request that gives "custmer" beside "customer".', see: "concepts/values.md" },
  ),
});
