---
title: Neutral and offline by design
description: An operator can replace the name Pagestone in everything people see, the interface names stay fixed, and Pagestone works without internet access and connects only to targets the operator configures, plus a job's webhook once the operator switches webhooks on.
status: accepted
date: 2026-12-16
---

# 0002 Neutral and offline by design

Source: [#2](https://github.com/eizedev/pagestone/issues/2). Amended by
[0005](0005-messages-without-pagestone.md), [0006](0006-install-browser.md),
[0007](0007-browser-consent.md) and [0011](0011-renamed-service-links.md).

## Context and Problem Statement

Private users and companies should be able to run Pagestone as if they had built it themselves,
without the name Pagestone in front of their readers. Operators also want to run it without internet
access ([PRODUCT.md](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#who-it-is-for)). Both
must hold before the code exists, so that every feature checks itself against them.

## Considered Options

- The branding settings of [pivotkit](https://github.com/eizedev/pivotkit), the maintainer's earlier
  project: name, docs links, icon and support line.
- The same settings, plus JSON Schemas served by Pagestone itself, the docs in the container image,
  and a display name for the command line.

For the command line's display name:

- the name it was started under (`argv[1]`)
- a setting

For the webhook of a job, whose address the caller gives:

- always allowed, with protection against private addresses
- off by default, switched on by the operator
- only addresses from a list the operator keeps

## Decision Outcome

Chosen option: pivotkit's settings plus served schemas, docs in the image and a CLI display name
from a setting. Webhooks are off by default and the operator switches them on, as the secure
default ([PRODUCT.md, principle 2](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)); why not a list of allowed
addresses: reason not recorded.

**An operator can replace**, each with a default that says Pagestone and links its docs:

- the name: the OpenAPI title, the MCP server's title and error texts
- the command line's display name in help and messages: `branding.name` or `PAGESTONE_CLI_NAME`,
  default `pagestone`
- the docs base URL, or no docs links at all
- the base URL of the JSON Schemas
- the icon and the support line
- the producer in a PDF's metadata
- the `User-Agent` of webhook requests

The display name of the command line does not come from `argv[1]`: aliases, wrappers and the npm
shim on Windows give the wrong name there. The commands themselves stay `pagestone` and
`pagestone-server`; a symlink under another name is the operator's choice.

**Fixed**, on every installation: the commands `pagestone` and `pagestone-server` (added on
[#31](https://github.com/eizedev/pagestone/issues/31)), the npm package name, the `PAGESTONE_`
prefix of environment variables, the MCP tool names and the field names of every schema. They stay
fixed as in pivotkit; the reason is not recorded. All but the npm name are also
[public interface](../versioning.md#what-is-public-interface).

**Offline:**

- Fonts, ECharts and Mermaid come with Pagestone. The container image also brings Chromium and
  needs no download. An npm install downloads no browser: `npx playwright-core install
  chromium-headless-shell` fetches Chromium once. Sites without internet access use the image.
- No telemetry, no update check, no error reporting.
- Pagestone connects only to targets the operator configures: OpenID Connect issuers, and later
  Kroki and connectors. The one other target is a webhook: a caller gives its address per job, only
  when the operator has switched webhooks on. They are off by default, and a webhook never reaches
  a private address ([#36](https://github.com/eizedev/pagestone/issues/36)).
- A default render makes no connection. The docs and schema base URLs are only written into links
  and `$id` values; Pagestone never fetches them.
- The server serves its own JSON Schemas under `/v1/schemas/`, with `$id` values from the
  configured base URL. Validation never fetches.
- The image serves the docs under `/docs`, so operators have them without internet access. A
  setting switches this off.

[Network requests](../network-requests.md) lists every connection Pagestone makes. Every pull
request that adds a connection updates that page.

Built by [#25](https://github.com/eizedev/pagestone/issues/25) (branding settings),
[#339](https://github.com/eizedev/pagestone/issues/339) (the icon),
[#38](https://github.com/eizedev/pagestone/issues/38) (docs in the image) and
[#39](https://github.com/eizedev/pagestone/issues/39) (served schemas, and an end-to-end test that
prints in a container started with `--network none`).

### Consequences

- Good: an operator can show their own name, links and icon in the service, its answers, its PDFs
  and the command line's messages.
- Good: Pagestone runs on networks without internet access, and an operator can see every
  connection it makes.
- Bad: the name does not go away completely. The command, the npm package and the environment
  prefix still say Pagestone, `PAGESTONE_CLI_NAME` included.
- Bad: every text people see must read the name and links from the settings, and every new
  connection needs an entry on that page.
