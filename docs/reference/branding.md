---
title: Branding
description: The branding settings of Pagestone - the name, the docs and schema links, the icon, the logo on covers, the support line, the PDF producer and the webhook User-Agent - so an operator can run it under their own name.
---

# Branding

An operator can run Pagestone under their own name. The branding settings replace the name and the
links people see, and can put a logo on covers. They apply to the command line's help and
messages, and to every PDF's metadata and covers. They also set the title of the [REST
API's](rest-api.md#the-openapi-document) OpenAPI document, and the name of the
[MCP server](mcp.md) and its [start page](mcp.md#the-start-page). Each setting has a default that says Pagestone and
links its docs. [Decision 0002](../decisions/0002-neutral-and-offline.md) says what an operator can
rename and what stays fixed, and [decision 0005](../decisions/0005-messages-without-pagestone.md)
that messages and schemas never name Pagestone.

## The settings

The command line and the [REST server](rest-api.md) read each setting from its environment
variable. They are not keys of the [configuration file](configuration.md) yet
([#237](https://github.com/eizedev/pagestone/issues/237)).

| Setting | Environment variable | Default | What it changes |
| --- | --- | --- | --- |
| `name` | `PAGESTONE_BRANDING_NAME` | `Pagestone` | the command line's display name, unless `PAGESTONE_CLI_NAME` is set; the default of `pdfProducer` and `webhookUserAgent`; the OpenAPI title, the MCP server's name and the start page |
| `docsUrl` | `PAGESTONE_BRANDING_DOCS_URL` | `https://pagestone.dev/` | the base of every docs link: the `Docs:` line of the help and the page an error links. `none` removes every docs link. The server's own address and `/docs/`, such as `https://reports.example/docs/`, points them to the [docs in the image](rest-api.md#the-docs) |
| `schemaBaseUrl` | `PAGESTONE_BRANDING_SCHEMA_BASE_URL` | `https://pagestone.dev/schemas/` | the start of the `$id` of each JSON Schema, in the schemas the [REST server serves](rest-api.md#the-schemas) and where its OpenAPI document refers to them. The server's own address points them to its copies, so they resolve without the internet: [how](rest-api.md#the-schemas) |
| `icon` | `PAGESTONE_BRANDING_ICON` | none | the icon of the MCP server: the path of a PNG file, not shown yet ([#339](https://github.com/eizedev/pagestone/issues/339)) |
| `logo` | `PAGESTONE_BRANDING_LOGO` | none | the logo on every cover that sends none of its own ([cover](layout-blocks.md#cover)): the path of a PNG or JPEG file. Its alternative text is the name. `none` removes it |
| `support` | `PAGESTONE_BRANDING_SUPPORT` | `Questions and bugs: https://github.com/eizedev/pagestone/issues` | one line that says where to get help: under the help of the command line and after an unexpected error. `none` removes it |
| `pdfProducer` | `PAGESTONE_BRANDING_PDF_PRODUCER` | the name | the producer in every PDF's metadata ([printing](../concepts/printing.md#metadata)) |
| `webhookUserAgent` | `PAGESTONE_BRANDING_WEBHOOK_USER_AGENT` | the name, in ASCII | the `User-Agent` header of webhook requests ([#36](https://github.com/eizedev/pagestone/issues/36)) |

Setting the name alone renames the producer and the `User-Agent` too. For the `User-Agent`, the name
is decomposed to ASCII where Unicode defines it, so accents are dropped, and other characters
outside ASCII are left out. A name with no ASCII
character left gives the `User-Agent` `report-engine`.

`icon` and `webhookUserAgent` are checked when the command line and the server start, but nothing
uses them yet: the issues linked in the table add them.

The [REST server](rest-api.md#starting-the-server) reads the logo's file once when it starts, and
`render` reads it before the request, whether the request has a cover or not. Both read it the same
way and refuse the same files with the code `branding-invalid`:

- a file that cannot be read as a regular file
- a file that is no PNG or JPEG
- a file that is larger or has more pixels than an [image](blocks.md#image) may have

The server then does not start, with exit code 2. `render` stops with exit code 3 for a file it
cannot read, and with exit code 2 for the others. The limits are the ones the renders use: the
defaults, or what `limits.block.imageBytes` and `limits.block.imagePixels` set
([configuration](configuration.md#the-limits-of-a-render)).
Each cover that shows the logo counts it against the [print budget](../concepts/limits.md) once
more: one image, with its pixels and its bytes.

## Values

- An empty variable counts as not set.
- A name is one line of at most 64 characters, and so is the producer. The support line and the
  `User-Agent` hold at most 200 characters, an address or the path of the icon or the logo at most
  2,000.
- No setting may hold a control or formatting character.
- `docsUrl` and `schemaBaseUrl` are absolute `http` or `https` addresses that end with `/`, without
  a query, a fragment, a user name or a password. Pages are found below them, such as
  `reference/cli/` below `docsUrl`.
- `webhookUserAgent` is visible ASCII, as a header value is.
- `none` switches off `docsUrl`, `icon`, `logo` and `support`. For any other setting it is a value.

A value that breaks a rule stops the command line with the code `branding-invalid` and exit code 2,
before it does anything else. The message names the setting, and the hint the variable. In text
output, the [display name](cli.md#the-display-name) stands in front of the message, as for any
other error: a valid name still counts when another setting breaks a rule.

## Removing the name completely

The name alone renames the texts, but the links keep their defaults: the docs, the schemas and the
support line still point to Pagestone's site and issue tracker. Set the name, and give your own
links or none:

```bash
export PAGESTONE_BRANDING_NAME="Acme Reports"
export PAGESTONE_BRANDING_DOCS_URL=none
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
