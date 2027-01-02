---
title: Compared with other tools
description: How Pagestone compares with Puppeteer and Playwright, Gotenberg, WeasyPrint and Prince, Typst and LaTeX, pdfmake and pdfme, JasperReports, Carbone and jsreport, and hosted PDF APIs - what you give each, where it runs, its licence, and when another tool is the better choice.
---

# Compared with other tools

Many tools make PDFs. They differ in what you give them. Pagestone takes **data and a description of
the report** and does the layout itself. Most others take a page, a template or code that you write.

## The short answer

**Pagestone fits** when a script, an application or an AI client has the data ready, and you want a
branded report without writing HTML. Tables, charts, diagrams, key figures and line items are
[blocks](reference/blocks.md) in a JSON request, and your design is a
[template](concepts/templates.md#your-own-templates): a folder with your colours, fonts and logo. A report you print often can
[stay on the server](concepts/uploaded-reports.md), as the same file you tried on your machine. Once the operator switches
uploads on, people keep their own there, over REST, [from an AI client](reference/mcp.md#uploaded-reports) or
[from a Git repository](concepts/uploaded-reports.md#from-a-git-repository). A report is private until its owner shares it,
older versions are kept, and a deleted report can come back. People sign in with your identity provider, and
none of this needs a paid licence. [jsreport](https://jsreport.net/learn/authorization) and
[Carbone](https://carbone.io/documentation/developer/http-api/manage-templates.html) store templates too. jsreport can
share one with single users or groups, and Carbone has [tools for AI clients](https://carbone.io/documentation/developer/ai/mcp.html) as well.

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
  documentation asks you to check the result yourself. For PDF/A also
  [JasperReports](https://github.com/Jaspersoft/jasperreports/blob/master/demo/samples/pdfa/README.md).
  Pagestone's PDFs are neither.
- **The PDF needs tags for screen readers, or bookmarks:**
  [Gotenberg](https://gotenberg.dev/docs/chromium/convert-html) writes both when you ask for them.
  Pagestone's PDFs [have neither](concepts/printing.md#tags-and-bookmarks).
- **You build the PDF in your own JavaScript code, without a browser to print it:**
  [pdfmake](https://github.com/bpampuch/pdfmake#readme), where you describe each element, or
  [pdfme](https://pdfme.com/docs/getting-started), where a template gives each field its position.
- **You write a book, a paper or formulas:** [Typst](https://github.com/typst/typst#readme) or
  [LaTeX](https://www.latex-project.org/about/).
- **People without code design the template:**
  [Carbone](https://github.com/carboneio/carbone#readme) takes templates from Word or LibreOffice,
  and [JasperReports](https://github.com/Jaspersoft/jasperreports#readme) has a report designer.
- **You need Excel or Word files as output:** Carbone, JasperReports or
  [jsreport](https://github.com/jsreport/jsreport#readme). Pagestone writes only PDF.
- **You want to install and run nothing yourself:** a [hosted API](#kinds-of-tools), if your documents may go to
  its provider.

## Kinds of tools

Checked on 2026-12-22 against the linked pages.

| Tool | You give it | It runs | Licence |
| --- | --- | --- | --- |
| **Pagestone** | data, text and pictures, with a description of the report in JSON; for your own look, a [template](concepts/templates.md#your-own-templates) with design tokens and a logo | as a command, a REST server or an MCP server: npm package or container | [MIT](https://github.com/eizedev/pagestone/blob/main/LICENSE) |
| **Headless browser**: [Puppeteer](https://pptr.dev/guides/pdf-generation), [Playwright](https://playwright.dev/docs/api/class-page#page-pdf) | a web page, and the program that opens and prints it | in your own code | Apache 2.0 ([Puppeteer](https://github.com/puppeteer/puppeteer/blob/main/LICENSE), [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE)) |
| **PDF library**: [pdfmake](https://github.com/bpampuch/pdfmake#readme), [pdfme](https://github.com/pdfme/pdfme#readme) | a document definition (pdfmake), or a JSON template and its data (pdfme) | in your own code, in Node.js or a web page | MIT ([pdfmake](https://github.com/bpampuch/pdfmake/blob/master/LICENSE), [pdfme](https://github.com/pdfme/pdfme/blob/main/LICENSE.md)) |
| **HTML-to-PDF service**: [Gotenberg](https://gotenberg.dev/docs) | HTML with its files, a web address, Markdown or an office file | as a server: container | [MIT](https://github.com/gotenberg/gotenberg/blob/main/LICENSE) |
| **CSS print engine**: [WeasyPrint](https://github.com/Kozea/WeasyPrint#readme), [Prince](https://www.princexml.com/) | HTML with print CSS | as a [command](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html) or Python library (WeasyPrint); as a program (Prince) | BSD (WeasyPrint); [paid for commercial use](https://www.princexml.com/purchase/) (Prince) |
| **Typesetting**: [Typst](https://github.com/typst/typst#readme), [LaTeX](https://www.latex-project.org/about/) | a document in its own markup; Typst also [reads JSON and CSV](https://typst.app/docs/reference/data-loading/) | as a program on your machine | Apache 2.0 (Typst); LPPL (LaTeX) |
| **Report designer**: [JasperReports](https://github.com/Jaspersoft/jasperreports#readme) | data, and an XML template from its designer | in your Java application | [LGPL 3.0](https://github.com/Jaspersoft/jasperreports/blob/master/LICENSE) |
| **Office template**: [Carbone](https://github.com/carboneio/carbone#readme) | JSON data, and a Word or LibreOffice template | as a Node.js library; as a server in a container, the closed Enterprise Edition, whose community features need no licence key | [its own licences](https://github.com/carboneio/carbone/blob/master/LICENSE.md), not open source |
| **Report server**: [jsreport](https://github.com/jsreport/jsreport#readme) | data, and a template in a language such as Handlebars | as a server: container or Node.js | [paid for commercial use](https://github.com/jsreport/jsreport#licensing) above 5 stored templates |
| **Hosted API**: [DocRaptor](https://docraptor.com/), [PDFShift](https://pdfshift.io/) | HTML or a web address | at the provider | commercial services with a free way to test |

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
  ZUGFeRD or XRechnung data. A script beside Pagestone [can add it](recipes/e-invoice.md).

Pagestone is at 0.x, so a minor release [may break things](versioning.md). The full list with the
reasons is in [what Pagestone is and is not](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md).

To see whether it fits, [print a first PDF](getting-started/index.md#try-it). If something here is
wrong or out of date, please [open an issue](https://github.com/eizedev/pagestone/issues).
