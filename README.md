<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg">
    <img src="assets/header-light.svg" alt="Pagestone" height="90">
  </picture>
</p>

<h3 align="center">Data in. Branded PDF out.</h3>

Pagestone is a self-hosted report engine. You send your content (data, text and pictures), a
description of the report and, if you like, your design, and you get back a branded multi-page PDF.
It runs on your server, you call it by REST, the command line or MCP, and it is MIT-licensed.

Pagestone works offline (the container image needs no download) and [connects only where its operator tells it to](docs/network-requests.md).
The service and its PDFs carry your name and design, not Pagestone's.
Use it for reports, SLA reports, invoices, documentation and any other document that starts as data.
It prints whatever it can and warns you when something looks poor. It fails only on real problems,
each with a code [explained in the docs](docs/reference/problems.md).

How a report is made:

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/flow-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/flow-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.">
</picture>

Where each part of a page comes from: the content is the [blocks](docs/reference/blocks.md) of your report, and the look comes from your design.

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/page-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/page-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/page-dark.svg">
  <img src="docs/images/page-light.svg" alt="A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.">
</picture>

## Quick start

0.1.0 is not on npm yet. Until it is, build the package from a checkout, as
[CONTRIBUTING.md](CONTRIBUTING.md#set-up) says, or the container image as its
[page](docs/getting-started/container.md) shows.

With Node.js 24 from 24.15, or Node.js 26 or later:

```bash
npm install --global pagestone
```

The [quick start](docs/getting-started/quick-start.md) writes a first request and prints it with
the command line, the REST service and an MCP client. The
[container image](docs/getting-started/container.md) brings the print browser and needs no Node.js.

The npm package brings no print browser. When it is missing, also after an update, `render` asks
in a terminal whether to download it, then goes on. Scripts and servers download nothing unless you
set `PAGESTONE_BROWSER_AUTO_INSTALL=true` or run `pagestone install-browser`
([the print browser](docs/reference/cli.md#the-print-browser)). On Linux, the browser also needs
[system libraries](docs/reference/cli.md#libraries-on-linux).

## Status

Pagestone is at 0.x: a minor release may break things, each break marked in the changelog
([versioning](docs/versioning.md)). The [milestones](https://github.com/eizedev/pagestone/milestones)
show the plan.

## Learn more

- [Documentation](https://pagestone.dev), and for AI agents [llms.txt](https://pagestone.dev/llms.txt)
- [What Pagestone is and is not](PRODUCT.md), and how it works [in a chain](docs/concepts/chain.md) with other tools
- [Versioning](docs/versioning.md) and [decision records](docs/decisions/index.md)
- [Network requests](docs/network-requests.md): every connection Pagestone makes
- [Security baseline](docs/security.md): what Pagestone guarantees, each promise with its test
- [Contributing](CONTRIBUTING.md) and [security](SECURITY.md)

## Licence

The code is [MIT](LICENSE). The logo, icon and images in [`assets/`](assets/) are by eizedev under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), made in
[eizedev/brand](https://github.com/eizedev/brand).
