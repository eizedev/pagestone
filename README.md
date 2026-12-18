<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg">
    <img src="assets/header-light.svg" alt="Pagestone" height="90">
  </picture>
</p>

<h3 align="center">Data in. Branded PDF out.</h3>

Self-hosted report engine: send JSON or CSV data, Markdown or HTML text, a report schema and design
tokens, and get back a branded multi-page PDF. REST, CLI and MCP, ECharts and Mermaid charts,
sandboxed headless Chromium. MIT.

Pagestone works offline (the container image needs no download), phones home to nobody, and the
service and its PDFs take your name and design instead of its own.
It is for reports, SLA reports, invoices, documentation, and any other document that starts as data.

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/flow-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/flow-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="Scripts, applications and AI clients send data, text, a report schema and design tokens in one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.">
</picture>

A page of the PDF, and where each part comes from: the content is made of [blocks](docs/reference/blocks.md) of your report, the look comes from your design.

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/page-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/page-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/page-dark.svg">
  <img src="docs/images/page-light.svg" alt="A page of a PDF from Pagestone and where each part comes from. The design comes from the template and design tokens. Text is Markdown or HTML. Tables, pivots and charts read JSON or CSV data. Key figures, pictures in PNG, JPEG or SVG and Mermaid diagrams are sent in the report.">
</picture>

## Status

Pagestone is in early development. Nothing is released yet; 0.1.0 is the first release. The
[milestones](https://github.com/eizedev/pagestone/milestones) show the plan.

## Learn more

- [Documentation](https://pagestone.dev)
- [What Pagestone is and is not](PRODUCT.md)
- [Versioning](docs/versioning.md) and [decision records](docs/decisions/index.md)
- [Network requests](docs/network-requests.md): every connection Pagestone makes
- [Contributing](CONTRIBUTING.md) and [security](SECURITY.md)

## Licence

The code is [MIT](LICENSE). The logo, icon and images in [`assets/`](assets/) are by eizedev under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), made in
[eizedev/brand](https://github.com/eizedev/brand).
