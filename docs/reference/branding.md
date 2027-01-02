---
title: Branding
description: The branding settings of Pagestone - the name, the docs and schema links, the logo on covers, the support line, the PDF producer and the webhook User-Agent - so an operator can run it under their own name.
---

# Branding

These settings are the operator's. To give a report its own colours, logo and layout, see
[brand a report](../concepts/index.md#brand-a-report). To give all reports yours, see
[your company design](../getting-started/company-design.md).

An operator can run Pagestone under their own name. The branding settings replace the name and the
links people see, and can put a logo on covers. They apply to the command line's help and
messages, and to every PDF's metadata and covers. They also set the title of the [REST
API's](rest-api.md#the-openapi-document) OpenAPI document, and the name of the
[MCP server](mcp.md) and its [start page](mcp.md#the-start-page).
[Decision 0002](../decisions/0002-neutral-and-offline.md) says what an operator can rename and what
stays fixed, [decision 0005](../decisions/0005-messages-without-pagestone.md) that messages and
schemas never name Pagestone, and [decision 0011](../decisions/0011-renamed-service-links.md) that a
renamed service links no Pagestone docs or support.

## The settings

The command line, the [REST server](rest-api.md) and the [MCP server](mcp.md) read the branding
from the [configuration](configuration.md#the-branding), as every setting: the variable, then the
file, then the default. The configuration page lists each key with its variable, its default and
the values it allows.

| Key | What it changes |
| --- | --- |
| `branding.name` | the command line's display name, unless `PAGESTONE_CLI_NAME` is set; the default of `pdfProducer` and `webhookUserAgent`; the OpenAPI title, the MCP server's name and the start page |
| `branding.docsUrl` | the base of every docs link: the `Docs:` line of the help and the page an error links. `none` removes every docs link. The server's own address and `/docs/`, such as `https://reports.example/docs/`, points them to the [docs in the image](rest-api.md#the-docs) |
| `branding.schemaBaseUrl` | the start of the `$id` of each JSON Schema, in the schemas the [REST server serves](rest-api.md#the-schemas) and where its OpenAPI document refers to them. The server's own address points them to its copies, so they resolve without the internet: [how](rest-api.md#the-schemas) |
| `branding.logo` | the logo on every cover that sends none of its own ([cover](layout-blocks.md#cover)): the path of a PNG, JPEG or SVG file ([the logo](#the-logo)). Its alternative text is the name |
| `branding.support` | one line that says where to get help: under the help of the command line and after an unexpected error |
| `branding.pdfProducer` | the producer in every PDF's metadata ([printing](../concepts/printing.md#metadata)) |
| `branding.webhookUserAgent` | the `User-Agent` header of webhook requests ([webhooks](webhooks.md)) |

Setting the name alone renames the producer and the `User-Agent` too. It also switches off the
docs links and the support line unless you set them, so a service under your name sends nobody to
Pagestone's site or issue tracker.

For the `User-Agent`, the name is decomposed to ASCII where Unicode defines it, so accents are
dropped, and other characters outside ASCII are left out. A name with no ASCII character left
gives the `User-Agent` `report-engine`.

### The logo

A relative path counts from the configuration file's folder, or in a variable from the working folder
([configuration](configuration.md#where-the-settings-come-from)). The server reads the file when it
starts and [when it changes](../concepts/folders.md), a command each time. A file with a problem is
broken:

- one that cannot be read as a regular file, with the code `branding-unreadable`
- one that is no PNG, JPEG or SVG, with the code `branding-invalid`
- one that is larger or has more pixels than an [image](blocks.md#image) may have, with the
  code `branding-invalid`
- an SVG that is larger than an [SVG drawing](blocks.md#svg-drawing) may be, or that the
  [SVG check](../concepts/svg.md#what-the-check-refuses) refuses, such as one with a script or a picture
  from elsewhere, with the code `branding-invalid` and the reason

A broken logo stops neither the server nor a report without a cover. The server prints its last good
state, and names the problem in the [log](operations.md#events). Where there is none, a cover that
sends no logo of its own fails with the code above, and every other report prints.

The limits are the ones the renders use: the
defaults, or what `limits.block.imageBytes`, `limits.block.imagePixels` and `limits.block.svgBytes` set
([configuration](configuration.md#the-limits-of-a-render)).
Each cover that shows the logo counts it against the [print budget](../concepts/limits.md) once
more: one image, with its pixels and its bytes, or for an SVG its drawing cost and its bytes.

### The logo in a container { #the-logo-in-a-container }

In the [container image](../getting-started/container.md#what-the-compose-file-sets), the logo goes
into `volumes:` read-only with its folder, such as `/srv/pagestone/branding:/branding:ro`, with
`PAGESTONE_BRANDING_LOGO: /branding/logo.png`. A single file mounted alone stays the old one when it is
[replaced](../concepts/folders.md#in-containers). The container's user 10001 must be able to read it.

## Values

- An empty variable, or one of only spaces, counts as not set.
- A name is one line of at most 64 characters, and so is the producer. The support line and the
  `User-Agent` hold at most 200 characters, an address or the path of the logo at most 2,000.
- No setting may hold a control or formatting character.
- `docsUrl` and `schemaBaseUrl` are absolute `http` or `https` addresses that end with `/`, without
  a query, a fragment, a user name or a password. Pages are found below them, such as
  `reference/cli/` below `docsUrl`.
- `webhookUserAgent` is visible ASCII, as a header value is.
- `none`, in lower case, switches off `docsUrl`, `logo` and `support`, and so does `null`
  in the file. For any other setting `none` is a value; leave it out for its default.

A value that breaks a rule is a wrong setting, as any other: the server does not start, and a
command that reads the settings stops with `settings-invalid` and exit code 2
([checked before the start](configuration.md#checked-before-the-start)). The problem names the
variable or the file's key, and the rule, but not the value. Before it reads `--config`, the
command line shows its help and its early errors with the branding of `PAGESTONE_CONFIG` and the
variables, and with the default in place of a wrong value. Once it reads `--config`, the valid
values of that file count too, also for the problems of its settings. In text output, the
[display name](cli.md#the-display-name) stands in front of every message: a valid name still counts
when another setting breaks a rule.

## Removing the name completely

One link keeps its default under another name: the `$id` of the schemas, which names Pagestone's
site. Set the name, the schemas' base, and your own help where you have one, in the configuration
file:

```json
{
  "branding": {
    "name": "Acme Reports",
    "schemaBaseUrl": "https://reports.example/v1/schemas/",
    "support": "Help: reports-team@example.com"
  }
}
```

or in the variables:

```bash
export PAGESTONE_BRANDING_NAME="Acme Reports"
export PAGESTONE_BRANDING_SCHEMA_BASE_URL=https://reports.example/v1/schemas/
export PAGESTONE_BRANDING_SUPPORT="Help: reports-team@example.com"
```

Then no help text, message, error or PDF names Pagestone or links its site, apart from the command
to type. The engine's messages and the titles and descriptions of the schemas never name Pagestone,
whatever the settings say ([decision 0005](../decisions/0005-messages-without-pagestone.md)). A test
checks this for the help of every command, usage and validation errors, a browser that does not
start and the metadata of a printed PDF. Another test, `test/repository/branding.test.ts`, reads the
texts of the code under `src/` and fails on the name outside the branding defaults; its header names
what it allows and what it cannot see.

What stays, as decisions 0002 and 0005 say:

- the command `pagestone`, which a hint names where it says what to type
  ([display name](cli.md#the-display-name)). A symbolic link under another name is the operator's
  choice
- the npm package `pagestone` and the `PAGESTONE_` prefix of the environment variables
- the field names of the schemas and the names of the MCP tools
- the names of other projects Pagestone relies on: a message names Chromium, and the pivot block's
  description links the view format of [pivotkit](https://pivotkit.eize.dev/concepts/views/),
  whatever `docsUrl` says. A validation hint shows that link only when a pivot block's `view` is
  missing or not an object. A view with wrong content fails when it renders, and that error has no
  link
