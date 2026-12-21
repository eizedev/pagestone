---
title: Pagestone
description: Self-hosted report engine. Send your content, a description of the report and your design, and get back a branded multi-page PDF, through REST, a command line or MCP.
hide:
  - navigation
  - toc
---

<div class="hero" markdown>

<p class="hero-kicker">Self-hosted · REST · CLI · MCP · ECharts · Mermaid · MIT</p>

# Pagestone

<p class="hero-lead"><strong>Data in. Branded PDF out.</strong></p>

<p class="hero-lead">Send your content (data, text and pictures), a description of the report and, if you like, your design, and get back a branded multi-page PDF. It runs as an npm package or a container. The container also runs on <a href="getting-started/#older-host-or-nas">older hosts such as a NAS with Linux 4.4</a>. Pagestone works offline and connects only where its operator tells it to. The service and its PDFs carry your name and design, not Pagestone's.</p>

[Getting started](getting-started/index.md){ .md-button .md-button--primary }
[Source on GitHub](https://github.com/eizedev/pagestone){ .md-button }

</div>

<div class="cards" markdown>

- [**Getting started**](getting-started/index.md)<br>Try it: a first PDF with Docker, on an older host or NAS, with Docker Compose or with npm.
- [**Compared with other tools**](compare.md)<br>Headless browsers, HTML-to-PDF services, typesetting and report servers, and when one of them is the better choice.
- [**Concepts**](concepts/index.md)<br>Your content, the description and your design, the steps of one render, the three interfaces, and Pagestone in a chain of other tools.
- [**Reference**](reference/index.md)<br>The schemas, the blocks and the command line; the REST API, the MCP tools and the settings as they are built.
- [**Network requests**](network-requests.md)<br>Every connection Pagestone makes, and the ones it never makes.
- [**Security baseline**](security.md)<br>What Pagestone guarantees, each promise with its code and its test.
- [**Versioning**](versioning.md)<br>What counts as a break, and how a deprecation works.
- [**Decisions**](decisions/index.md)<br>Each lasting decision with its reason.

</div>

For AI agents, [llms.txt](llms.txt) lists these pages and [llms-full.txt](llms-full.txt) holds them in one file.

## How it works

How a report is made:

![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-light.svg#only-light){ .layout-wide }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-dark.svg#only-dark){ .layout-wide }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-narrow-light.svg#only-light){ .layout-narrow }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (design tokens for colours and layout, and one of the operator's templates, picked by name). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-narrow-dark.svg#only-dark){ .layout-narrow }

Where each part of a page comes from: the content is the [blocks](reference/blocks.md) of your report, and the look comes from your design.

![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-light.svg#only-light){ .layout-wide }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-dark.svg#only-dark){ .layout-wide }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-narrow-light.svg#only-light){ .layout-narrow }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the design tokens and the template you pick, are on every page, and your logo on a cover page. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-narrow-dark.svg#only-dark){ .layout-narrow }

[Concepts](concepts/index.md) shows the steps of one render inside Pagestone.

Use Pagestone for reports, SLA reports, invoices, documentation and any other document that starts
as data. It prints whatever it can and warns you when something looks poor. It fails only on real
problems, each with a [code](reference/problems.md) that says what to do. [What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md)
says more.

## Status

Pagestone is at 0.x: a minor release may break things, each break marked in the changelog
([versioning](versioning.md)). The [milestones](https://github.com/eizedev/pagestone/milestones)
show the plan.
