<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg">
    <img src="assets/header-light.svg" alt="Pagestone" height="90">
  </picture>
</p>

<h3 align="center">Data in. Branded PDF out.</h3>

<p align="center"><a href="https://pagestone.dev/getting-started/quick-start/"><b>Quick start</b></a> ·
<a href="https://pagestone.dev/">Documentation</a> ·
<a href="https://github.com/eizedev/pagestone/releases">Releases</a> ·
<a href="https://github.com/eizedev/pagestone/discussions">Discussions</a></p>

<p align="center"><a href="https://github.com/eizedev/pagestone/actions/workflows/ci.yml"><img src="https://github.com/eizedev/pagestone/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a></p>

Pagestone is a self-hosted report engine. You send your content (data, text and pictures), a
description of the report and, if you like, your design, and you get back a branded multi-page PDF.
You call it by REST, the command line or MCP.

It runs as an npm package or a container; the container also on
[older hosts such as a NAS with Linux 4.4](https://pagestone.dev/getting-started/#older-host-or-nas),
without user namespaces and seccomp. Pagestone works offline and
[connects only where its operator tells it to](https://pagestone.dev/network-requests/), and the PDFs
carry your name and design, not Pagestone's. Use it for reports, SLA reports, invoices and any other
document that starts as data. A [pivot block](https://pagestone.dev/reference/blocks/#pivot) prints
a view saved in [pivotkit](https://pivotkit.eize.dev/), the pivot report builder, whose engine is
included.

<table align="center">
  <tr>
    <td><a href="examples/showcase.pdf"><img src="test/golden/references/showcase-1.png" width="300" alt="Page 1 of a printed report on three solar parks: three key figures with their targets, a short text, a stacked bar chart of the energy per month and a list of next steps."></a></td>
    <td><a href="examples/showcase.pdf"><img src="test/golden/references/showcase-2.png" width="300" alt="Page 2 of the same report: a line chart of the energy produced against the plan, and a table with a row per month and a total."></a></td>
  </tr>
</table>

One JSON request and one CSV file made [this PDF](examples/showcase.pdf):
[Examples](https://pagestone.dev/getting-started/examples/) has the files. A far larger report, 88
pages with 20,000 table cells, takes 1.0 s on 1 CPU with 1 GiB of memory
([measured in December 2026](https://pagestone.dev/reference/operations/#the-measurement)).

[Compared with other tools](https://pagestone.dev/compare/) says when Pagestone fits and when another
tool is the better choice.

## Try it

Start the server with Docker:

```bash
mkdir -p pagestone-try && cd pagestone-try
curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.1.0/docker/seccomp.json
docker run --rm -p 127.0.0.1:8080:8080 \
  --cap-drop ALL --security-opt no-new-privileges \
  --security-opt seccomp=seccomp.json \
  -e PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true \
  ghcr.io/eizedev/pagestone:0.1
```

Once it says `ready`, print an example in a second terminal:

```bash
mkdir -p pagestone-try && cd pagestone-try
curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.1.0/examples/sla.json
curl -f -H 'Content-Type: application/json' --data-binary @sla.json \
  http://127.0.0.1:8080/v1/render -o sla.pdf
```

Open `pagestone-try/sla.pdf`: a report with a cover, key figures, a chart and tables. This server has no sign-in:
[who can reach it](https://pagestone.dev/getting-started/#try-it).

Other ways to a first PDF:

- [An older host or NAS](https://pagestone.dev/getting-started/#older-host-or-nas), where Docker answers "seccomp is not enabled in your kernel" or the server stops with `browser-sandbox`
- [Docker Compose](https://pagestone.dev/getting-started/#docker-compose), hardened as for real use
- [npm](https://pagestone.dev/getting-started/#npm), with Node.js 24 from 24.15, or Node.js 26 or later: `npm install --global pagestone`
- [Kubernetes](https://pagestone.dev/getting-started/kubernetes/), an untested example

Then write [a request of your own](https://pagestone.dev/getting-started/quick-start/), for the command line, the
REST service or an MCP client, or [run it for real](https://pagestone.dev/getting-started/container/).

## How it works

How a report is made:

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/flow-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/flow-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.">
</picture>

Where each part of a page comes from: the content is the [blocks](https://pagestone.dev/reference/blocks/) of your report, and the look comes from your design.

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/page-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/page-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/page-dark.svg">
  <img src="docs/images/page-light.svg" alt="A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.">
</picture>

## Status

Pagestone is at 0.x: a minor release may break things, each break marked in the changelog
([versioning](https://pagestone.dev/versioning/)). The [milestones](https://github.com/eizedev/pagestone/milestones)
show the plan.

## Learn more

- [Documentation](https://pagestone.dev), and for AI agents [llms.txt](https://pagestone.dev/llms.txt)
- [What Pagestone is and is not](PRODUCT.md)
- [Network requests](https://pagestone.dev/network-requests/) and the [security baseline](https://pagestone.dev/security/)
- [Contributing](CONTRIBUTING.md) and [reporting a vulnerability](SECURITY.md)

## Licence

The code is [MIT](LICENSE). The logo, icon and images in [`assets/`](assets/) are by eizedev under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), made in
[eizedev/brand](https://github.com/eizedev/brand).
