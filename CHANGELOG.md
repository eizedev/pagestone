# Changelog

All notable changes to Pagestone are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Pagestone follows
[Semantic Versioning](https://semver.org/) as
[Versioning](https://pagestone.dev/versioning/) describes.

## [Unreleased]

## [0.6.0] - 2027-01-02

### Added

- A template holds the whole look of a report, and every file in its folder is optional: `design.json` for the
  colours, fonts and sizes, a logo, `layout.css` for CSS rules after all others, and pictures. A folder with only a
  design and a logo is a complete template. One template can extend another with `extends` in `template.json` and
  holds only what differs, and the default template's look lies under that of every other one
  ([your own templates](https://pagestone.dev/concepts/templates/#your-own-templates),
  [#842](https://github.com/eizedev/pagestone/issues/842)).
- A request can send the look for one print, without a file on the server: `template` takes a name as before, or content.
  Its `design` is the document of a `design.json`, and `extends` names the template it builds on. It sets
  colours, fonts, sizes, spacing and margins over REST, MCP and the command line alike, also for a report
  on the server, whose own look stays as it is
  ([a look for one print](https://pagestone.dev/concepts/templates/#a-look-for-one-print)).
- A template can put its logo and a line of text, such as the company's name and address, into the header and the
  footer of every page but a cover. In the header, the logo stands at the right or at the left. A line without room is cut, with the new warning `page-line-cut`
  ([header and footer](https://pagestone.dev/concepts/templates/#header-and-footer)).
- Two new design tokens: `color.text.heading` colours all headings and the headings of table columns,
  `color.diagram.border` the lines and borders of diagrams. Unset, both print as before
  ([the default design](https://pagestone.dev/concepts/design-tokens/#the-default-design)).
- `render` and `validate` take `--template` with a template's name or the path of its folder
  ([try a folder](https://pagestone.dev/concepts/templates/#try-a-folder)).
- `pagestone templates`, `GET /v1/templates` and the MCP tool `list_templates` list the templates a request may name
  ([the list](https://pagestone.dev/reference/templates/#the-list)).
- A template of your own is made, looked at and checked on the command line, without a setting or a server.
  `template example` writes a finished company design to start from, and `template new` the smallest
  template. `template preview` prints a sample report with cover, tables, charts and diagram in its look, or a
  report of yours. `template check` lists the mistakes with their files and places, such as a font no PDF
  embeds, and warns of names of tokens that do not exist ([make your own template](https://pagestone.dev/getting-started/own-template/),
  [#843](https://github.com/eizedev/pagestone/issues/843)).
- A guide says where each value of a company's Word design goes in a template: colours, font, margins, logo,
  header and footer ([from Word to a template](https://pagestone.dev/getting-started/word-template/),
  [#844](https://github.com/eizedev/pagestone/issues/844)).

### Changed

- **Breaking**: the look of a report comes from a template alone. A request with the field `tokens` is refused, and a
  report on the server that holds them, uploaded ones included, does not print until they are out. Who is
  affected: people who send `tokens` or keep them in a report. What to do: in a request, move the value as it is to
  `template.design`, and the name of a template, if it had one, to `template.extends`. For a report, put the value as
  `design.json`, without a change, into a new template that extends the one the report named, or else the default
  one, and name the new template
  ([upgrading](https://pagestone.dev/upgrading/#tokens-in-requests-and-reports),
  [#842](https://github.com/eizedev/pagestone/issues/842)).
- **Breaking**: the settings `design.file` and `branding.logo`, and the variables `PAGESTONE_DESIGN_FILE` and
  `PAGESTONE_BRANDING_LOGO`, are gone. With one of them set, the server and every command that reads the settings stop and say what to do. Who
  is affected: people who set one. What to do: move the two files into a template, without a change, and
  make it the default template; every report prints as before
  ([upgrading](https://pagestone.dev/upgrading/#the-look-of-every-report)).
- **Breaking**: the problem codes `design-broken`, `branding-invalid` and `branding-unreadable` and the log events
  `design_broken` and `logo_broken` are gone with them. A broken logo still refuses only what shows it, now also a
  header or a footer ([a broken logo](https://pagestone.dev/reference/templates/#a-broken-logo)). Who is affected:
  people whose program or alert looks for one of them. What to do: look for `template-broken` and `template_broken`
  ([upgrading](https://pagestone.dev/upgrading/#codes-and-events)).
- **Breaking**: a design that names first a font no file has makes its template broken, as it made the operator's
  design, and a request that sends such a design is refused. The warning `text-font-unavailable`, with which `tokens` in a request printed in the next font, is gone. Who
  is affected: people who move such `tokens` into a template or to `template.design`. What to do: add the font's files to `fonts.dir`, or start
  the list with another font ([upgrading](https://pagestone.dev/upgrading/#tokens-in-requests-and-reports)).
- The warning `text-too-small` also comes for a small text in the operator's own design, where no warning came before.
- The errors of a large request that is not valid come faster.
- A request that names a report on the server may also name a `template`, which wins over the report's.
- **Breaking**: a [default template](https://pagestone.dev/reference/templates/#the-default-template) that is broken or
  does not exist refuses every print until it is corrected, not only a request that names no template: its look is part
  of each. With only its logo broken, the prints that do not show it go on. Who is affected: people who set
  `templates.default`. What to do: run `pagestone templates` after the update, and correct what it names
  ([upgrading](https://pagestone.dev/upgrading/#default-template-refuses)).
- **Breaking**: the last good state that 0.5 kept of a template in `storage.dir` is not used. Who is affected: people
  who set `storage.dir` and have a broken template at the update; it no longer prints. What to do: check each template
  with `template check` before the update ([upgrading](https://pagestone.dev/upgrading/#last-good-state)).

### Fixed

- A report of headings or pictures alone prints its page numbers and its title at the top of each page, in the font of its
  design. They were missing or came in a font of the machine.

## [0.5.0] - 2027-01-02

### Added

- An operator can give every report their own design and default template: `design.file` names a file with
  design tokens, `templates.default` a template. A report's own tokens win one by one, then the operator's
  print, then the default design's. It holds for REST, the command line, MCP and reports on the server
  ([your company design](https://pagestone.dev/getting-started/company-design/),
  [#792](https://github.com/eizedev/pagestone/issues/792)).
- An operator can add the company's own fonts: `fonts.dir` names a folder with TTF, OTF, WOFF and WOFF2 files,
  and a design names a font by its family. Text, tables, charts and diagrams are measured and printed in it,
  and the PDF embeds it. A character the font lacks prints in a bundled one. Where the copies of the font in all
  diagrams and drawings of a report are over 8 MiB together, these print without it, with the warning
  `report-fonts-too-large`
  ([your own fonts](https://pagestone.dev/concepts/fonts/#your-own-fonts),
  [#316](https://github.com/eizedev/pagestone/issues/316)).
- The logo of a cover can be an SVG file, in a request and as `branding.logo`. It passes the same checks as
  an SVG drawing and fills the logo's frame in its proportions
  ([cover](https://pagestone.dev/reference/layout-blocks/#cover),
  [#213](https://github.com/eizedev/pagestone/issues/213)).
- A line or bar chart takes a `target`, one value with its label. It prints as a thin dashed line with its
  name and value at the end, without points and without a legend entry, and the value axis always reaches
  it. Until now a target had to be a series of its own, which looked like a second measurement
  ([target](https://pagestone.dev/concepts/line-bar-charts/#target),
  [#798](https://github.com/eizedev/pagestone/issues/798)).

### Changed

- **Breaking**, for templates of your own: they run on LiquidJS 10.31.1, which follows Ruby Liquid more
  closely, and some filters and loops print something else without an error. For example, `.5` in a text
  counts as 0 when the template calculates with it, no longer as 0.5. The built-in templates print as before
  ([upgrading](https://pagestone.dev/upgrading-0-4/#template-filters)).
- A running server takes over a changed `branding.logo`. A broken logo no longer stops the start, `render`
  or `validate`: its last good state prints, and without one only a cover that sends no logo of its own fails
  ([the logo](https://pagestone.dev/reference/branding/#the-logo)).
- A key figure says at one look whether its target is met. Below the value stands the target, then a check
  or a cross, then the deviation: `Target 99.90%`, the cross, `−0.18`. The mark and the deviation are green or
  red, and the triangle is gone. The deviation has a real minus sign, and as many digits as it needs not to
  read as zero. A value exactly on its target shows only the check
  ([key figure](https://pagestone.dev/reference/blocks/#key-figure),
  [#800](https://github.com/eizedev/pagestone/issues/800)).
- One value without room no longer hides the values of all bars (`labels`). Only the values that do not fit are
  left out, and the new warning `chart-values-skipped` says how many. A render that fails on warnings
  (`failOn`) now fails for such a chart. Lines and heatmaps print as before
  ([values](https://pagestone.dev/concepts/line-bar-charts/#values),
  [#797](https://github.com/eizedev/pagestone/issues/797)).
- The defaults of `color.status.ok` and `color.status.critical` are darker, `#157554` and `#c62828`, as they
  now colour small text. A design that sets its own needs a contrast of 4.5:1 to the page, and a design with
  a dark page needs to set both ([upgrading](https://pagestone.dev/upgrading-0-4/#from-0-4)).

## [0.4.1] - 2026-12-31

This release changes the docs. Pagestone prints and answers as 0.4.0 does, and an update needs no
other step.

### Changed

- The docs of uploaded reports are two pages: [one for people who upload](https://pagestone.dev/concepts/uploaded-reports/)
  and [one for operators](https://pagestone.dev/concepts/uploads-setup/). The page for operators says when uploads fit and
  when a folder is enough, which rights common setups need, and what the server stores and logs about people. The other one
  now also shows how a pipeline uploads from a Git repository, and how to hide what you took out of a shared report. `pagestone explain`
  links the page for operators ([#831](https://github.com/eizedev/pagestone/issues/831)).

## [0.4.0] - 2026-12-31

### Added

- A running server takes over new, changed and removed templates and reports from `templates.dir` and
  `reports.dir` within about 20 seconds. A render or job that began goes on with the files it began
  with. A broken file keeps its last good state, and a folder that is suddenly empty or cannot be read
  changes nothing. The log names what was taken over and what was not. The new setting
  `folders.reloadMs` changes how often the server looks, and `0` switches it off
  ([changing templates and reports](https://pagestone.dev/concepts/folders/),
  [upgrading](https://pagestone.dev/upgrading-0-3/#changes-count),
  [#793](https://github.com/eizedev/pagestone/issues/793)).
- The new setting `storage.dir` names a folder of the server's own. The server keeps the last good state
  of its templates and reports there, so a file that is broken after a restart still prints as before
  ([after a restart](https://pagestone.dev/concepts/folders/#after-a-restart),
  [#793](https://github.com/eizedev/pagestone/issues/793)).
- A token can get more than `render`: `reports:create`, `reports:change`, `reports:delete` and
  `reports:manage`, or several at once as `user` or `manager`, in `auth.tokens`, `auth.issuers` and
  `token new --scope`. Tokens you have keep exactly the scopes they had
  ([scopes](https://pagestone.dev/reference/tokens/#scopes),
  [#799](https://github.com/eizedev/pagestone/issues/799)).
- A token that replaces another can keep its reports: `owner` in its entry, or `token new --owner`,
  names whose they are ([rotation](https://pagestone.dev/reference/tokens/#expiry-rotation-and-removal),
  [#799](https://github.com/eizedev/pagestone/issues/799)).
- People can upload their own reports and print them by name, over REST and MCP. A report is private until its
  owner shares it, and has versions and a trash. It needs sign-in, `storage.dir` and one line per group, such
  as `"report-users": ["user"]`. New settings are `reports.uploads`, `reports.othersMayChange`,
  `reports.keepVersions`, `reports.trashDays`, `reports.maxStoredBytes` and `reports.maxStored`
  ([uploaded reports](https://pagestone.dev/concepts/uploaded-reports/),
  [#799](https://github.com/eizedev/pagestone/issues/799)).
- A request can name the version of an uploaded report to print, with `reportVersion`
  ([versions](https://pagestone.dev/concepts/uploaded-reports/#versions),
  [#799](https://github.com/eizedev/pagestone/issues/799)).
- MCP clients must reconnect: the tools take `reportVersion`, and a server that takes uploads has more tools
  ([upgrading](https://pagestone.dev/upgrading-0-3/#mcp-uploads),
  [#799](https://github.com/eizedev/pagestone/issues/799)).
- The container image has a folder for `storage.dir`, `/var/lib/pagestone/storage`
  ([in a container](https://pagestone.dev/concepts/uploaded-reports/#in-a-container),
  [#799](https://github.com/eizedev/pagestone/issues/799)).

### Changed

- **Breaking**, for an MCP client that sends several messages in one request: the endpoint takes one message per
  request, as the protocol has since its revision 2025-06-18
  ([upgrading](https://pagestone.dev/upgrading-0-3/#mcp-one-message)).
- **Breaking**, for a report on the server named `versions`: the name is reserved, and a report on the server cannot have it
  ([upgrading](https://pagestone.dev/upgrading-0-3/#versions-reserved),
  [#793](https://github.com/eizedev/pagestone/issues/793)).
- **Breaking**, for `.json` files in a folder below `reports.dir`: the folder is an area now, and the files are
  reports that callers see and print. For example, `monitoring/sla-report.json` is the report
  `monitoring/sla-report`. Before, folders were left out
  ([the folder](https://pagestone.dev/concepts/reports/#the-folder),
  [upgrading](https://pagestone.dev/upgrading-0-3/#report-areas),
  [#793](https://github.com/eizedev/pagestone/issues/793)).
- A broken template in `templates.dir` stops only the requests that use it, with the new code
  `template-broken`. Before, it stopped the server and the command line. The log names every broken
  template with its file and problem (event `template_broken`), and so does `pagestone reports`. Files
  and folders that are no template are left out
  ([a broken template](https://pagestone.dev/reference/templates/#a-broken-template),
  [upgrading](https://pagestone.dev/upgrading-0-3/#broken-template),
  [#812](https://github.com/eizedev/pagestone/issues/812)).

### Fixed

- The 403 for a caller who signed in through an identity provider and lacks a scope no longer names
  Pagestone's scope in `WWW-Authenticate`. An MCP client asked the provider for it, which does not know
  it. The body still names it in `scope`, and a static token's 403 is as before. The
  [setup for Claude Code](https://pagestone.dev/reference/mcp/#signing-in-from-an-mcp-client) and
  the server's start page now name the provider's scopes to ask for ([#719](https://github.com/eizedev/pagestone/issues/719)).

## [0.3.0] - 2026-12-30

### Added

- A report can declare [named values](https://pagestone.dev/concepts/values/), such as a customer, a
  period or a target. `{{customer}}` then stands in any text the report prints, or as the value or
  target of a key figure, and each request gives the values in `values`. The command line takes them
  with `--value` and `--values`. A missing, undeclared or wrongly typed value fails with
  `value-missing`, `value-undeclared` or `value-type`; one the report does not use is the warning
  `value-unused`, and braces that hold no name, such as `{{ customer name }}`, are the warning
  `value-placeholder-invalid`. Messages name a value only where the operator switched on `render.namesInProblems`,
  which covers these names too. A report that declares no values prints as before
  ([#722](https://github.com/eizedev/pagestone/issues/722)).
- A text block can hold [several finished texts](https://pagestone.dev/concepts/values/#pick-one-of-several-texts),
  such as one for a target met and one for a target missed, and a named value picks the one that
  prints. A value without a text fails with `text-choice-missing`
  ([#722](https://github.com/eizedev/pagestone/issues/722)).
- The server can keep [descriptions of reports](https://pagestone.dev/concepts/reports/). The new setting
  `reports.dir` names their folder. A request then gives a report's name with its values and data, over
  REST, as a job and through MCP. On the command line, `--report` takes the name. The
  description decides the design and the checks of the data. `GET /v1/reports`, the MCP tool
  `list_reports` and `pagestone reports` list the reports with what each takes, and the log names the
  report of a request. The start checks every description. A broken one stops only the requests that name
  it, with `report-broken`: the log names each problem at the start, and `pagestone reports` checks a
  folder before a restart. Clients of the MCP server reconnect to see the new tool ([#778](https://github.com/eizedev/pagestone/issues/778)).
- The documentation has a worked example, [monthly service reports](https://pagestone.dev/recipes/service-reports/):
  one PDF per customer, with one command or on a schedule on a server, and a run that stops when the
  data is wrong. The same report is then
  [offered for download](https://pagestone.dev/recipes/web-application/) in a web application and
  [printed in GitLab CI](https://pagestone.dev/recipes/gitlab-ci/)
  ([#721](https://github.com/eizedev/pagestone/issues/721)).

### Changed

- A number in a pivot's heading or in a list of distinct values (`listUnique`) has the decimal mark of
  the report's locale of dates: `1234,5` for `de-DE`, as the values beside it. Before, it printed
  `1234.5`. It is not grouped, so a year stays `2024`. Where the mark is a comma, such a list has `; `
  between its numbers or ranges of numbers: `2,5; 1000`. A text filter with `on: "label"` finds such a
  number as it prints, `1234,5`, and still as `1234.5`
  ([words and locale](https://pagestone.dev/reference/blocks/#words-and-locale),
  [#811](https://github.com/eizedev/pagestone/issues/811)).
- A pivot's sort `{ "field": "Month", "by": "custom" }` without `items` prints, in calendar order for
  month and day names and by label for any other field; `"order": "desc"` reverses it. Before, it failed
  with `block-view` and the issue `sortNoItems`. There is no warning, so forgotten `items` no longer
  stop a report ([upgrading](https://pagestone.dev/upgrading-0-2/#custom-sort),
  [#811](https://github.com/eizedev/pagestone/issues/811)).

### Fixed

- If you build the container image yourself: a file of the docs site's design that arrives damaged or
  not at all is downloaded again, up to five times with growing pauses. Before, the build failed at
  once. The checksum stays mandatory: after the last try the build stops and names the file. The build
  arguments `DOWNLOAD_TRIES` and `DOWNLOAD_PAUSE_MS` change how often and how long,
  and a value that is no whole number stops the build
  ([#776](https://github.com/eizedev/pagestone/issues/776)).

### Security

- `pivotkit-core`, which computes the pivots, is updated from 0.15.1 to 0.18.0 and brings its
  [published security fixes](https://github.com/eizedev/pivotkit/security/advisories).

## [0.2.1] - 2026-12-28

### Fixed

- A line or bar chart whose values are all 0 has a value axis that reads 0 and 1. Before, its numbers
  repeated or were missing. A line of equal values that starts at a `min` or ends at a `max` of that
  value has a number at every grid line
  ([#740](https://github.com/eizedev/pagestone/issues/740)).
- The value beside a long horizontal bar prints whole. Before, it was cut off at the right edge, so a
  number could read as another one. The bars get shorter to make room; a chart too narrow for that
  prints no values ([#743](https://github.com/eizedev/pagestone/issues/743)).
- The legend under a chart prints whole. Before, letters that reach below the line, such as the g in
  Störungen, could lose their lower part
  ([#795](https://github.com/eizedev/pagestone/issues/795)).
- A pie with `share` whose slices are all 0, such as a month without tickets, prints without slices
  and with the warning `pie-all-zero`. Before, the render failed with `chart-value`, and in a columns
  block with `internal-error` ([#760](https://github.com/eizedev/pagestone/issues/760)).
- A key figure in percent shows its deviation from the target without the percent sign: `+0.03` for
  `99.93%` against `99.90%`. The difference is in percentage points, not in percent
  ([#796](https://github.com/eizedev/pagestone/issues/796)).
- The slices of a `pie` diagram and the bars and lines of an `xychart-beta` diagram take the chart
  colours of the design, instead of shades that hardly showed on the page
  ([diagrams](https://pagestone.dev/concepts/diagrams/#the-design),
  [#756](https://github.com/eizedev/pagestone/issues/756)).
- No empty page follows a block that fills its page to the last line, when a page break or
  `newPagePerSection` ends that page ([#761](https://github.com/eizedev/pagestone/issues/761)).

## [0.2.0] - 2026-12-27

0.1 gets no more fixes, and an image or a package pinned to `0.1` stays there:
[take 0.2](https://pagestone.dev/upgrading-0-1/#take-0-2).

Before you update a server that others use:

- **If your reports have diagrams,** print one of each kind and look at it. They look different, and
  one with more than 500 connections or more than 100 nested groups fails now.
- **If your renders fail on warnings,** with `render.failOn` set to `warning` or with
  `--fail-on warning`, a report whose diagram has a link may fail now. With 0.1.1, some links were
  left out without a warning, such as one in a label. Now they give the new warning
  [`diagram-content-dropped`](https://pagestone.dev/reference/problems/#diagram-content-dropped).
  Only a render finds it: `validate` draws no diagrams.
- **If a script looks for the warning `table-too-wide`,** let it look for the new
  [`table-split`](https://pagestone.dev/reference/problems/#table-split) too. Some tables that
  warned with 0.1.1 fit now, in smaller text and without a warning.
- **If you raised `limits.budget.pages`, or print on pages larger than A4 or in very small type,**
  render your largest report once. A new limit counts its text, and a report over it fails with
  `report-too-large`.
- **If your reports hold HTML texts, SVG drawings or JPEG pictures from other programs,** check one of
  each with `validate`. A few unusual ones are refused now.
- **If a caller of your server pauses for more than 60 s in the middle of an answer,** raise the new
  setting `server.stallTimeoutMs`. Otherwise the server ends that answer.
- **If `pagestone install-browser` downloads from a mirror,** write its address with `http://` or
  `https://`. Any other address is refused now.

[Upgrading](https://pagestone.dev/upgrading-0-1/#from-0-1) has the steps.

### Security

Update a server that takes requests from others. Some limits were checked too late, or did not count
what a small request can cost: it could keep the server busy or end it. And some messages could show
a password or a token from your own settings.

- **Breaking**, for reports with very much text in tables: the new limit
  `limits.budget.totalOtherTextBytes` counts the bytes of the text outside text blocks over the whole
  report. The default is 2 MiB, more than 100 pages of A4 hold in type of 5 pt. Larger pages or a
  raised `limits.budget.pages` can hold more. A report over it fails with `report-too-large`.
  [What to do](https://pagestone.dev/upgrading-0-1/#text-limits)
- A heatmap whose values are nearly equal, such as 0.3 and 0.1 + 0.2, no longer keeps the render from
  ending. Nor does a line or bar chart with such values that sets an end of its value axis.
- The text of a table or a pivot counts towards the limit of its block before the block is built, so
  one over it is refused at once.
- A pivot with very many spellings of month or weekday names, or with very long text in a number
  format, no longer holds up the server. A field with more than 500 spellings of such names sorts
  from A to Z.
- The limits of an HTML text block hold while its HTML is read, so a text over them is refused at
  once.
- **Breaking**, for unusual HTML texts: an element with more than 1,000 attributes, or a text with
  more than 1,000 `option` and `slot` elements, is refused with `text-too-complex`. A `col` or
  `colgroup` counts as many text elements as it spans columns, towards
  `limits.budget.totalTextElements`. [What to do](https://pagestone.dev/upgrading-0-1/#refused-inputs)
- The cost of a drawing counts each `<style>` rule as the print browser applies it, also a rule that
  selects the root by its size.
- **Breaking**, for unusual pictures: a drawing with an element inside a `<style>` element, and a JPEG
  whose header breaks the format before its size, are refused with `block-image`. The size of a JPEG
  is read from the same place as the print browser reads it.
  [What to do](https://pagestone.dev/upgrading-0-1/#refused-inputs)
- A very long number or a long run of spaces in a drawing, such as in its `width` or a dash array, is
  read in one pass, so the drawing is checked or refused at once.
- The engine refuses a print browser with one of four more switches that weaken its sandbox:
  `--in-process-gpu`, `--renderer-cmd-prefix`, `--no-zygote-sandbox` and
  `--disable-webnn-compiler-sandbox`. This matters only if a script of yours starts the browser.
- A text in the settings where a group such as `auth` belongs is no longer quoted in the error, since
  it may be a token.
- `pagestone install-browser` leaves out the whole password of a mirror's or a proxy's address, also
  one with an `@` or a `/` in it.
- **Breaking**, for a mirror whose address does not start with `http://` or `https://`:
  `pagestone install-browser` refuses it before the install starts, with `browser-install`, and the
  message does not show it. [What to do](https://pagestone.dev/upgrading-0-1/#refused-inputs)

### Added

- A section can print on landscape pages in a portrait report, such as for a wide table:
  `"orientation": "landscape"` in the section. It starts on a new page, and page numbers run on. In
  `report-landscape`, `"orientation": "portrait"` does the reverse
  ([landscape sections](https://pagestone.dev/reference/schemas/#landscape-sections)). A template of
  your own turns sections once it marks them and sets the new `turnsSections`
  ([how](https://pagestone.dev/concepts/templates/#writing-a-template)); until then, such a section
  prints on the template's page, with the new warning
  [`section-not-turned`](https://pagestone.dev/reference/problems/#section-not-turned)
  ([#46](https://github.com/eizedev/pagestone/issues/46)).
- An invoice can show the net amount of each tax rate. Write `{net}` into the label `tax` of a
  [`lineitems`](https://pagestone.dev/reference/blocks/#line-items) block: `VAT {rate} on {net}`
  prints "VAT 7% on €740.00". A label without it prints as before
  ([#734](https://github.com/eizedev/pagestone/issues/734)).
- A diagram can show JSON or YAML data, with `json` or `yaml` as its first line
  ([#513](https://github.com/eizedev/pagestone/issues/513)).
- The documentation has a recipe that [makes an e-invoice](https://pagestone.dev/recipes/e-invoice/)
  (ZUGFeRD, Factur-X) from one file of invoice data, with a script beside Pagestone and an open
  source library ([#52](https://github.com/eizedev/pagestone/issues/52),
  [#731](https://github.com/eizedev/pagestone/issues/731)).
- A request can refuse blank values and too few rows, so such data stops a report that runs
  unattended instead of printing. `required` on a column in `types` asks for a value in every row,
  and `minRows` on a data set for a least number of rows. Both are optional; without them nothing
  changes ([checks](https://pagestone.dev/concepts/data/#checks)).
- A new page shows how to [print without a server](https://pagestone.dev/getting-started/without-a-server/):
  one command from a script, and what each way of running Pagestone needs
  ([#721](https://github.com/eizedev/pagestone/issues/721)).

### Changed

- **Breaking**, for reports with diagrams: they are drawn with Mermaid 13 instead of 12 and look
  different. Colours, font and text size still come from your design, long labels fit in more kinds
  of diagram, and a large flowchart is drawn in less than half the time
  ([#513](https://github.com/eizedev/pagestone/issues/513)).
  [What to do](https://pagestone.dev/upgrading-0-1/#diagrams-are-drawn-with-mermaid-13)
  - A diagram with more than 500 connections, such as the messages of a sequence diagram, or with more
    than 100 nested groups is refused.
  - A link that Mermaid reads prints without its address, with a warning. A link in an unusual
    spelling can lack the warning. A `click` with an address no longer fails the render.
  - Mermaid 13 brings no ELK layout. Flowcharts print with its usual layout, also one that asks for
    ELK with `flowchart-elk` or `layout: elk`, so boxes and lines can stand in other places.
  - A mind map with `::icon` lines prints the names of the icons.
- **Breaking**, for callers that look for the warning `table-too-wide`: a table that is too wide for
  its page prints in smaller text, down to 7.5 pt, instead of breaking a number or a date. Where that
  is not enough, its columns print in several parts, one below the other, and it warns with
  `table-split` ([#694](https://github.com/eizedev/pagestone/issues/694)).
  [What to do](https://pagestone.dev/upgrading-0-1/#a-wide-table-warns-with-table-split)
  - A pivot and line items print in smaller text too, but not in parts.
  - A table block that printed without a warning keeps its text size.
  - **Breaking** also for templates of your own that
    [name their `page`](https://pagestone.dev/concepts/templates/#writing-a-template): they print wide
    tables this way too. Keep their cells at the design's text size and padding, since the columns are
    measured with them.
  - The new page [Wide and long tables](https://pagestone.dev/concepts/tables/) and the example
    `wide-tables` show each step.
- A click or a tap on a picture of the documentation, on the website and under `/docs/` in the
  container image, opens it alone, with pinch zoom on a phone
  ([eizedev/brand#43](https://github.com/eizedev/brand/pull/43)).

### Fixed

- **Breaking**, for callers that pause longer than 60 s in the middle of an answer: an answer that a
  caller stops taking no longer holds its memory and its place on the server. After 60 s without any
  of it taken, the server closes the connection. The log line then has the `reason`
  `stalled`. A download may take longer than that as long as it goes on. The new setting
  [`server.stallTimeoutMs`](https://pagestone.dev/reference/rest-api/#connections) sets the time:
  raise it for callers that pause longer.
  [What to do](https://pagestone.dev/upgrading-0-1/#stalled-answers)
- A caller that leaves while its [access
  token](https://pagestone.dev/reference/tokens/#openid-connect) is checked no longer keeps a place
  for new jobs until the server restarts.
- Jobs that finish at the same time no longer store more than
  [`jobs.maxStoredBytes`](https://pagestone.dev/reference/rest-api/#jobs) together. The one without
  room fails with `jobs-store-full`, as one that finishes later does. The PDF of a job that is
  removed or expires during its download counts until the download ends.
- The SBOM of the container image now also lists the packages inside the builds of Mermaid and
  ECharts, so a vulnerability scan covers them ([#674](https://github.com/eizedev/pagestone/issues/674)).
- Architecture diagrams with a group, and `swimlane-beta`, `eventmodeling` and `zenuml` diagrams, are no
  longer refused ([#513](https://github.com/eizedev/pagestone/issues/513)).
- A Markdown text with an indented code block that starts like a table is no longer refused with
  `text-table-too-large` because of the lines below it
  ([#718](https://github.com/eizedev/pagestone/issues/718)).
- A line or bar chart that sets `valueAxis.min` or `valueAxis.max` numbers its outermost grid line
  also where the axis holds 0. Beside horizontal bars with long numbers, the end you set keeps its
  number, except in a very narrow chart ([#711](https://github.com/eizedev/pagestone/issues/711)).
- The label of a value no longer prints over the title of the value axis, as that of a tall first
  bar did: the title moves up, and the plot gives the room ([#732](https://github.com/eizedev/pagestone/issues/732)).
- The total of an invoice keeps its amount and currency on one line in a narrow column: its column
  gets the room of the larger size the `invoice` template prints it in. Where that does not fit,
  the whole block prints in smaller text, the total in the same size as its other rows
  ([#741](https://github.com/eizedev/pagestone/issues/741)).
- The rows of a table count towards the [pages of a
  report](https://pagestone.dev/concepts/limits/#the-print-budget) before it prints with every page
  size a design can set.

## [0.1.1] - 2026-12-22

If your renders fail on warnings, with `render.failOn` set to `warning` or with
`--fail-on warning`, a report that printed with 0.1.0 may fail now. Two warnings are the reason:
[`table-too-wide`](https://pagestone.dev/reference/problems/#table-too-wide) is new, and
[`text-content-dropped`](https://pagestone.dev/reference/problems/#text-content-dropped) also counts
links that lose their address. Both show a page that was already poor before.

### Security

Update a server that takes requests from others. In 0.1.0, two limits on tables were checked too
late: a small request could keep the server busy, and it answered nothing else meanwhile. Both are
now checked first ([#714](https://github.com/eizedev/pagestone/pull/714)).

- A table block that names the same column many times over many rows was formatted in full before
  the print budget refused it. On a laptop, that held the server for more than a second.
- A Markdown table of one column whose delimiter row has no pipe was built in full before its cell
  limit refused it. On a laptop, that held the server for about half a second and took about
  350 MiB of memory.

An unusual Markdown text that printed with 0.1.0 can be refused now, with `text-table-too-large`.
It has a table like the one above, even a short one. Right below it, without a blank line,
come about 20,000 lines of something else, such as a quote or a heading with its text. An indented
code block that starts like such a table counts the same way. A blank line after the table, or
after the start of the code block, avoids it. So does a higher
[`limits.text.tableCells`](https://pagestone.dev/concepts/text/#limits), up to 60,000.

### Added

- Examples to start from. `pagestone example` writes the files of a showcase into the current
  folder, a CSV file and a request with a report and a design, and names the command that prints
  it. `pagestone example --list` names the others. The new page
  [Examples](https://pagestone.dev/getting-started/examples/) offers every example's files and its
  finished PDF ([#695](https://github.com/eizedev/pagestone/issues/695)).
- The same examples on the [start page](https://pagestone.dev/reference/mcp/#the-start-page) of a
  server without sign-in: a click prints one and shows the PDF. Whoever reaches such a server can
  have it print them under `/examples/`, and it keeps each PDF until it stops. The new setting
  `server.examples` set to `off` takes them away, and so does `server.startPage` set to `off`. If a
  proxy signs callers in only on some paths, let it cover `/examples/` too
  ([#695](https://github.com/eizedev/pagestone/issues/695)).
- A table, a pivot or a list of line items that is too wide for its page warns with the new code
  [`table-too-wide`](https://pagestone.dev/reference/problems/#table-too-wide) when a number or a
  date may break across lines. The message says whether a landscape page would hold it. A render
  that fails on warnings fails on this one too.
- The documentation [compares Pagestone with other tools](https://pagestone.dev/compare/), such as
  Gotenberg, Typst and JasperReports, and says when another one is the better choice
  ([#676](https://github.com/eizedev/pagestone/issues/676)).
- The README and the documentation's start page show the printed pages of the showcase, right after
  how a report is made, and a measured render time
  ([#676](https://github.com/eizedev/pagestone/issues/676)).
- The documentation says how to [go back after an update](https://pagestone.dev/upgrading/#way-back)
  and how to [check `pagestone mcp` by hand](https://pagestone.dev/reference/mcp/#check), without
  an AI client.

### Changed

- [Getting started](https://pagestone.dev/getting-started/#try-it) opens with the quickest way to a
  first PDF: with Docker, on an
  [older host or NAS](https://pagestone.dev/getting-started/#older-host-or-nas) without user
  namespaces and seccomp, with Docker Compose or with npm. A server started with Docker or Docker
  Compose prints the showcase after a click on its start page; with npm, `pagestone example` writes
  its files. The README has the lines for Docker and links the other ways
  ([#681](https://github.com/eizedev/pagestone/issues/681),
  [#686](https://github.com/eizedev/pagestone/issues/686)).
- The docs say who can reach a server without sign-in on `127.0.0.1`: before Docker 28 also other
  machines on the same network segment.
- The quick start shows how to change the server's port and how to send a job, and the
  [design tokens](https://pagestone.dev/concepts/design-tokens/#the-format) page how a hex colour
  becomes components ([#636](https://github.com/eizedev/pagestone/issues/636)).
- The hint of a problem about a limit helps its reader. On the command line, it names the
  environment variable to set. For a setting at its
  [ceiling](https://pagestone.dev/reference/configuration/#ceilings), it says that raising is not
  possible. The limits of data, charts and blocks have a hint too. For `report-too-large`, it names
  a table's `limit`. The hint of `block-column-missing` points at the name to correct and at
  `render.namesInProblems`. The advice of `report-too-large`, `block-too-large` and the `text-`
  limits moved from the message to the hint.
- [llms.txt](https://pagestone.dev/llms.txt) gives each page except the decision records a
  summary of one line, lists those records as optional, and says that the container also runs on
  older hosts without user namespaces and seccomp.
- The npm package has keywords for npm's search, and on GitHub the page of each version of the
  container image shows its description.
- The footer of the documentation, on the website and under `/docs/` in the container image,
  links [more projects by eizedev](https://eize.dev/).
- In Markdown, a link reference finds its definition only when both have the same kind of space, as
  CommonMark says. With a non-breaking space in only one of them, the reference prints as written.
- Messages after a first mistake say more. A request that is not JSON names the line and column of
  the error where they are known, on the command line and in the REST answer. When the data lacks a
  column the request names, the hint names the delimiter the CSV seems to use. An empty request and
  an output folder that does not exist are named in words. `pagestone example` says when the print
  browser is missing, and which texts do not follow the data file. `get_schema` says that `block`
  needs `document` `report`: MCP clients must reconnect to see its new description.

### Fixed

- A link in a text whose address the PDF cannot hold, such as an invalid one or a `mailto` link
  with a field like `attach`, lost its address without a word. The warning `text-content-dropped`
  now counts it. A render that fails on warnings fails on this one too.
- Charts and diagrams take every font name the design tokens take, such as `Univers Next Pro 2.0`
  or a name in Japanese. Before, such a design failed with `chart-design` or `diagram-design`.
- A drawing or a diagram with a backslash or `url(` in a label, an id or a class, such as
  `aria-label="C:\temp"`, is no longer refused.
- The licence list of Mermaid's browser build names every package with its version, and the four
  packages inside `roughjs` with their licences.
- A stop during the automatic install of the print browser (`browser.autoInstall`) ends the command
  line. Before, it could go on and print.
- The [log](https://pagestone.dev/reference/operations/#lines) names the configured `issuer` an
  access token was checked against also on a 401, and on a 503 while its keys are not read, so you
  see which issuer's settings to check. These lines have no `subject`: to count the
  requests that signed in with an access token, look for `subject`, not `issuer`
  ([#620](https://github.com/eizedev/pagestone/issues/620)).
- The log has a new line, `job_not_removed`, when the server could not remove the PDF of an MCP
  client that left before it got the link
  ([#353](https://github.com/eizedev/pagestone/issues/353)).
- The entry of `chart-option` says what leads to it: a page too narrow for the chart.
- The [start page](https://pagestone.dev/reference/mcp/#the-start-page) of a server with OpenID
  Connect issuers shows an MCP client's configuration without a token: the client signs in through
  the provider. If the server has static tokens too, a second configuration shows where the token
  goes. On a phone the page no longer scrolls sideways
  ([#685](https://github.com/eizedev/pagestone/issues/685)).

## [0.1.0] - 2026-12-20

The first release. Pagestone turns prepared content into a branded multi-page PDF: you send the
data, text and pictures, a description of the report and, if you like, a design, and get a PDF
back. It runs as a command line, a REST service and an MCP server for AI clients, from the npm
package `pagestone` or the container image `ghcr.io/eizedev/pagestone`. Until 1.0.0 a minor
release may break things; [versioning](https://pagestone.dev/versioning/) says what counts as a
break.

### Added

- **Reports.** Sections of [blocks](https://pagestone.dev/reference/blocks/): headings, text from
  Markdown or HTML, key figures, tables, pivot tables, charts drawn on the server, Mermaid
  diagrams, pictures, addresses and invoice lines. Built-in
  [templates](https://pagestone.dev/reference/templates/) for reports, SLA reports, invoices and
  documentation, and the operator's own templates.
- **Design.** Colours, fonts, sizes and the page as
  [design tokens](https://pagestone.dev/concepts/design-tokens/), fonts embedded in every PDF, and
  the [locale](https://pagestone.dev/concepts/locale/) set per aspect, never taken from the
  machine.
- **Checks before printing.** Every part of a request has a JSON Schema, and a bad request is
  answered with every error, its path and a hint. A report that prints but looks poor comes with
  warnings; the [problems](https://pagestone.dev/reference/problems/) page and
  `pagestone explain <code>` say what to do about each.
- **Interfaces.** The [command line](https://pagestone.dev/reference/cli/) `pagestone`, the
  [REST service](https://pagestone.dev/reference/rest-api/) `pagestone-server` with an OpenAPI
  document, jobs and signed webhooks, and the [MCP server](https://pagestone.dev/reference/mcp/).
  The same request gives the same PDF on each, apart from its creation date.
- **Running it.** The npm package for Node.js 24 from 24.15, or Node.js 26 or later, and the
  [container image](https://pagestone.dev/getting-started/container/) for amd64 and arm64,
  rebuilt every week with Debian's fixes. Sign-in with API tokens or OpenID Connect, limits on
  parallel renders, input and render time, and
  [branding](https://pagestone.dev/reference/branding/), so the service and its PDFs carry the
  operator's name.
- **Security and network.** The [security baseline](https://pagestone.dev/security/) lists each
  promise with the code that keeps it and its test. Chromium prints with its sandbox, JavaScript
  off and every request blocked. Pagestone sends nothing home and makes no connection by default.
  It connects to the OpenID Connect issuers the operator configures, and to a job's webhook once
  the operator switches webhooks on. Pagestone downloads the print browser only after a yes or the
  operator's setting ([network requests](https://pagestone.dev/network-requests/)).
- **Check what you install.** The npm package carries provenance
  ([check the package](https://pagestone.dev/getting-started/quick-start/#verify)); the image is
  signed with cosign and carries provenance and an SBOM
  ([container image](https://pagestone.dev/getting-started/container/)).

### Thanks

- The pointer to the branding defaults in the repository's source index
  ([#144](https://github.com/eizedev/pagestone/pull/144), thanks @AndresBarriosProgramacion26).
