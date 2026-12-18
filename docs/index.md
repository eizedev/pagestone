---
title: Pagestone
description: Self-hosted report engine. Send data, text, a report schema and design tokens, and get back a branded multi-page PDF, through REST, a command line or MCP.
hide:
  - navigation
  - toc
---

<div class="hero" markdown>

<p class="hero-kicker">Self-hosted · REST · CLI · MCP · ECharts · Mermaid · MIT</p>

# Pagestone

<p class="hero-lead"><strong>Data in. Branded PDF out.</strong></p>

<p class="hero-lead">Send JSON or CSV data, Markdown or HTML text, a report schema and design tokens, and get back a branded multi-page PDF. Pagestone works offline, phones home to nobody, and the service and its PDFs take your name and design instead of its own.</p>

[Getting started](getting-started/index.md){ .md-button .md-button--primary }
[Source on GitHub](https://github.com/eizedev/pagestone){ .md-button }

</div>

<div class="cards" markdown>

- [**Getting started**](getting-started/index.md)<br>Nothing to install yet: what the first release brings.
- [**Concepts**](concepts/index.md)<br>Report schema, design tokens, templates and the three interfaces.
- [**Reference**](reference/index.md)<br>The schemas, the blocks and the command line; the REST API, the MCP tools and the settings as they are built.
- [**Network requests**](network-requests.md)<br>Every connection Pagestone makes, and none it makes on its own.
- [**Versioning**](versioning.md)<br>What counts as a break, and how a deprecation works.
- [**Decisions**](decisions/index.md)<br>Each lasting decision with its reason.

</div>

## How it works

![Scripts, applications and AI clients send data, text, a report schema and design tokens in one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.](images/flow-light.svg#only-light){ .flow-wide }
![Scripts, applications and AI clients send data, text, a report schema and design tokens in one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.](images/flow-dark.svg#only-dark){ .flow-wide }
![Scripts, applications and AI clients send data, text, a report schema and design tokens in one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.](images/flow-narrow-light.svg#only-light){ .flow-narrow }
![Scripts, applications and AI clients send data, text, a report schema and design tokens in one call; the engine lays out the report, a sandboxed Chromium prints it, and the PDF comes back.](images/flow-narrow-dark.svg#only-dark){ .flow-narrow }

1. A script, an application or an AI client over MCP makes one call.
2. The call carries the data, the text, a report schema that says which blocks go where, and design
   tokens that say how it looks.
3. The engine lays out the blocks with a template and draws the charts and diagrams.
4. A sandboxed headless Chromium prints the result, and the PDF comes back.

Pagestone is for reports, SLA reports, invoices, documentation and any other document that starts
as data. [What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md)
says more.

## Status

Pagestone is in early development. Nothing is released yet; 0.1.0 is the first release. The
[milestones](https://github.com/eizedev/pagestone/milestones) show the plan.
