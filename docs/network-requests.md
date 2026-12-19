---
title: Network requests
description: Every network connection Pagestone makes, and the ones it never makes - for operators who run it without internet access or must answer for what it contacts.
---

# Network requests

Pagestone sends nothing home. It connects only to targets the operator configures, and to a job's
webhook when the operator has switched webhooks on. An npm install also downloads the print browser
after a yes or the operator's setting. A default render makes no connection at all.
This page lists every connection, so an operator can set up a firewall or answer for what
Pagestone contacts.

Pagestone is not released yet, so this page is the list it is built against. Each entry names the
issue that builds it, and that pull request checks the entry against the code. Every pull request
that adds a connection lists it here, as [decision 0002](decisions/0002-neutral-and-offline.md) says.

## Never

Pagestone has none of these:

- telemetry or usage statistics
- update or version checks
- error reporting
- fonts, scripts or images from another host

## Installing

- **Container image**: needs no download at run time. It brings Chromium, the fonts, ECharts and
  Mermaid ([#37](https://github.com/eizedev/pagestone/issues/37)). Its build downloads Chrome
  Headless Shell, and Playwright's full Chromium of the same build for its `setuid` sandbox helper,
  through Playwright's installer, and keeps only the helper of the latter.
- **npm**: `npm install` downloads no browser. Pagestone fetches it only with consent: a yes when
  `render` asks in a terminal, the operator's setting `browser.autoInstall`, or
  `pagestone install-browser`. It fetches Chrome Headless Shell and FFmpeg from `cdn.playwright.dev`,
  FFmpeg with `playwright.download.prss.microsoft.com` as Playwright's fallback, or from the mirror
  in `PLAYWRIGHT_DOWNLOAD_HOST`. `--dry-run` lists the first address of each file
  ([command line](reference/cli.md#the-print-browser)). Nothing else downloads anything, and
  nothing downloads during a request. Sites without internet access use the image.

## Rendering

A render with the default settings makes no connection, whatever the template, chart or diagram.

- The print page blocks every request except `data:` URLs ([printing](concepts/printing.md)). So
  does the page that draws Mermaid diagrams, and WebRTC sends no UDP
  ([diagrams](concepts/diagrams.md#how-it-is-drawn)).
- Markdown and HTML text loads nothing. Sanitising drops images, styles, frames and every other
  element that could fetch, before the print page sees the text
  ([text](concepts/text.md)).
- Charts are drawn on the server. ECharts makes no request, and the SVG it gives passes an
  allowlist without links or images ([charts](concepts/charts.md)).
- Fonts, ECharts and Mermaid come with Pagestone.
- Chromium's own background services, such as its update and safe-browsing checks, are switched
  off, and Pagestone refuses a browser that runs with one of them on. A test sees no request from
  Chromium while it starts, prints and idles ([printing](concepts/printing.md#background-services)).
- Validation uses the JSON Schemas that come with Pagestone and never fetches one. The server
  serves them under `/v1/schemas/` itself ([REST API](reference/rest-api.md#the-schemas)).
- The docs and schema base URLs only appear in links and `$id` values. Pagestone never fetches them.
- The docs the image serves under `/docs/` load nothing from another host. Their content security
  policy allows only the server's own origin, and the image's check opens them in its browser
  without a network ([REST API](reference/rest-api.md#the-docs)).

Two tests check this:

- A test validates and renders a request with every block type, a diagram included, and the
  example of each built-in template with the real print browser. While it runs, every fetch,
  socket connection and DNS lookup of the process's main thread throws
  ([`test/engine/offline.test.ts`](https://github.com/eizedev/pagestone/blob/main/test/engine/offline.test.ts)).
- The container image's check in CI prints the example of each built-in template in a container
  without a network, where no part of Pagestone can connect, its template worker and its browser
  included. The server in that container serves its schemas and renders, and the image's browser
  opens its docs there
  ([`image-check.yml`](https://github.com/eizedev/pagestone/blob/main/.github/workflows/image-check.yml)).

## Targets the operator configures or switches on

The server connects to these. Each connection to a host name starts with a DNS lookup.

- each OpenID Connect issuer in `auth.issuers`, to read its signing keys: its
  `/.well-known/openid-configuration`, then the key set at the `jwks_uri` that names, which may be
  on another host. At the start, every hour, and at most once a minute for an unknown key. Only
  `https`, or plain `http` to loopback for a test issuer; no redirects, at most 256 KiB and
  10 seconds per answer ([the issuer's keys](reference/tokens.md#the-issuers-keys))
- the webhook a caller gives a job, sent when the job succeeds or fails. Webhooks are off by
  default; the operator switches them on. A webhook never reaches the server's own network
  ([what a webhook may reach](reference/webhooks.md#what-a-webhook-may-reach)).

Later:

- a Kroki server for PlantUML and Graphviz diagrams, off by default
  ([#51](https://github.com/eizedev/pagestone/issues/51))
- connectors for queue, storage and delivery, each one opt-in
  ([#54](https://github.com/eizedev/pagestone/issues/54))
