# What Pagestone is (and is not)

The short description is at the top of the [README](README.md).

Pagestone turns prepared data into a finished document. A script, an application or an AI client
sends its content: data, text and pictures. It adds a description of the report (the report schema:
which blocks go where) and, optionally, names a template (how it looks: colours, logo and layout).
For one print, it can send colours, fonts and measures itself. Pagestone sends back a branded PDF
with several pages. It serves any domain: reports, SLA reports, invoices, documentation. This page
says what Pagestone is for, what it is not, and what we expect of a change.

## Who it is for

Every feature is checked against these three roles.

| Role | Wants | Success means |
| --- | --- | --- |
| User | a finished PDF from their data, from a script, an application, the command line or an AI client | one call with data and a schema gives a correct, good-looking PDF, without studying the docs first |
| Operator | to run Pagestone in their environment, in their design and under their name, and answer for it | start the container and it runs with secure defaults, without internet access. Adjusting is possible, not required |
| Developer | to build PDFs into their own application or pipeline, or to write templates and design tokens | a few lines, stable interfaces, schemas an editor or a model can follow, clear errors |

## What it is

- **The engine** reads the data (JSON or CSV), the text (Markdown or HTML fragments) and the report
  schema. It lays out the blocks with a template and its design tokens, and draws charts and
  diagrams with ECharts and Mermaid. A sandboxed headless Chromium prints the result.
- **Templates and design.** Design tokens follow the DTCG format and become the look of every
  template. The server brings default templates (report, SLA report, invoice, documentation), and a
  caller picks one per call or sends a design for that print alone.
- **Reports on the server.** The operator keeps report descriptions in a folder, and people with the right
  to upload keep their own there. A caller then sends only a name, values and data.
- **Three interfaces** with the same result: a REST service under `/v1` with an OpenAPI document,
  a command line, and an MCP server for AI clients. Small reports come back in the answer; large ones
  run as a job and are fetched once they are done.

What holds it together: the same request gives the same PDF on every interface, apart from the
creation date in its metadata, and nothing a caller sends can run code, read files or reach the
network. The one exception is a job's webhook address, once the operator switches webhooks on.

## Principles

Every decision is measured against these.

1. **Input stays contained.** Data, text, report schemas, design tokens and a caller's templates
   are untrusted. Nothing in them runs code, reads a file, reaches the network or leaves the job it
   came with. The [security baseline](docs/security.md) lists each promise with the
   code that keeps it and its test.
