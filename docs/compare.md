---
title: Compared with other tools
description: How Pagestone compares with Puppeteer and Playwright, Gotenberg, WeasyPrint and Prince, Typst and LaTeX, JasperReports, Carbone and jsreport, and hosted PDF APIs - what you send to each, what you maintain, where it runs, and when another tool is the better choice.
---

# Compared with other tools

Many tools make PDFs. They differ in what you give them. Pagestone takes **data and a description of
the report** and does the layout itself. Most others take a page or a template that you write.

## The short answer

**Pagestone fits** when a script, an application or an AI client has the data ready, and you want a
branded report without writing HTML. Tables, charts, diagrams, key figures and line items are
[blocks](reference/blocks.md) in a JSON request, and your design is a set of
[design tokens](concepts/design-tokens.md).

**Another tool is the better choice** when:

- **You already have the HTML page**, or want to print a web address:
  [Gotenberg](https://gotenberg.dev/docs), or Puppeteer or Playwright in your own code. Pagestone
  fetches no page, and a text block [keeps no styles or scripts](concepts/text.md#html-fragments).
- **You convert Word, Excel or PowerPoint files, or merge and sign PDFs:**
  [Gotenberg](https://github.com/gotenberg/gotenberg#features).
- **The PDF must be PDF/A or PDF/UA:**
  [Gotenberg](https://github.com/gotenberg/gotenberg#features),
  [Typst](https://typst.app/docs/reference/pdf/),
  [Prince](https://www.princexml.com/doc/prince-output/) or
  [WeasyPrint](https://doc.courtbouillon.org/weasyprint/stable/api_reference.html), whose
  documentation asks you to check the result yourself. Pagestone's PDFs are neither. They also have
  [no tags for screen readers and no bookmarks](https://github.com/eizedev/pagestone/blob/main/src/engine/pdf/chromium/pdf-stream.ts).
- **You write a book, a paper or formulas:** [Typst](https://github.com/typst/typst#readme) or
  [LaTeX](https://www.latex-project.org/about/).
- **People without code design the template:**
  [Carbone](https://github.com/carboneio/carbone#readme) takes templates from Word or LibreOffice,
  and [JasperReports](https://github.com/Jaspersoft/jasperreports#readme) has a report designer.
- **You need Excel or Word files as output:** Carbone, JasperReports or
  [jsreport](https://github.com/jsreport/jsreport#readme). Pagestone writes only PDF.
- **You want to run no server at all:** a [hosted API](#kinds-of-tools), if your documents may go to
  its provider.

## Kinds of tools

I checked the other tools on 2026-12-22, in the documentation or repository each row links.

| Tool | You give it | It runs | Licence |
| --- | --- | --- | --- |
| **Pagestone** | data, text and pictures, with a description of the report in JSON; for your own look, design tokens and an operator's [Liquid template](concepts/templates.md#your-own-templates) | on your server: container or npm package | MIT |
| **Headless browser**: [Puppeteer](https://pptr.dev/guides/pdf-generation), [Playwright](https://playwright.dev/docs/api/class-page#page-pdf) | a web page, and the program that opens and prints it | in your own code | Apache 2.0 |
| **HTML-to-PDF service**: [Gotenberg](https://gotenberg.dev/docs) | HTML with its files, a web address, Markdown or an office file | on your server: container | MIT |
| **CSS print engine**: [WeasyPrint](https://github.com/Kozea/WeasyPrint#readme), [Prince](https://www.princexml.com/) | HTML with print CSS | on your server: Python library (WeasyPrint), program (Prince) | BSD (WeasyPrint); [paid for commercial use](https://www.princexml.com/purchase/) (Prince) |
| **Typesetting**: [Typst](https://github.com/typst/typst#readme), [LaTeX](https://www.latex-project.org/about/) | a document in its own markup; Typst also [reads JSON and CSV](https://typst.app/docs/reference/data-loading/) | as a program on your machine | Apache 2.0 (Typst); LPPL (LaTeX) |
| **Report designer**: [JasperReports](https://github.com/Jaspersoft/jasperreports#readme) | data, and an XML template from its designer | in your Java application | LGPL 3.0 |
| **Office template**: [Carbone](https://github.com/carboneio/carbone#readme) | JSON data, and a Word or LibreOffice template | on your server: container or Node.js | [its own licences](https://github.com/carboneio/carbone/blob/master/LICENSE.md), not open source |
| **Report server**: [jsreport](https://github.com/jsreport/jsreport#readme) | data, and a template in a language such as Handlebars | on your server: container or Node.js | [paid for commercial use](https://github.com/jsreport/jsreport#licensing) above 5 stored templates |
| **Hosted API**: [DocRaptor](https://docraptor.com/documentation/api), [PDFShift](https://docs.pdfshift.io/) | HTML or a web address | at the provider | commercial services with a free way to test |

Pagestone also prints with Chromium. What it adds to a headless browser is the part before the
print: the layout, the charts, the checks of the input, and [warnings](reference/problems.md) when
something prints but looks poor.

## What Pagestone is not

- **A BI tool.** It has no dashboards and no query language, and it connects to no database. Your
  code prepares the data.
- **A scheduler, a mailer or an archive.** Something else decides when a report is made, sends it
  and keeps it.
- **A visual designer.** The design is files: tokens, Liquid and CSS.
- **An e-invoice generator.** An [invoice](reference/templates.md#invoice) is a designed PDF without
  ZUGFeRD or XRechnung data.
- **At 1.0 yet.** It is at 0.x, so a minor release [may break things](versioning.md). A table of
  contents with page numbers and [Excel files as data](https://github.com/eizedev/pagestone/issues/48)
  are planned, not built.

[What Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md) has the
full list and the reasons. To see whether it fits, [print a first PDF](getting-started/index.md#try-it).

Is something here wrong or out of date? Please
[open an issue](https://github.com/eizedev/pagestone/issues).
