# Changelog

All notable changes to Pagestone are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Pagestone follows
[Semantic Versioning](https://semver.org/) as
[Versioning](https://pagestone.dev/versioning/) describes.

## [Unreleased]

The first release. Pagestone turns prepared data into a branded multi-page PDF, through a command
line, a REST service and an MCP server, as an npm package and a container image.

### Added

#### What goes in

- A [render request](https://pagestone.dev/reference/schemas/): a report schema (sections and
  blocks), optional design tokens, a template by name, data sets and the locale. Every part has a
  JSON Schema, and a bad request is answered with every error, its path and a hint.
- [Data sets](https://pagestone.dev/concepts/data/) in JSON or CSV, inline or as files, with
  column types, exact decimals and limits on their size. The warning `data-delimiter` says when a
  CSV reads as one column that another delimiter would split.
- [Text](https://pagestone.dev/concepts/text/) from Markdown or HTML fragments, sanitised to a
  fixed allowlist. The warning `text-content-dropped` counts what sanitising removed.
- [Pictures](https://pagestone.dev/reference/blocks/#image) as PNG, JPEG or SVG, sent in the
  request.

#### What comes out

- [Blocks](https://pagestone.dev/reference/blocks/): `heading`, `text`, `kpi` (a key figure with
  its target), `table` (selected, sorted, formatted rows with an exact total), `pivot` (a
  [pivotkit](https://github.com/eizedev/pivotkit) view), `chart`, `diagram`, `image`, `svg`,
  `address`, `keyvalue` and `lineitems` (invoice lines with tax per rate that add up).
- [Layout blocks](https://pagestone.dev/reference/layout-blocks/): `columns`, `pagebreak` and
  `cover`, with an optional logo on the cover.
- [Charts](https://pagestone.dev/concepts/charts/): line, bar, pie, gauge and heatmap, drawn by
  ECharts on the server as SVG in the colours and fonts of the design.
- [Diagrams](https://pagestone.dev/concepts/diagrams/) from Mermaid, drawn in the design.
- [Templates](https://pagestone.dev/reference/templates/) `report`, `report-landscape`, `sla`,
  `invoice` and `documentation`, and the operator's own templates from a folder
  (`templates.dir`). The invoice is a designed PDF, not an e-invoice.
- [Design tokens](https://pagestone.dev/concepts/design-tokens/) in the DTCG format for colours,
  fonts, sizes and the page, each [named](https://pagestone.dev/reference/design-tokens/) with its
  CSS property.
- [Locale per aspect](https://pagestone.dev/concepts/locale/): language, numbers, dates and time
  zone separately, never taken from the machine.
- [Bundled fonts](https://pagestone.dev/concepts/templates/): Inter and JetBrains Mono for Latin
  text, and DejaVu Sans for Greek, Cyrillic, Hebrew and symbols, embedded in each PDF. Diagrams and
  SVG drawings carry only the body font. A design that names another family first warns with
  `text-font-unavailable`.
- [Warnings](https://pagestone.dev/reference/problems/) beside the PDF when a report prints but
  looks poor, and errors with a code only when it cannot print. Every code is on the problems page
  and in `pagestone explain <code>`, with the exit code and HTTP status it leads to.
  `--fail-on warning` and `render.failOn` make warnings fail.

#### Interfaces

- The [command line](https://pagestone.dev/reference/cli/) `pagestone`: `render`, `validate`,
  `explain`, `install-browser`, `token new` and `mcp`, with exit codes for scripts and JSON output.
- The [REST service](https://pagestone.dev/reference/rest-api/) `pagestone-server` under `/v1`,
  with an OpenAPI document, its JSON Schemas, errors as RFC 9457 Problem Details,
  [jobs](https://pagestone.dev/reference/rest-api/#jobs) for large reports and signed
  [webhooks](https://pagestone.dev/reference/webhooks/) when a job ends.
- The [MCP server](https://pagestone.dev/reference/mcp/) for AI clients, over standard input and
  output or HTTP, with the tools `validate_report`, `render_report`, `get_schema`, `start_job`,
  `get_job` and `cancel_job`.
- The same request gives the same PDF on every interface, apart from the creation date in its
  metadata.

#### Running it

- The npm package `pagestone` for Node.js 24 from 24.15, or Node.js 26 or later. It downloads the
  print browser only with consent: a yes in a terminal, `browser.autoInstall` or
  `pagestone install-browser`.
- The [container image](https://pagestone.dev/getting-started/container/)
  `ghcr.io/eizedev/pagestone` for amd64 and arm64, with the browser, signed, with provenance and
  an SBOM, rebuilt weekly with Debian's fixes. A Compose file runs it hardened and starts the
  server again after it exits. An untested
  [Kubernetes](https://pagestone.dev/getting-started/kubernetes/) manifest shows the same settings.
- Sign-in with static API tokens or OpenID Connect access tokens from up to 10 issuers
  ([tokens](https://pagestone.dev/reference/tokens/)).
- Renders run in slots sized to the container's memory, with a bounded wait list, a time limit for
  every render, and limits on input and on what a report prints
  ([limits](https://pagestone.dev/concepts/limits/)).
- [Settings](https://pagestone.dev/reference/configuration/) in a configuration file or as
  `PAGESTONE_` environment variables, each limit with a ceiling, and
  [branding](https://pagestone.dev/reference/branding/), so the service, its answers and its PDFs
  carry the operator's name instead of Pagestone's.
- One log line per event, as JSON or text, with no content of a request
  ([operations and logs](https://pagestone.dev/reference/operations/)).

#### Security

- The [security baseline](https://pagestone.dev/security/) lists each promise with the code that
  enforces it and the test that proves it. Nothing a caller sends over REST or MCP runs code, reads
  a file or reaches the network, apart from a job's webhook once the operator switches webhooks on.
  The command line reads a data file only when `--data` names it
  and it lies under the root folder.
  [SECURITY.md](https://github.com/eizedev/pagestone/blob/main/SECURITY.md) says what counts as a
  vulnerability and how to report one.
- Chromium prints with its sandbox, JavaScript off and every request blocked, and every finished
  PDF is checked before it is returned ([printing](https://pagestone.dev/concepts/printing/)).
- Pagestone works offline and makes no connection the operator did not configure
  ([network requests](https://pagestone.dev/network-requests/)).

