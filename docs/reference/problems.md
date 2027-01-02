---
title: Problems
description: Every code Pagestone answers with, errors and warnings together - its level, what happened and what to do - and how a render that prints with warnings is told, or made to fail.
---

# Problems

Pagestone prints whatever it can and warns when something prints but looks poor. It fails only
where it cannot print the request as sent. Every error and every warning has a code that stays the same on
every installation: match on the code, not on the message. This page lists every code. The command
`pagestone explain <code>` prints the same entry, with an example where one helps.

## Levels

| Level | What happens | Exit code, status | Who acts |
| --- | --- | --- | --- |
| `ok` | The PDF prints, with no warning. | 0, 200 | nobody |
| `warning` | The PDF prints, but something in it looks poor or differs from the request, such as axis labels a chart had to skip. | 0, 200 | whoever sends the request: fix it, or tell the reader |
| `critical` | No PDF: the request or its data cannot be printed as sent, or a protective limit stops it. | 1, 2 or 3, a 4xx status | whoever sends the request, or the operator for a limit |
| `fault` | No PDF: Pagestone itself failed, or the host does not let it work. | 4 or 5, a 5xx status | the operator; a later request may succeed |

A template's worker, a diagram's page or the print page that crashes is a `fault`:
`template-crash`, `diagram-aborted` and `print-crash`. The other codes of templates and of the print
page are `critical`, although the operator writes the templates. With templates sent per request
([#44](https://github.com/eizedev/pagestone/issues/44)) they become the caller's to fix, and a
code's level is part of the [public interface](../versioning.md). An operator who changes templates
therefore watches the log for `warn` lines with these codes, not only for 5xx.

## A limit and who raises it

The operator is whoever runs Pagestone and sets its [configuration](configuration.md). On the
command line, that is you. A problem about a limit says how to need less, and which setting holds
the limit:

- **Over HTTP and MCP**, the hint says to ask the operator to raise the setting.
- **On the command line**, it names the setting's environment variable. For
  `limits.requestBytes` that is `PAGESTONE_LIMITS_REQUEST_BYTES`. The key goes into the
  configuration file as well.
- **At its [ceiling](configuration.md#ceilings)**, a setting cannot be raised further, and the hint
  says so. Then only a smaller request helps: split the report, or send less data.

A few limits are fixed, such as those of pivotkit. Their hint only says how to need less.

## How warnings arrive

A warning has the fields of an error's item: `code`, `message`, `path` where it knows the place in
the request, such as `/report/sections/0/blocks/2/category`, `hint`, and `docs`, the link to its
entry here (left out when docs links are off). No warning holds a value from the data; a count, such as how many labels an axis skipped, may appear.

| Where | How the warnings arrive |
| --- | --- |
| [command line](cli.md#errors) | `render` and `validate` write each warning to standard error: a line with the message and the code, then the path and the hint. With `--json`, `render` writes one line `{"warnings":[...]}` there, and `validate` the field `warnings` of its answer on standard output |
| [REST API](rest-api.md#answers) | `/v1/render`: the header `Report-Warnings-Count`, and `Report-Warnings` with the code and path of at most 20 of them. `/v1/validate` and a [job's](rest-api.md#jobs) status: the field `warnings` |
| [webhook](webhooks.md#the-message) | `data.warnings` |
| [log line](operations.md#lines) | `warnings`: the codes, without repeats |
| [MCP tools](mcp.md#warnings) | the text starts with the warnings and asks the client to tell the user; `structuredContent.warnings` holds the same list |

## Failing on warnings

The operator's setting `render.failOn` ([configuration](configuration.md#the-renders-settings))
says from which level a render fails: `critical`, the default, fails on errors only; `warning` also
fails on any warning. A request's `failOn` and the command line's `--fail-on` may make it stricter,
never looser: the strictest of the three counts. A render that fails on its warnings prints nothing
and fails with `render-warnings`, which lists them in `warnings`: 422 over HTTP, exit code 1 on the
command line. `validate` fails the same way, so a check before the render gives the same result,
except for diagrams: a check draws none, so only the render gives `diagram-content-dropped`.

## Names in problems

By default, a problem names no column, no data set and no
[named value](../concepts/values.md), since each can be customer data. Its
message says what is wrong, and its `path` points at the field of the request, such as
`/report/sections/0/blocks/0/sort/0/column`. The value at that path is the name to correct.

The operator's setting `render.namesInProblems`
([configuration](configuration.md#the-renders-settings)) lets a message also name them at its end:

```text
The block names a column the data set does not have. Names match exactly, case included. Column "Umsatz", data set "sales".
```

It adds names only, never a value of the data. A name longer than 80 characters is cut, and a
formatting character in it, such as a right-to-left override, is escaped. Every problem about a column or a
data set names them: the request's own checks, such as `block-data-missing`, the errors of reading
the data, such as `data-value` or `data-header`, and those of the blocks, such as `block-column-missing`,
`block-view` or `chart-value`. A problem of a named value, such as `value-undeclared`, names the value, and
`value-placeholder-invalid` shows the first few braces it is about. A problem of a block that shows a
data set names that data set, whatever the problem. Warnings name no column and no data set either way.

A [report on the server](../concepts/reports.md#rendering-a-report-by-its-name) is the operator's, so a
problem of a request that names one always names what stands in its description. Any other column of
the data stays unnamed without the setting.

With the setting on, the names reach everything that carries a problem's message:

- the answers of the [REST API](rest-api.md#answers) and of the [MCP tools](mcp.md), so a model
  and its client read them
- a [job's](rest-api.md#jobs) status, until the job expires; on a server without sign-in,
  whoever has the job's id can read it
- the command line's standard error, and every log that keeps it, such as a CI or container log

The server's own [log lines](operations.md#privacy) hold a problem's code and path, never its
message, so they name nothing either way; at `debug`, only an unexpected error, which is no
problem, adds its message. A name comes from the caller's request or data: a client, a model
above all, reads it as data, never as an instruction. Turn the setting on only where everyone who reads these
may see the names of your columns, data sets and named values.

## Codes are interface

A new code is a minor change. A renamed or removed code is a breaking change, and so is a changed
exit code or status ([versioning](../versioning.md)). The [REST API](rest-api.md#answers) answers
with the same codes as the command line, in Problem Details.

Each code starts with what it is about, such as `data-value` beside `block-value` and
`chart-value` ([decision 0010](../decisions/0010-problem-code-names.md)).

Each table gives a code's exit code on the [command line](cli.md#exit-codes) and the HTTP status
of its [REST answer](rest-api.md#answers). `pagestone explain <code> --json` gives both as `exit`
and `status`. A dash in Exit means the command line never ends with the code, such as
`request-media-type`, since it sends no HTTP body. A dash in Status means no REST answer carries
it. A code with neither, such as `schema-block-unknown`, is only an MCP tool's. A failed call of an
[MCP tool](mcp.md#results-and-errors) carries the same code, over HTTP with the same status. The
exit code is the command line's: the REST server's own exit codes when it does not start are on
[starting the server](rest-api.md#starting-the-server).

<!-- The codes below are written by npm run codes. Do not edit them by hand. -->

## Warnings

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="chart-labels-ambiguous"></span>`chart-labels-ambiguous` | warning | - | - | Two different categories, rows, columns or series print as the same label, once formatted, such as two hours of one day in a date format, or shortened to their room. A reader cannot tell them apart. | Shorten the names so they differ early on, or give dates a format that tells them apart, such as one with the hour. [more](../concepts/charts.md#labels-are-text) |
| <span id="report-visible-to-token"></span>`report-visible-to-token` | warning | - | - | A report was uploaded as private by a caller who signed in with a static token. Whoever uses the same token sees it, prints it and may change it. | Give each person or program a token of its own, or let people sign in with their own account. [more](../concepts/uploaded-reports.md#private-and-shared) |
| <span id="chart-labels-skipped"></span>`chart-labels-skipped` | warning | - | - | The axis has no room for every label, so only every k-th label prints. | Show fewer categories, such as weeks instead of days, or a line chart instead of bars. [more](../concepts/charts.md#labels-are-text) |
| <span id="chart-data-empty"></span>`chart-data-empty` | warning | - | - | A line, bar or heatmap chart's data set has no rows, so it prints an empty plot with a dash. | Check the data set, or leave the chart out of a report without data. [more](blocks.md#chart) |
| <span id="chart-values-skipped"></span>`chart-values-skipped` | warning | - | - | Some bars have no room for their value (labels), so the chart leaves these values out. The message says how many. | Give the chart more width, fewer bars or a shorter number format, such as compact, or show the values in a table. [more](../concepts/line-bar-charts.md#values) |
| <span id="columns-stacked"></span>`columns-stacked` | warning | - | - | A block needs a wider column than its columns block gives it, such as three bar charts side by side on A4, so the columns print one below the other at the full width. The message says how many columns, or whether a landscape page, would fit. | Use as many columns as the message says would fit, or give the section the `orientation` `landscape`, or give the block a wider column with `width`. [more](layout-blocks.md#when-columns-stack) |
| <span id="page-line-cut"></span>`page-line-cut` | warning | - | - | The template's header or footer has no room for its logo or its whole text beside the report's title or the page number. The text ends with an ellipsis, or the line leaves out what does not fit. | Give the report a shorter title, or the template's `header` or `footer` a shorter text. [more](../concepts/templates.md#header-and-footer) |
| <span id="data-delimiter"></span>`data-delimiter` | warning | - | - | A CSV data set reads as one column, and another delimiter splits its first two rows into as many values, such as `;` in data read with the default `,`. Each line prints as one value. | Set the data set's `delimiter` to the one the data uses, such as `;`. [more](../concepts/data.md#csv) |
| <span id="gauge-above-max"></span>`gauge-above-max` | warning | - | - | A gauge's value is above its scale's `max`: the arc shows it full, and an arrow after the value marks it. | Give a `max` that holds the value, or check the value. [more](../concepts/charts.md#fields) |
| <span id="gauge-below-min"></span>`gauge-below-min` | warning | - | - | A gauge's value is below its scale's `min`: the arc shows it empty, and an arrow after the value marks it. | Give a `min` that holds the value, or check the value. [more](../concepts/charts.md#fields) |
| <span id="pie-all-zero"></span>`pie-all-zero` | warning | - | - | Every slice of a pie is 0, so the pie draws no slice. | Give at least one slice a value above 0, or check the data set. [more](../concepts/charts.md#pie) |
| <span id="pie-many-slices"></span>`pie-many-slices` | warning | - | - | A pie has more than 12 slices: their labels crowd together and move away from their slices. | Show the data as a bar chart, or group the small slices into one slice in the data set. [more](../concepts/charts.md#pie) |
| <span id="pie-percent-sum"></span>`pie-percent-sum` | warning | - | - | A pie in the percent format has slices that do not add up to 100, give or take one point, so each label shows a percentage its slice does not have. | Give percentages that add up to 100, or plain values with share, which prints each slice's share. [more](../concepts/charts.md#pie) |
| <span id="pie-slice-unlabelled"></span>`pie-slice-unlabelled` | warning | - | - | Some slices of a pie are 0: they have no area and print no label, so their categories are missing from the pie. | Leave the categories of 0 out of the data set, or show them in a bar chart or a table. [more](../concepts/charts.md#pie) |
| <span id="section-not-turned"></span>`section-not-turned` | warning | - | - | A section has an `orientation` that its template does not print, or does not say it prints. The template turns no sections, so the section prints on the template's page. Every built-in template turns sections; one of the operator's own does only when its `template.json` says so. | Name a built-in template, or ask the operator to let the template turn sections with `turnsSections` in its `template.json`. [more](../concepts/template-layout.md#writing-the-liquid) |
| <span id="table-split"></span>`table-split` | warning | - | - | The columns of a table do not fit side by side, also not in smaller text, so they print in several parts, one below the other. Each part repeats the first column and shows every row. The message says how many parts there are, and whether a landscape page would hold the columns side by side. | Read the parts together, or show fewer columns or a shorter number or date format, such as fewer digits; or, on an upright page, give its section the `orientation` `landscape`, which every built-in template prints. [more](../concepts/tables.md#wide-tables) |
| <span id="table-too-wide"></span>`table-too-wide` | warning | - | - | A table, a pivot or a list of line items needs more width than it has, also in smaller text, so one or more columns are narrower than their longest number or date. It may break across lines, where a reader can take its parts for two values. A table splits its columns over several parts first. So there a value is too long beside the first column, or the parts would take the report over a limit, which the message names. It also says how many columns are too narrow, and whether a landscape page would hold them. A table of very many columns of words warns too, once a column has no room for its text. | Show fewer columns, or a shorter number or date format, such as fewer digits; or, on an upright page, give its section the `orientation` `landscape`, which every built-in template prints. Where the message names a limit, ask the operator to raise it. [more](../concepts/tables.md#wide-tables) |
| <span id="text-content-dropped"></span>`text-content-dropped` | warning | - | - | Sanitising left out of a text block what a report does not print. It may be a link address, whose link text prints: one other than `https`, `mailto` or `#`, one that is no valid address, or a `mailto` one with a field other than `subject`, `body`, `cc` and `bcc`. It may be an address with double braces, and the message says so: a named value would break it, lead elsewhere, such as to another host, or make it too long, or the braces hold no name. It may be an image, whose alternative text prints in Markdown, an element such as a form, or an attribute such as `style`. The message counts each kind and names nothing of the text. | Link to `https` addresses. Where a named value is the cause, send a short one that fills only a part of the path, the query or the fragment, or a mail address, and write its placeholder without spaces. Send pictures as `image` or `svg` blocks, and leave the look to the design; or leave out of the text what does not print. [more](../concepts/text.md) |
| <span id="diagram-content-dropped"></span>`diagram-content-dropped` | warning | - | - | A diagram has a link, in a label or on an element, or a `click` that calls a script. The diagram prints without it, since it is an image in the PDF. A diagram warns once, however many it has, and only when a render draws it: a check does not. The message names nothing of the diagram. | Put the link into a text block beside the diagram, or write the address as plain text; or leave it out of the diagram. [more](../concepts/diagrams.md#what-a-diagram-can-and-cannot-do) |
| <span id="report-fonts-too-large"></span>`report-fonts-too-large` | warning | - | - | The report's diagrams and SVG drawings print without a font of the operator's. Each of them carries a copy of the font's files, and the copies of the report together are over their limit. The rest of the report prints in the font. | Ask the operator for the font as WOFF2, which is often less than half as large, or as WOFF2 with only the characters your reports need. Or put fewer drawings into the report. [more](../concepts/fonts.md#diagrams-and-drawings) |
| <span id="text-font-unavailable"></span>`text-font-unavailable` | warning | - | - | The design names first a font family that not every document embeds, such as sans-serif, DejaVu Sans, or one the operator has added no file of. Its text prints in a font of the machine where it has one, so the PDF differs from machine to machine. | Name Inter or JetBrains Mono first, or a font the operator has added. DejaVu Sans after a font without a file keeps the symbols. [more](../concepts/fonts.md#a-font-without-a-file) |
| <span id="text-glyph-missing"></span>`text-glyph-missing` | warning | - | - | The report prints characters that neither a bundled font nor one of the operator's has, such as Chinese or Japanese ones. They print in a font of the machine where it has one, and in the container image as missing-glyph signs. | Check the PDF, since a font of the machine may still print them. Where it shows missing-glyph signs, leave them out, or ask the operator to add a font that has them. [more](../concepts/fonts.md#characters-no-font-has) |
| <span id="text-too-small"></span>`text-too-small` | warning | - | - | The design sets font.size.small or font.size.chart below 7 pt. A report with this design prints captions, a KPI's label, the page's header and number, or a chart's labels, axes and legend too small to read well on paper. | Give the token a size of at least 7 pt, such as the default design's 7.5 pt. [more](../concepts/design-tokens.md#what-a-design-must-keep) |
| <span id="value-placeholder-invalid"></span>`value-placeholder-invalid` | warning | - | - | A text of a report that declares named values holds `{{...}}` with something other than the name of a value in it, such as a name with a space, a dot or an umlaut. It prints as typed. The message says how often the text holds one. It shows what stands there only with the setting `render.namesInProblems`. | Write the name as the report declares it: letters, digits, `_` and `-`. Where the braces are meant as text, ignore the warning, or send them as a value. [more](../concepts/values.md#where-a-value-stands) |
| <span id="value-unused"></span>`value-unused` | warning | - | - | The request gives a named value the report does not declare, or the report declares one that none of its texts, key figures and targets uses. The report prints without it. | Correct the name, or leave the value out. [more](../concepts/values.md) |

## The request

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="request-syntax"></span>`request-syntax` | critical | 1 | 400 | The request is not JSON in UTF-8, or its multipart body cannot be read. | Check the request with a JSON tool, such as jq. [more](schemas.md#errors) |
| <span id="request-invalid"></span>`request-invalid` | critical | 1 | 422 | The request, or the arguments of an MCP tool, do not match the schemas. `errors` lists every error with its path, its code and a hint. | Fix each error at its path. [more](schemas.md#errors) |
| <span id="value-missing"></span>`value-missing` | critical | 1 | 422 | The report declares a named value, and the request does not give it. It is one of the `errors` of `request-invalid`; its path names the value. | Give the value under its name in the request's `values`. [more](../concepts/values.md) |
| <span id="value-undeclared"></span>`value-undeclared` | critical | 1 | 422 | A text, a key figure or a target of the report holds a placeholder, such as {{customer}}, for a value the report does not declare. Or a text block picks its text by such a value. It is one of the `errors` of `request-invalid`; its path names the text. | Declare the value in the report's `values`, or correct the name where it is used. [more](../concepts/values.md) |
| <span id="value-type"></span>`value-type` | critical | 1 | 422 | A named value is not of the type the report declares, such as a text where it declares a number. Or a key figure or a target names a value that is no `number`, or a text block picks its text by one that is no `text`. It is one of the `errors` of `request-invalid`. | Give a number such as 99.95, a date such as 2026-12-31 or a text, as the report declares the value. [more](../concepts/values.md#types) |
| <span id="text-choice-missing"></span>`text-choice-missing` | critical | 1 | 422 | A text block has several texts of which a named value picks one, and it has none for the value the request gives. It is one of the `errors` of `request-invalid`; its path names the block's `content`. | Give a value the block has a text for, written the same, or add its text to `texts`. [more](../concepts/values.md#pick-one-of-several-texts) |
| <span id="report-unknown"></span>`report-unknown` | critical | 1 | 422 | The request names its report, and the server has none of this name, or has no reports at all. It is one of the `errors` of `request-invalid`; the message leaves out the name that was sent. | Use a name from the list of reports, or send the whole report. [more](../concepts/reports.md#the-list) |
| <span id="report-broken"></span>`report-broken` | critical | 1 | 422 | The request names a report on the server whose file has a problem, or which is over a limit of the folder, or an uploaded one whose stored file is damaged or no longer valid. It is one of the `errors` of `request-invalid`, one for each problem, with its place in the file. The command `reports` ends with this code where the folder holds a broken report. | Tell the operator, who corrects the file: a running server takes that over by itself. The command `reports` names every problem. An uploaded report is corrected by uploading a new version. [more](../concepts/reports.md#a-broken-report) |
| <span id="report-version-unknown"></span>`report-version-unknown` | critical | 1 | 422 | The request names a version its report does not have or no longer has, or a version without the name of an uploaded report. It is one of the `errors` of `request-invalid`, and the code itself where a version is read or restored. | Leave out `reportVersion` for the newest version, or use a number from the list of versions. The server keeps the newest `reports.keepVersions` of a report. [more](../concepts/uploaded-reports.md#versions) |
| <span id="report-field-fixed"></span>`report-field-fixed` | critical | 1 | 422 | The request names a report on the server, and sends something that report decides: `tokens`, `locale`, or the `types` or `minRows` of a data set. It is one of the `errors` of `request-invalid`. | Leave the field out, or send the whole report. [more](../concepts/reports.md#rendering-a-report-by-its-name) |
| <span id="report-data-unknown"></span>`report-data-unknown` | critical | 1 | 422 | The request names a report on the server, and sends a data set that report does not have. It is one of the `errors` of `request-invalid`; its hint names those it has. | Name the data set as the report does, or leave it out. [more](../concepts/reports.md#rendering-a-report-by-its-name) |
| <span id="request-too-large"></span>`request-too-large` | critical | - | 413 | The request is over `limits.requestBytes`. | Send less data, or ask the operator to raise `limits.requestBytes`. [more](../concepts/limits.md#the-size-of-a-request) |
| <span id="request-media-type"></span>`request-media-type` | critical | - | 415 | The body is neither JSON nor multipart. | Send `Content-Type: application/json`, or `multipart/form-data` with the request as a part. [more](rest-api.md#sending-a-request) |
| <span id="render-warnings"></span>`render-warnings` | critical | 1 | 422 | The report has warnings, and the render fails on warnings: `render.failOn`, the request's `failOn` or `--fail-on` is `warning`. `warnings` lists them. | Fix each warning, or render without failing on warnings where the operator allows it. [more](#failing-on-warnings) |
| <span id="report-too-large"></span>`report-too-large` | critical | 1 | 422 | The report is over a limit of its print budget, such as its pages or the cells it prints. `budget` names the setting, its limit and what was counted. | Print less, such as fewer rows with a table's `limit`, split the report, or ask the operator to raise the setting `budget` names. [more](../concepts/limits.md#a-report-over-its-budget) |
| <span id="job-timeout"></span>`job-timeout` | critical | 1 | 422 | The render took longer than its time limit. The message names the step that was running. | Render a smaller report, or ask the operator to raise `limits.jobTimeoutMs`. [more](../concepts/index.md#the-time-limit-of-a-render) |
| <span id="locale-invalid"></span>`locale-invalid` | critical | 1 | 422 | A language tag that is not a BCP 47 tag, carries an extension (`-u-`, `-t-` or `-x-`), or names a language without locale data, such as `xx` or `und`. | Give a BCP 47 tag such as de-CH, without extensions. [more](../concepts/locale.md) |
| <span id="time-zone-invalid"></span>`time-zone-invalid` | critical | 1 | 422 | A time zone that is neither an IANA time zone nor a fixed offset. | Give a zone such as Europe/Zurich or UTC, or an offset such as +01:00. [more](../concepts/locale.md) |
| <span id="currency-invalid"></span>`currency-invalid` | critical | 1 | 422 | A currency format without a currency code, or with a code the locale data does not know. | Give an ISO 4217 code, such as EUR. [more](../concepts/locale.md) |
| <span id="format-invalid"></span>`format-invalid` | critical | 1 | 422 | A number or date format the formatters cannot use, such as too many fraction digits. | Correct the format the message names. [more](formats.md) |

## Data

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="data-too-large"></span>`data-too-large` | critical | 1 | 422 | A data set is over its byte limit, or all data sets of the request together are over theirs. | Send less data, such as one row per month instead of one per day, or ask the operator to raise `limits.data.bytes`. For all data sets together, it is `limits.data.totalBytes`. [more](../concepts/data.md#limits) |
| <span id="data-too-many-rows"></span>`data-too-many-rows` | critical | 1 | 422 | A data set has more rows than its limit. | Send fewer rows, such as one per month instead of one per day, or ask the operator to raise `limits.data.rows`. [more](../concepts/data.md#limits) |
| <span id="data-too-many-columns"></span>`data-too-many-columns` | critical | 1 | 422 | A data set has more columns than its limit. | Send only the columns the report shows, or ask the operator to raise `limits.data.columns`. [more](../concepts/data.md#limits) |
| <span id="data-too-many-cells"></span>`data-too-many-cells` | critical | 1 | 422 | A data set has more cells, rows times columns, than its limit, or all data sets of the request together have more than theirs. | Send fewer rows or columns, or ask the operator to raise `limits.data.cells`. For all data sets together, it is `limits.data.totalCells`. [more](../concepts/data.md#limits) |
| <span id="data-encoding"></span>`data-encoding` | critical | 1 | 422 | The bytes of a data set are not UTF-8. | Save the data as UTF-8. [more](../concepts/data.md#errors) |
| <span id="data-syntax"></span>`data-syntax` | critical | 1 | 422 | A data set is no valid JSON, or its CSV has a quote not closed or text after a closing quote. | Check the data with a JSON or CSV tool; the message names the line. [more](../concepts/data.md#errors) |
| <span id="data-shape"></span>`data-shape` | critical | 1 | 422 | A data set is not a table: JSON that is no array of objects, a nested value, or a CSV row of another width. | Send one object per row with plain values, or CSV rows of one width. For CSV, check the data set's `delimiter`: the message says when the first row holds another one. [more](../concepts/data.md#errors) |
| <span id="data-header"></span>`data-header` | critical | 1 | 422 | A CSV column without a name, or two columns with the same name. | Give each column a name of its own. [more](../concepts/data.md#csv) |
| <span id="data-value"></span>`data-value` | critical | 1 | 422 | A value does not have the form of its column's type, such as text in a number column. | Fix the value at the row and column the message names, or change the column's type. [more](../concepts/data.md#types) |
| <span id="data-value-missing"></span>`data-value-missing` | critical | 1 | 422 | A value is blank in a column the data set declares as `required`. | Send the value at the row and column the message names, or take `required` off the column's entry in `types` if a blank value is right. [more](../concepts/data.md#checks) |
| <span id="data-too-few-rows"></span>`data-too-few-rows` | critical | 1 | 422 | A data set has fewer rows than its `minRows`. | Check that the data is complete, such as an export that stopped early, or lower `minRows` if so few rows are right. [more](../concepts/data.md#checks) |
| <span id="data-option"></span>`data-option` | critical | 1 | 422 | An option the reader cannot use, such as an unknown delimiter, column type or time zone, or a declared column the data does not have. | Fix the option the message names. [more](../concepts/data.md#errors) |
| <span id="data-content"></span>`data-content` | critical | 1 | 422 | A data set without content, with content both inline and as an upload or a file, or an upload or a file for a name the request does not have. | Give each data set its content once, by its name: inline as `content`, or as a file or an upload of that name. [more](../concepts/data.md#data-sets-in-a-request) |

## Blocks, charts, text and diagrams

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="block-data-missing"></span>`block-data-missing` | critical | 1 | 422 | A block names a data set the request does not have; validation of a request finds it first. | Add the data set to the request, or correct the block's `data`. [more](blocks.md#errors) |
| <span id="block-column-missing"></span>`block-column-missing` | critical | 1 | 422 | A block names a column its data set does not have, or a total names a column the table does not show. Names match exactly, case included; the message says when only the case differs. | Correct the name, which `path` points at in the request, or give the data a column of that name. Where the operator sets `render.namesInProblems`, the message names the column too. [more](#names-in-problems) |
| <span id="block-value"></span>`block-value` | critical | 1 | 422 | A value cannot be shown as the block asks, such as text in a column to add up, a date that does not exist or a tax rate above 100. In a line items block, also a taxed line without the words for its tax. | Fix the value, or the block's field the path names. [more](blocks.md#errors) |
| <span id="block-format"></span>`block-format` | critical | 1 | 422 | A format the block gives cannot be used, such as currency without a known currency code, or a pair with both a number and a date format. | Correct the format the message names. [more](formats.md) |
| <span id="block-image"></span>`block-image` | critical | 1 | 422 | An image is not the type it declares, or a drawing holds what a report does not take. | Send the image in the type it declares, and leave out of a drawing what a report does not take. [more](../concepts/svg.md) |
| <span id="block-too-large"></span>`block-too-large` | critical | 1 | 422 | A block shows more rows, columns or cells, makes more HTML, or holds a larger image or drawing than its own limit, or a pivot needs more than a limit of pivotkit's. | Show less, such as fewer rows with a table's `limit`, or ask the operator to raise that limit of the block. [more](../concepts/limits.md#the-limits-of-each-block) |
| <span id="block-view"></span>`block-view` | critical | 1 | 422 | A pivot's view has an issue pivotkit counts as an error. `issues` lists each with its code and path. | Fix each issue at its path; pivotkit's docs explain the codes. [more](blocks.md#errors) |
| <span id="block-column-case"></span>`block-column-case` | critical | 1 | 422 | A pivot's data set has column names that differ only in case, which a pivot reads as one. | Rename one of the columns. [more](blocks.md#errors) |
| <span id="chart-shape"></span>`chart-shape` | critical | 1 | 422 | A chart of a type that does not exist, or with a field that is missing or wrong. | Correct the field the message names. [more](../concepts/charts.md#limits) |
| <span id="chart-value"></span>`chart-value` | critical | 1 | 422 | A chart value that is no finite number, is too large or too small to draw, or cannot be laid out. Or a min or max cannot hold the chart, such as a min above 0 on bars. | Fix the value in the data set, or show it in a table. For an end, fix min or max in the block. [more](../concepts/charts.md#limits) |
| <span id="chart-label-too-long"></span>`chart-label-too-long` | critical | 1 | 422 | A title, label, category or series name of a chart is over its limit. | Shorten the name, or ask the operator to raise `limits.chart.labelLength`. [more](../concepts/charts.md#limits) |
| <span id="chart-too-many-series"></span>`chart-too-many-series` | critical | 1 | 422 | A chart has more series than its limit. | Show fewer series, or ask the operator to raise `limits.chart.series`. [more](../concepts/charts.md#limits) |
| <span id="chart-too-many-categories"></span>`chart-too-many-categories` | critical | 1 | 422 | A chart has more categories or slices than its limit. | Show fewer categories, such as weeks instead of days, or ask the operator to raise `limits.chart.categories`. [more](../concepts/charts.md#limits) |
| <span id="chart-too-many-values"></span>`chart-too-many-values` | critical | 1 | 422 | A chart has more values than its limit. | Show fewer series or categories, or ask the operator to raise `limits.chart.values`. [more](../concepts/charts.md#limits) |
| <span id="chart-option"></span>`chart-option` | critical | 1 | 422 | The chart's width or height is outside 36 to 1200 `pt`. A chart takes its width from the text width of the page, and its height from its width, so the design's page is too narrow for it or its margins are too wide. For a chart drawn from code, it can also be a limit or an id the SVG cannot use. | Make `page.width` larger or `page.margin.inside` and `page.margin.outside` smaller in the design, so that a line, bar or heatmap chart has at least 64 `pt` of width and a pie or gauge 36 `pt`. [more](../concepts/charts.md#limits) |
| <span id="chart-design"></span>`chart-design` | critical | 1 | 422 | A design token the chart cannot use: a colour with alpha, a list of font names over 200 characters, or a length beyond 1000 `px`. | Give the token an opaque colour, fewer font names or a length up to 1000 `px`. [more](../concepts/charts.md#design) |
| <span id="chart-output-too-large"></span>`chart-output-too-large` | critical | 1 | 422 | A chart's SVG is over its limit. | Show fewer values or shorter labels, or ask the operator to raise `limits.chart.outputBytes`. [more](../concepts/charts.md#limits) |
| <span id="text-source-too-large"></span>`text-source-too-large` | critical | 1 | 422 | A text block's source is over its limit. | Split the text into several blocks, or ask the operator to raise `limits.text.sourceBytes`. [more](../concepts/text.md#limits) |
| <span id="text-output-too-large"></span>`text-output-too-large` | critical | 1 | 422 | A text block's HTML is over its limit. | Split the text, use fewer link references, or ask the operator to raise `limits.text.outputBytes`. [more](../concepts/text.md#limits) |
| <span id="text-table-too-large"></span>`text-table-too-large` | critical | 1 | 422 | A table in a text block is over its limit. | Show the table as a table block of a data set, leave a blank line after a Markdown table, since text right below it counts as rows, or ask the operator to raise `limits.text.tableCells`. [more](../concepts/text.md#limits) |
| <span id="text-nesting-too-deep"></span>`text-nesting-too-deep` | critical | 1 | 422 | A text block nests its elements deeper than its limit. | Nest lists and quotes less deeply, or ask the operator to raise `limits.text.nestingDepth`. [more](../concepts/text.md#limits) |
| <span id="text-too-complex"></span>`text-too-complex` | critical | 1 | 422 | An HTML element in a text block has more than 1,000 attributes, or the text has more than 1,000 `option` and `slot` elements. The limit is fixed. | Remove what a report does not print, such as selection lists and most attributes. [more](../concepts/text.md#limits) |
| <span id="diagram-design"></span>`diagram-design` | critical | 1 | 422 | A design token a diagram cannot use: a colour with alpha, a list of font names over 200 characters, or a length beyond 1000 `px`. | Give the token an opaque colour, fewer font names or a length up to 1000 `px`. [more](../concepts/diagrams.md#the-design) |
| <span id="diagram-source-too-large"></span>`diagram-source-too-large` | critical | 1 | 422 | A diagram's source is over its limit. | Split the diagram in two, or ask the operator to raise `limits.diagram.sourceBytes`. [more](../concepts/diagrams.md#limits) |
| <span id="diagram-too-many-edges"></span>`diagram-too-many-edges` | critical | 1 | 422 | A diagram has more edges than its limit. The connections of other kinds count too, such as the messages of a sequence diagram. | Split the diagram in two, or ask the operator to raise `limits.diagram.edges`. [more](../concepts/diagrams.md#limits) |
| <span id="diagram-output-too-large"></span>`diagram-output-too-large` | critical | 1 | 422 | A diagram's SVG is over its limit. | Draw a smaller diagram, or ask the operator to raise `limits.diagram.outputBytes`. [more](../concepts/diagrams.md#limits) |
| <span id="diagram-timeout"></span>`diagram-timeout` | critical | 1 | 422 | Drawing a diagram took longer than its limit. | Draw a smaller diagram, split it in two, or ask the operator to raise `limits.diagram.timeMs`. [more](../concepts/diagrams.md#limits) |
| <span id="diagram-syntax"></span>`diagram-syntax` | critical | 1 | 422 | Mermaid cannot read a diagram's source. The message names the line when Mermaid does. | Fix the source at that line. [more](../concepts/diagrams.md) |
| <span id="diagram-content"></span>`diagram-content` | critical | 1 | 422 | A diagram's SVG holds something a report does not take, such as an image from an address. Or the diagram is too large for Mermaid or the SVG check, such as over 100 levels of nesting or 50,000 pixels on a side. | Leave out image addresses from the diagram. A diagram that large, such as a chain of 1,000 steps, is split in two; no setting raises these limits. [more](../concepts/diagrams.md#what-a-diagram-can-and-cannot-do) |
| <span id="diagram-aborted"></span>`diagram-aborted` | fault | 4 | 503 | The page that drew a diagram crashed or navigated away. | Render again later; if it stays, simplify the diagram or ask the operator to check the server's log. [more](../concepts/diagrams.md#limits) |

## Templates

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="template-unknown"></span>`template-unknown` | critical | 1 | 422 | The request names a template the operator does not offer, or the operator's default template does not exist, which every print needs. | Name one of the operator's templates, such as report. The operator corrects `templates.default`. [more](../concepts/templates.md#choosing-a-template) |
| <span id="template-broken"></span>`template-broken` | critical | 1 | 422 | The request, or the report on the server it names, uses a template of the operator's, named or by default, that has a problem or is over a limit of the folder. The message names the file and the problem. The command `reports` ends with this code where the folder holds a broken template and every report is right. | Tell the operator, who corrects the file: a running server takes that over by itself. Other templates still print. The command `reports` names every problem. [more](templates.md#a-broken-template) |
| <span id="template-contract"></span>`template-contract` | critical | 1 | 422 | The template requires a field the render does not have. | Ask the operator to check the template's fields. [more](../concepts/template-layout.md#what-a-layout-gets) |
| <span id="template-syntax"></span>`template-syntax` | critical | 1 | 422 | The template is no valid Liquid, or names a filter that does not exist. | Ask the operator to fix the template at the file and line the message names. [more](../concepts/template-layout.md#writing-the-liquid) |
| <span id="template-render"></span>`template-render` | critical | 1 | 422 | Rendering the template failed, for example on a variable or a partial that does not exist. | Ask the operator to fix the template at the file and line the message names. [more](../concepts/template-layout.md#writing-the-liquid) |
| <span id="template-limit"></span>`template-limit` | critical | 1 | 422 | The template's source, its render time or what it allocates is over a limit. | Print less, or ask the operator to check the template. [more](../concepts/templates.md#limits) |
| <span id="template-memory"></span>`template-memory` | critical | 1 | 422 | The template's worker ran out of its heap. | Print less, or ask the operator to check the template. [more](../concepts/templates.md#limits) |
| <span id="template-timeout"></span>`template-timeout` | critical | 1 | 422 | The template's render took longer than its limit. | Print less, or ask the operator to check the template. [more](../concepts/templates.md#limits) |
| <span id="template-output"></span>`template-output` | critical | 1 | 422 | The template's HTML grew past its limit. | Print less, or ask the operator to check the template. [more](../concepts/templates.md#limits) |
| <span id="template-crash"></span>`template-crash` | fault | 4 | 503 | The template's worker ended without a result. | Render again later; if it stays, ask the operator to check the server's log. [more](../concepts/templates.md#limits) |

## Printing

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="browser-missing"></span>`browser-missing` | fault | 4 | 503 | The print browser this version needs is not installed: it is missing, or only an older build is there. | Install it once with the command `install-browser`, let the setting `browser.autoInstall` install it, or use the container image, which brings it. [more](cli.md#the-print-browser) |
| <span id="browser-launch"></span>`browser-launch` | fault | 4 | 503 | The print browser is installed, but did not start. | Check that the host has what the browser needs, such as its system libraries on Linux, and run `install-browser --check`. [more](../concepts/printing.md) |
| <span id="browser-sandbox"></span>`browser-sandbox` | fault | 4 | 503 | The print browser did not start: the host does not let it set up its sandbox, or the sandbox lacks a layer the setting `browser.sandbox` requires. | Allow unprivileged user namespaces and seccomp on the host. On a host whose kernel cannot give them, set `browser.sandbox` to `setuid` and give the `setuid` helper the rights it needs: in a container, the capabilities `SYS_ADMIN` and `SYS_CHROOT` and no `no-new-privileges`. [more](../getting-started/host.md) |
| <span id="browser-unsafe"></span>`browser-unsafe` | fault | 4 | 503 | The print browser would run without its sandbox or with a background service on. | Remove the switch that turns the sandbox off. [more](../concepts/printing.md#the-sandbox) |
| <span id="print-markup"></span>`print-markup` | critical | 1 | 422 | The document holds markup the print page refuses: a declarative shadow root, a frame, an object, an embed or SVG animation. | Leave out the markup, such as a declarative shadow root in a template. [more](../concepts/printing.md#the-print-page) |
| <span id="print-navigation"></span>`print-navigation` | critical | 1 | 422 | The document tried to leave the print page, for example with a meta refresh. | Leave out what navigates, such as a meta refresh in a template. [more](../concepts/printing.md) |
| <span id="print-timeout"></span>`print-timeout` | critical | 1 | 422 | The document took longer than its limit to load in the print page. | Print less, such as fewer or smaller images. [more](../concepts/printing.md) |
| <span id="print-crash"></span>`print-crash` | fault | 4 | 503 | The print page or the browser crashed during the job. | Render again later; if it stays, ask the operator to check the server's log. [more](../concepts/printing.md) |
| <span id="pdf-refused"></span>`pdf-refused` | critical | 1 | 422 | The finished PDF holds something the check refuses, such as JavaScript or an attachment. | Ask the operator to check the template and the server's log. [more](../concepts/printing.md) |
| <span id="pdf-unreadable"></span>`pdf-unreadable` | critical | 1 | 422 | The finished PDF cannot be read by the check: malformed, encrypted or over a limit of the check. | Print less, or ask the operator to check the server's log. [more](../concepts/printing.md) |
| <span id="print-closed"></span>`print-closed` | fault | 4 | 503 | The print engine was closed, such as while the server stops. | Render again later; if it stays, ask the operator to check the server's log. [more](../concepts/printing.md) |

## The REST server and MCP

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="sign-in-required"></span>`sign-in-required` | critical | - | 401 | The server has sign-in, and the request has no token, or an unknown or expired one. | Send a valid token in the `Authorization` header. [more](tokens.md#answers) |
| <span id="insufficient-scope"></span>`insufficient-scope` | critical | - | 403 | The token lacks the scope the route needs. `scope` names it. | Use a token with that scope. [more](tokens.md#scopes) |
| <span id="host-refused"></span>`host-refused` | critical | - | 403 | A request names a `Host` the server does not take. Every route but the health probes checks it. | Set `server.publicUrl` to the address clients reach, or add the name to `server.allowedHosts`; a proxy passes on the `Host` the client sent. [more](rest-api.md#host-and-origin) |
| <span id="origin-refused"></span>`origin-refused` | critical | - | 403 | A request carries an `Origin` header, as a web page's request does. Every route but the health probes refuses it. An example of the start page also refuses a browser that another site sends. | Call the server from a program or an MCP client, not from a web page. [more](rest-api.md#host-and-origin) |
| <span id="not-found"></span>`not-found` | critical | - | 404 | The server has no such path. | Check the path against the routes. [more](rest-api.md#answers) |
| <span id="method-not-allowed"></span>`method-not-allowed` | critical | - | 405 | The route does not take the method. `Allow` names the methods it takes. | Use a method the `Allow` header names. [more](rest-api.md#answers) |
| <span id="server-busy"></span>`server-busy` | critical | - | 429 | The wait list has no room, the request could not finish in time, or a limit of the jobs or of the uploaded reports is reached. | Send it again after the seconds `Retry-After` names, or as a job. [more](rest-api.md#the-time-limit) |
| <span id="design-broken"></span>`design-broken` | critical | 1 | 422 | The operator's design, the file of the setting `design.file`, has a problem, and the server has no earlier state of it. The message names the file, the place in it and the problem. No report prints, since each would print without the operator's look. | Tell the operator, who corrects the file: a running server takes that over by itself. [more](../concepts/design-tokens.md#the-operators-design) |
| <span id="branding-invalid"></span>`branding-invalid` | critical | 2 | 422 | A branding setting cannot be used: a cover needs the operator's logo, and its file is no PNG, JPEG or SVG, or the checks of an image or a drawing refuse it. | The operator corrects the setting the message names, or leaves it unset for its default. A cover with a logo of its own prints. [more](branding.md#the-logo) |
| <span id="branding-unreadable"></span>`branding-unreadable` | critical | 3 | 422 | A cover needs the operator's logo, and the file the setting `branding.logo` names cannot be read as a regular file. | The operator checks the path and the file's permissions, or leaves `branding.logo` unset for no logo. A cover with a logo of its own prints. [more](branding.md#the-logo) |
| <span id="not-ready"></span>`not-ready` | fault | - | 503 | The server does not take renders: its browser has not started, it stops, or no issuer's keys are read yet. | Wait until `/readyz` answers `ready`. [more](rest-api.md#routes) |
| <span id="server-stopping"></span>`server-stopping` | fault | - | 503 | The server is stopping. | Send the request again once it is back. [more](rest-api.md#answers) |
| <span id="sign-in-unavailable"></span>`sign-in-unavailable` | fault | - | 503 | The keys of the token's issuer have not been read yet. | Send the request again after the seconds `Retry-After` names. [more](tokens.md#the-issuers-keys) |
| <span id="job-not-found"></span>`job-not-found` | critical | - | 404 | No such job of the caller: it does not exist, has expired or is another caller's. | Check the id; a finished job is removed after `jobs.ttlMs`. [more](rest-api.md#jobs) |
| <span id="job-not-finished"></span>`job-not-finished` | critical | - | 409 | The job has no PDF yet: it waits or renders. | Ask for its status again after the seconds `Retry-After` names. [more](rest-api.md#jobs) |
| <span id="job-no-result"></span>`job-no-result` | critical | - | 409 | The job has no PDF: it failed or was cancelled. Its status has the problem. | Read the job's problem, fix the request and start a new job. [more](rest-api.md#jobs) |
| <span id="jobs-store-full"></span>`jobs-store-full` | fault | - | 503 | The job's PDF, or its request, finds no room in the jobs' storage. | Remove finished jobs with `DELETE`, or ask the operator to raise `jobs.maxStoredBytes` or to check that `jobs.dir` has room and can be written. [more](rest-api.md#jobs) |
| <span id="report-not-found"></span>`report-not-found` | critical | - | 404 | No such uploaded report the caller may see: it does not exist, was deleted, or is private and somebody else's. The answer is the same for each. | Use a name from the list of reports. [more](../concepts/uploaded-reports.md#who-may-do-what) |
| <span id="report-name-taken"></span>`report-name-taken` | critical | - | 409 | Another report has the name, or had it and is in the trash. The answer does not say whose. | Choose another name. A new version of a report of your own goes to its own address, with `PUT`. [more](../concepts/uploaded-reports.md#names) |
| <span id="report-changed"></span>`report-changed` | critical | - | 409 | Somebody changed the report since the version the change is based on. Nothing was changed; the message names the newest version. | Read the newest version, bring your change into it, and send it again with that number as `basedOn`. [more](../concepts/uploaded-reports.md#versions) |
| <span id="report-not-yours"></span>`report-not-yours` | critical | - | 403 | The caller may print the report, but not do this to it: it is somebody else's or the operator's. | Ask whoever it belongs to, or upload your own copy under another name. [more](../concepts/uploaded-reports.md#who-may-do-what) |
| <span id="report-uploads-off"></span>`report-uploads-off` | critical | - | 403 | The operator switched uploads off. Reports that are there still print, and nobody can change or delete one. | Ask the operator, who sets `reports.uploads`. [more](../concepts/uploads-setup.md#switching-uploads-off) |
| <span id="reports-store-full"></span>`reports-store-full` | fault | - | 503 | The uploaded reports have no room left. What is there stays. | Delete reports nobody needs and empty the trash, or ask the operator to raise `reports.maxStoredBytes` or `reports.maxStored`, or to check that `storage.dir` has room. [more](../concepts/uploads-setup.md#the-settings) |
| <span id="report-uploads-unavailable"></span>`report-uploads-unavailable` | fault | - | 503 | The server cannot use its folder of uploaded reports now, or cannot write to it. The operator's reports still print. | Tell the operator: the log names the reason. [more](../concepts/uploads-setup.md#the-folder) |
| <span id="webhooks-off"></span>`webhooks-off` | critical | - | 422 | The job asks for a webhook, and the operator has not switched webhooks on. | Leave out the `Webhook-Url` header and ask for the job's status instead. [more](webhooks.md#asking-for-one) |
| <span id="webhook-invalid"></span>`webhook-invalid` | critical | - | 422 | The webhook's address is not `https:`, holds a user name or password, is too long, or is an IP address a webhook never reaches. Or it names a port other than 443 while the operator lists no webhook hosts. | Give an `https` address without a user name or password, of at most 2048 characters, and without a port unless the operator lists the host in `webhooks.allowedHosts`. [more](webhooks.md#asking-for-one) |
| <span id="webhook-host-not-allowed"></span>`webhook-host-not-allowed` | critical | - | 422 | The operator allows only some webhook hosts, and this is not one of them. | Use a host from `webhooks.allowedHosts`, or ask the operator to add it. [more](webhooks.md#what-a-webhook-may-reach) |
| <span id="schema-block-unknown"></span>`schema-block-unknown` | critical | - | - | `get_schema` names a block type the schema does not have. | Ask `get_schema` for the report schema, which lists the block types. [more](mcp.md#the-tools) |
| <span id="internal-error"></span>`internal-error` | fault | 5 | 500 | An error nobody planned for, in the server or the command line. It names only the kind of error. | This is a bug. Report it with the request's id, or the command and the version. [more](rest-api.md#answers) |

## The command line

| Code | Level | Exit | Status | What happened | What to do |
| --- | --- | --- | --- | --- | --- |
| <span id="usage-error"></span>`usage-error` | critical | 2 | - | An unknown command or option, a missing value, or a `--data` without a name or a file. | Run the command with `--help` for its usage. [more](cli.md#errors) |
| <span id="code-unknown"></span>`code-unknown` | critical | 2 | - | The command `explain` names no code. The hint names the nearest codes. | Give the code as an error or a warning names it. [more](cli.md#commands) |
| <span id="settings-invalid"></span>`settings-invalid` | critical | 2 | - | A setting of the configuration is wrong, or its file cannot be read. `settings` lists each with where it was set. | Correct each setting. [more](configuration.md) |
| <span id="file-not-found"></span>`file-not-found` | critical | 3 | - | A file does not exist. | Check the path and the file's permissions. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-outside-root"></span>`file-outside-root` | critical | 3 | - | A data file lies outside the root folder, uses `..`, or links outside. | Move the file under the root, or give another root with `--root`. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-not-regular"></span>`file-not-regular` | critical | 3 | - | A file is a folder, a device or a named pipe. | Check the path and the file's permissions. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-not-folder"></span>`file-not-folder` | critical | 3 | - | The root is not a folder. | Check the path and the file's permissions. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-too-large"></span>`file-too-large` | critical | 3 | - | A file, standard input or the data files together are over their limit. | Send less, or raise the limit: `limits.requestBytes` for the request, `limits.data.bytes` for a data file, `limits.data.totalBytes` for the data files together. The hint names the one that stopped the file and its environment variable, or says that it is at its ceiling already. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-unreadable"></span>`file-unreadable` | critical | 3 | - | A file cannot be read: for lack of permission, a loop of symbolic links, or another error. | Check the path and the file's permissions. [more](cli.md#data-files-and-the-root-folder) |
| <span id="file-unwritable"></span>`file-unwritable` | critical | 3 | - | A file cannot be written, such as the PDF, or standard output closed first. | Check the path and the file's permissions. [more](cli.md#errors) |
| <span id="file-exists"></span>`file-exists` | critical | 3 | - | The command `example` found one of its files, or the PDF they print, in the current folder already. It replaces none. | Run it in another folder, such as a new one. [more](cli.md#commands) |
| <span id="browser-install"></span>`browser-install` | fault | 4 | - | The print browser cannot be downloaded or installed. | Check the network and the free disk space. [more](../concepts/printing.md) |

<!-- End of the written codes. -->
