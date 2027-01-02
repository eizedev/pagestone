<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/header-dark.svg">
    <img src="assets/header-light.svg" alt="Pagestone" height="90">
  </picture>
</p>

<h3 align="center">Data in. Branded PDF out.</h3>

<p align="center"><a href="#try-it"><b>Try it</b></a> ·
<a href="https://pagestone.dev/">Documentation</a> ·
<a href="https://pagestone.dev/getting-started/examples/">Examples</a> ·
<a href="https://pagestone.dev/compare/">Compare</a> ·
<a href="https://github.com/eizedev/pagestone/releases">Releases</a> ·
<a href="https://github.com/eizedev/pagestone/discussions">Discussions</a></p>

<p align="center"><a href="https://github.com/eizedev/pagestone/actions/workflows/ci.yml"><img src="https://github.com/eizedev/pagestone/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT"></a></p>

Pagestone prints reports, invoices and other documents from your data, on your own server.
Send your data and a description of the
report by REST, command line or MCP, and get back a PDF in your design.

## How it works

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/flow-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/flow-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.svg">
  <img src="docs/images/flow-light.svg" alt="You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (one of the operator's templates with your colours, logo and layout, picked by name, or colours and fonts sent with the request). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.">
</picture>

A report is made of [blocks](https://pagestone.dev/reference/blocks/). A page can hold these, among others:

<picture>
  <source media="(max-width: 860px) and (prefers-color-scheme: dark)" srcset="docs/images/page-narrow-dark.svg">
  <source media="(max-width: 860px)" srcset="docs/images/page-narrow-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/page-dark.svg">
  <img src="docs/images/page-light.svg" alt="A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the template you pick, are on every page. Your logo is on a cover, in the header or in the footer. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.">
</picture>

## What comes out

<table align="center">
  <tr>
    <td><a href="examples/showcase.pdf"><img src="test/golden/references/showcase-1.png" width="300" alt="Page 1 of a printed report on three solar parks: three key figures with their targets, a short text, a stacked bar chart of the energy per month and a list of next steps."></a></td>
    <td><a href="examples/showcase.pdf"><img src="test/golden/references/showcase-2.png" width="300" alt="Page 2 of the same report: a line chart of the energy produced against the plan, and a table with a row per month and a total."></a></td>
  </tr>
</table>

One CSV file and one JSON request made [this PDF](examples/showcase.pdf). You find both, and more
reports to start from, under [Examples](https://pagestone.dev/getting-started/examples/).

## Try it

Start the server with Docker, in bash (on Windows, use WSL):

```bash
mkdir -p pagestone-try && cd pagestone-try
curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.6.0/docker/seccomp.json
docker run --rm -p 127.0.0.1:8080:8080 \
  --cap-drop ALL --security-opt no-new-privileges \
  --security-opt seccomp=seccomp.json \
  -e PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true \
  ghcr.io/eizedev/pagestone:0.6
```

Once it says `ready`, open <http://127.0.0.1:8080/> and click `showcase.pdf`: your server prints the
report above. The page also shows how to print your own. This server has no sign-in:
[who can reach it](https://pagestone.dev/getting-started/#try-it).

Other ways to a first PDF:

- [Older host or NAS](https://pagestone.dev/getting-started/#older-host-or-nas), if Docker answers
  "seccomp is not enabled in your kernel"
- [Docker Compose](https://pagestone.dev/getting-started/#docker-compose), with the hardening for real use
- [npm](https://pagestone.dev/getting-started/#npm), with Node.js 24 from 24.15, or Node.js 26 or
  later: `npm install --global pagestone`. Then `pagestone example` writes an example
  and names the command that prints it. The first print offers to download the browser
- [One command, without a server](https://pagestone.dev/getting-started/without-a-server/), from a script
- [Kubernetes](https://pagestone.dev/getting-started/kubernetes/), an untested example

Then write [a request of your own](https://pagestone.dev/getting-started/quick-start/), for the command line, the
REST service or an MCP client, or [run it for real](https://pagestone.dev/getting-started/container/).

## Good to know

- The server can [keep the descriptions of your reports](https://pagestone.dev/concepts/reports/), so a caller sends only a
  report's name, its values and its data. People can
  [upload reports of their own](https://pagestone.dev/concepts/uploaded-reports/), private or shared.
- One folder with your colours, your logo and your layout gives every report [your company design](https://pagestone.dev/getting-started/company-design/).
  [Make yours](https://pagestone.dev/getting-started/own-template/) from a finished one: one command shows it with a sample report.
- Keeping something on the server is a choice: a request can bring the report, the data and
  [a design for one print](https://pagestone.dev/concepts/templates/#a-look-for-one-print), and a direct print
  [leaves none of it there](https://pagestone.dev/concepts/#what-stays-on-the-server).
- The container brings its print browser and needs no Node.js.
- It also runs on [older hosts](https://pagestone.dev/getting-started/#older-host-or-nas) without user namespaces and seccomp, such as a NAS with
  Linux 4.4. The browser's sandbox is weaker there, so print only content you trust.
- Pagestone works offline and [connects only where its operator tells it to](https://pagestone.dev/network-requests/).
- No page names Pagestone. With [your branding](https://pagestone.dev/reference/branding/), the PDF's metadata carries your name too.
- A [table block too wide for its page](https://pagestone.dev/concepts/tables/) prints in smaller text or in parts, so no
  number breaks in two where it can fit. A section can print on
  [landscape pages](https://pagestone.dev/reference/schemas/#landscape-sections) in a portrait report.
- A table of 20,000 cells on 88 pages prints in 1.0 s on 1 CPU with 1 GiB of memory
  ([measured in December 2026](https://pagestone.dev/reference/operations/#the-measurement)).
- A [pivot block](https://pagestone.dev/reference/blocks/#pivot) prints a view saved in [pivotkit](https://pivotkit.eize.dev/), the pivot
  report builder. You need no pivotkit for it: its engine is included.
- [Compared with other tools](https://pagestone.dev/compare/) says when Pagestone fits and when another tool is the better
  choice.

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
