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

<p class="hero-lead">Prints reports, invoices and other documents from your data, on your own server. Send your data and a description of the report by REST, command line or MCP, and get back a PDF in your design.</p>

[Try it](getting-started/index.md#try-it){ .md-button .md-button--primary }
[Source on GitHub](https://github.com/eizedev/pagestone){ .md-button }

</div>

## How it works

![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (one of the operator's templates with your colours, logo and layout, picked by name, or colours and fonts sent with the request). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-light.svg#only-light){ .layout-wide }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (one of the operator's templates with your colours, logo and layout, picked by name, or colours and fonts sent with the request). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-dark.svg#only-dark){ .layout-wide }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (one of the operator's templates with your colours, logo and layout, picked by name, or colours and fonts sent with the request). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-narrow-light.svg#only-light){ .layout-narrow }
![You send your content (data in JSON or CSV, text in Markdown or HTML, pictures in PNG, JPEG or SVG), a description of the report in JSON and, if you like, your design (one of the operator's templates with your colours, logo and layout, picked by name, or colours and fonts sent with the request). On your server (container image or npm package; no telemetry, no download without consent; open source, MIT licence), Pagestone takes the call by REST, command line or MCP, lays out the pages, draws the charts and diagrams and prints a branded PDF.](images/flow-narrow-dark.svg#only-dark){ .layout-narrow }

A report is made of [blocks](reference/blocks.md). A page can hold these, among others:

![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the template you pick, are on every page. Your logo is on a cover, in the header or in the footer. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-light.svg#only-light){ .layout-wide }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the template you pick, are on every page. Your logo is on a cover, in the header or in the footer. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-dark.svg#only-dark){ .layout-wide }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the template you pick, are on every page. Your logo is on a cover, in the header or in the footer. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-narrow-light.svg#only-light){ .layout-narrow }
![A page of a PDF from Pagestone and where each part comes from. Your colours and layout, from the template you pick, are on every page. Your logo is on a cover, in the header or in the footer. Text: from Markdown or HTML. Tables and pivots: from JSON or CSV data. Charts: line, bar, pie, gauge, heatmap from JSON or CSV data. Pictures: PNG, JPEG or SVG, sent in the report. Key figures: a value you send, with an optional target. Diagrams: drawn from Mermaid.](images/page-narrow-dark.svg#only-dark){ .layout-narrow }

[Concepts](concepts/index.md) shows the steps of one render.

## What comes out

[![Page 1 of a printed report on three solar parks: three key figures with their targets, a short text, a stacked bar chart of the energy per month and a list of next steps.](assets/templates/showcase-1.png){ .page-preview width="300" height="424" }](assets/examples/showcase.pdf)
[![Page 2 of the same report: a line chart of the energy produced against the plan, and a table with a row per month and a total.](assets/templates/showcase-2.png){ .page-preview width="300" height="424" }](assets/examples/showcase.pdf)

One CSV file and one JSON request made [this PDF](assets/examples/showcase.pdf). You find both, and
more reports to start from, under [Examples](getting-started/examples.md).

## Try it

With Docker, a few lines start a server, and a click on its start page prints the report above.
[Try it](getting-started/index.md#try-it) has the lines to copy, also for an older host or NAS, Docker
Compose and npm.

## Good to know

- One folder with your colours, your logo and your layout gives every report [your company design](getting-started/company-design.md).
  [Make yours](getting-started/own-template.md) from a finished one: one command shows it with a sample report.
- The container brings its print browser and needs no Node.js.
- It also runs on [older hosts](getting-started/index.md#older-host-or-nas) without user namespaces and seccomp, such as a NAS with
  Linux 4.4. The browser's sandbox is weaker there, so print only content you trust.
- Pagestone works offline and [connects only where its operator tells it to](network-requests.md).
- No page names Pagestone. With [your branding](reference/branding.md), the PDF's metadata carries your name too.
- A [table block too wide for its page](concepts/tables.md) prints in smaller text or in parts, so no number breaks
  in two where it can fit. A section can print on
  [landscape pages](reference/schemas.md#landscape-sections) in a portrait report.
- A table of 20,000 cells on 88 pages prints in 1.0 s on 1 CPU with 1 GiB of memory
  ([measured in December 2026](reference/operations.md#the-measurement)).
- A [pivot block](reference/blocks.md#pivot) prints a view saved in [pivotkit](https://pivotkit.eize.dev/), the pivot
  report builder. You need no pivotkit for it: its engine is included.
- [Compared with other tools](compare.md) says when Pagestone fits and when another tool is the better
  choice.
- A report with small flaws still prints, with a warning. A render fails only on real problems, each
  with a [code](reference/problems.md) that says what to do.

## Find your way

<div class="cards" markdown>

- [**Getting started**](getting-started/index.md)<br>A first PDF, then a request of your own and a server for real use.
- [**Compared with other tools**](compare.md)<br>Headless browsers, HTML-to-PDF services, typesetting and report servers, and when one of them is the better choice.
- [**Concepts**](concepts/index.md)<br>Your content, the description and your design, the steps of one render, the three interfaces, and Pagestone in a chain of other tools.
- [**Reports on the server**](concepts/reports.md)<br>Keep the description of a report on the server, so a caller sends only its name, values and data.
- [**Uploaded reports**](concepts/uploaded-reports.md)<br>Let people upload reports of their own, private or shared, with versions and a trash. [Setting up uploads](concepts/uploads-setup.md) is for the operator.
- [**Recipes**](recipes/service-reports.md)<br>Step by step: monthly reports on a schedule, a download in a web application, reports in GitLab CI, and an e-invoice.
- [**Reference**](reference/index.md)<br>The schemas, the blocks and the command line; the REST API, the MCP tools and the settings as they are built.
- [**Network requests**](network-requests.md)<br>Every connection Pagestone makes, and the ones it never makes.
- [**Security baseline**](security.md)<br>What Pagestone guarantees, each promise with its code and its test.
- [**Versioning**](versioning.md)<br>What counts as a break, and how a deprecation works.
- [**Decisions**](decisions/index.md)<br>Each lasting decision with its reason.

</div>

For AI agents, [llms.txt](llms.txt) lists these pages and [llms-full.txt](llms-full.txt) holds them in one file.

## Status

Pagestone is at 0.x: a minor release may break things, each break marked in the changelog
([versioning](versioning.md)). The [milestones](https://github.com/eizedev/pagestone/milestones)
show the plan.