2. **Secure without effort.** The default is the secure one. Loosening it is a deliberate setting.
   When a choice is unclear, it becomes a setting with a secure default rather than a guess.
   One default is a privacy trade-off, not a security one: the log records a caller's address,
   because on a server without sign-in it is the only trace of who rendered what. An operator who
   must not keep it sets `log.address` to `off` ([why](docs/reference/operations.md#settings)).
3. **Neutral and offline by design.** Pagestone works without internet access: fonts and chart
   libraries come with it, the container image also brings the browser, and there is no telemetry
   and no update check. It connects only to targets the operator configures, and to a job's webhook
   once the operator switches webhooks on. An operator can replace the name Pagestone in the
   service, its answers, its PDFs and the command line's help and messages, as if they had built it
   themselves. The command itself stays `pagestone`.
   [Decision 0002](docs/decisions/0002-neutral-and-offline.md) lists what is configurable and what
   stays fixed, and [network requests](docs/network-requests.md) every connection.
4. **Standards instead of our own.** PDF out, JSON Schema for every input, DTCG design tokens,
   REST with OpenAPI, errors as RFC 9457 Problem Details, sign-in with static tokens or OpenID
   Connect, MCP for AI clients. What another tool does well, Pagestone does not rebuild.
5. **Prepared data in, presentation out.** The caller sends data that is ready to show. Pagestone
   selects, sorts, limits and formats rows. Beyond that, blocks compute only these:
   - a table's total row: the sum of the rows it shows
   - a key figure's deviation from its target
   - a pivot view's groups, values and totals, which pivotkit-core computes as pivotkit shows them
   - the line amounts, net amount and tax per rate, and total of line items, rounded to the currency's digits,
     because an invoice must add up

   Grouping, shares and any other calculation over a data set, before it reaches a block, come later
   as transforms. The [blocks reference](docs/reference/blocks.md) has the details.
6. **Running in one step.** Starting the container is enough. Detailed setups stay possible but are
   not the default.
7. **Any domain, any client, any model.** No domain is built into the engine: reports, SLA reports
   and invoices are templates. REST and MCP work the same for every AI client and model and for
   plain programs. Every input has a schema a model can write against.
8. **Common layouts are options, the rest is a template.** The request offers the most common
   variants of a document's basic structure as named options, each built in and tested. Examples are
   where the logo sits and how large it is, the size of a chart, or a document kind such as invoice
   or delivery note that sets the header of the chosen template. An option names a variant, not a
   domain of the engine. Each name is checked against a fixed list, and leaving it out keeps the
   default look. Anything beyond that, such as a logo as a watermark, is made with an own template
   ([#214](https://github.com/eizedev/pagestone/issues/214)).
9. **Print where possible, say what looks poor, fail only on real problems.** A report that can
   print, prints. What prints but looks poor or differs from the request, such as axis labels a
   chart had to skip, is a warning beside the PDF. Only what cannot print as sent, what a limit
   stops, or data that breaks a rule its own request sets, fails. Every answer has one of four
   levels: ok, warning, critical or fault, and every problem a code. An operator who wants no
   surprises sets the strict threshold, and the render fails on warnings too. This serves a person
   at the command line, who reads the warnings; an unattended run, which checks the exit code and
   the codes; and an AI client, which tells the user.
   The [problems](docs/reference/problems.md) page lists every code.
10. **Maintainable.** Each thing is defined once and reused. Every change has tests that fail without
   it and docs that describe how it works now. Parts are swappable where Pagestone uses them (the
   PDF engine, the data readers, the charts, sign-in), each with one built-in implementation.
11. **Keeping is a choice.** What the server can keep for later, a caller can also send once with a
   request: a report's description, a template's design and, later, the rest of a template. Data comes with each
   request today; keeping it on the server comes later and stays optional too. A direct print
   [leaves nothing on the server](docs/concepts/index.md#what-stays-on-the-server) but its lines in the log.

## What Pagestone is not

| Not | Instead |
| --- | --- |
| A BI tool with dashboards, a data model or a query language | a BI tool or the sender's own code prepares the data. Pagestone makes the document |
| A database or calculation engine | callers send prepared data. Blocks compute only what principle 5 lists. Steps over a data set before it reaches a block (group, sum, percent) come later as transforms |
| A scheduler or workflow tool | the sender decides when a report is made. Delivery comes later through connectors |
| A document store or archive | Pagestone keeps a job's result only until it expires. Lasting copies live in the operator's store. What it can keep is the description of a report, its input, never a finished document |
| A queue, mail or storage system of its own | Pagestone limits parallel jobs itself. Later connectors use systems the operator already runs |
| An identity provider | an existing OpenID Connect provider, or tokens the operator issues |
| A service that prints web pages from addresses | Pagestone fetches no content. The caller sends it |
| A product that phones home | no telemetry, no update check, no error reporting |

## What comes when

The plan lives in the [milestones](https://github.com/eizedev/pagestone/milestones). In short:

- **First version (0.1.0, released):**
  - input: JSON and CSV data, a [pivotkit](https://github.com/eizedev/pivotkit) view (a pivot table
    definition) as a block, Markdown and sanitised HTML fragments
  - output: ECharts and Mermaid, the default templates and the choice of template per call, locale
    per aspect (language, numbers, dates and time zone separately)
  - service: REST, command line and MCP, static tokens and OpenID Connect with several issuers,
    jobs for large reports, a limit on parallel jobs with a bounded wait list, the
    [security baseline](docs/security.md)
- **Wide content (0.2.0):** landscape sections in a portrait report, wide tables that stay readable,
  the net amount of each tax rate on an invoice, and diagrams drawn with Mermaid 13.
- **Fixes (0.2.1).**
- **Fixed reports on the server (0.3.0):** named values, and report descriptions the server keeps. A
  caller names a report and sends only its values and data, so every report looks the same. Docs
  show how to build Pagestone into an existing flow.
- **Self-service (0.4.0):** people upload their own report descriptions and call them by name. New
  reports count without a restart.
- **Your own look (0.5.0):** an operator's default design, template and fonts, an SVG logo, and targets
  that are easy to read.
- **Templates in one piece (0.6.0):** a template holds everything about the look, with its colours, logo
  and layout. Commands start one from an example, check it and show it.
- **Templates on the server (0.7.0):** people upload their own templates as they do reports, and the
  command line pushes and pulls both. A request can send a whole template for one print, with its layout,
  CSS and logo, after a security review of its own.
- **Data on the server (0.8.0):** people upload data files and name them in a request.
- **Easier to feed and to run (0.9.0):** Excel input and a letter with an address window.
- **Less preparation (0.10.0):** transforms (group, sum, percent), a table of contents with page
  numbers, and an upload page for data files.
- **Later:** Kroki diagrams, e-invoices (ZUGFeRD, XRechnung), Excel output, connectors for queue,
  storage and delivery. An invoice before that is a designed PDF, not an e-invoice; a
  [recipe](docs/recipes/e-invoice.md) makes one from it with a script beside Pagestone.

The order counts, not a date.

## Promises and limits

- **Versions.** Pagestone follows [Semantic Versioning](https://semver.org/) from its first
  release, 0.1.0. Before 1.0.0 a minor release can break things, and every break is marked
  **Breaking** in the changelog. [Versioning](docs/versioning.md) says what the public interface is.
- It runs on Node.js 24 from 24.15, or Node.js 26 or later, and as a container image that brings
  everything it needs. An npm install downloads no browser. Pagestone fetches Chromium only with
  consent: a yes in the terminal, the operator's setting, or `pagestone install-browser`
  ([command line](docs/reference/cli.md#the-print-browser)). Sites without internet access use the
  image.
- This page changes through an issue first. The maintainer decides.
- Lasting decisions and their reasons are [decision records](docs/decisions/index.md).

## Before building a feature

A new capability, setting or dependency answers these five questions in its issue. Bug fixes and
small polish do not. A "no" to the first or second means: do not build it, or change this page first.

1. **Does it fit?** It helps a user, operator or developer turn prepared data into a finished PDF,
   and it is not on the "not" list.
2. **Does it keep the promise?** Input stays contained, it works offline, and an operator can still
   rename what people see.
3. **What does getting started look like?** Does it work with the defaults and without other tools?
   What does a user or operator have to do?
4. **What does it cost for good?** A new setting, dependency, docs page or test path: is it worth it,
   or can what exists solve it?
5. **Who notices the change?** Existing installations and the public interface
   ([versioning](docs/versioning.md)) are handled in the same pull request.

## What a contribution delivers

How you work is up to you, with or without an AI assistant. What a pull request delivers is the
same for everyone. [CONTRIBUTING.md](CONTRIBUTING.md) has the commands.

- A linked issue. For a new feature, also the answers to the five questions.
- Tests that fail without the change and pass with it. No test weakened to pass.
- Docs that describe the new state. A changelog entry is welcome;
  [CONTRIBUTING.md](CONTRIBUTING.md#changelog-and-commits) says what happens without one.
- Each touched page or function read whole, and reshaped instead of appended to.
- Code you read, ran and understand yourself. [AGENTS.md](AGENTS.md#reviews) says which independent
  reviews a change gets, and when.
- Green CI on the commit that gets merged.
