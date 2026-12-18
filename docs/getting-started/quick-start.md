---
title: Quick start
description: Install Pagestone and print a first PDF three ways - with the command line, from the REST service with one curl call, and from an AI client over MCP.
---

# Quick start

Three short paths to a first PDF, one for each way in: the command line for scripts and CI, the
REST service for applications, and MCP for AI clients. Each needs the package and the print browser
once ([install](#install)). The [container image](container.md) is the fourth way, for operators.

## Install { #install }

Pagestone needs Node.js 24.15 or later. It has no release yet, so build the package from the
repository and install it:

```bash
git clone https://github.com/eizedev/pagestone.git
cd pagestone
npm ci
npm run build
npm install --global "$(npm pack --silent)"
pagestone install-browser
```

`npm pack` leaves the package file in the repository's folder. Where npm may not write to its
global folder, give it one of your own first: `npm config set prefix ~/.local`, with
`~/.local/bin` on your `PATH`. From the first release, 0.1.0, `npm install --global pagestone`
installs it without the build. The commands below use the examples in the repository's
`examples/` folder, so run them in its folder.

`pagestone install-browser` downloads Chromium's headless shell, the browser that prints, and starts
it once with its sandbox ([the print browser](../reference/cli.md#the-print-browser)). It is the one
command that downloads anything. When it exits with 4 and the code `sandbox`, the host does not let
the browser set up its sandbox, as Ubuntu 23.10 and later do by default
([printing](../concepts/printing.md#the-sandbox)).

## Command line { #command-line }

```bash
pagestone render examples/report.json -o report.pdf
```

`report.pdf` is the example report. A render that prints with warnings still writes the PDF, and
lists each warning on standard error with its code and what to do
([how Pagestone reports problems](index.md#how-pagestone-reports-problems)). Check a request
without printing with `pagestone validate examples/report.json`. The
[command line](../reference/cli.md) page has every command, option and exit code.

## REST service { #rest }

Start the server in one terminal, and send it the example from another:

```bash
pagestone-server
```

```bash
curl --fail-with-body --json @examples/report.json http://127.0.0.1:8080/v1/render --output report.pdf
```

Without sign-in, the server listens only on loopback, port 8080
([where it listens](../reference/rest-api.md#where-it-listens)). It renders a few requests at once,
as many as its slots, and lets two more from the same caller wait. A program that sends more at
once gets 429 `server-busy` for the rest: send those as [jobs](../reference/rest-api.md#jobs) to
`/v1/jobs`, which wait their turn. The [REST API](../reference/rest-api.md) page has every route,
and how to sign callers in with tokens before other machines reach the server.

## MCP client { #mcp }

An AI client starts `pagestone mcp` itself and renders through its tools. Make a folder for the
PDFs, such as with `mkdir ~/reports`. Add the server to the client's configuration, here in the
JSON of clients such as Claude Code, with the folder's absolute path:

```json
{
  "mcpServers": {
    "reports": {
      "command": "pagestone",
      "args": ["mcp", "--output", "/home/me/reports"]
    }
  }
}
```

Then ask the client for a report, for example:

```text
Make a one-page PDF report "Uptime in May" with a line chart of these daily figures:
99.9, 99.7, 100, 99.2, 99.95. Use Pagestone.
```

The model reads the schema it needs from the tools, renders, and gets a link to the PDF, a new
file in that folder. The tools ask it to tell you about any warnings first. The
[MCP tools](../reference/mcp.md) page has the tools, the HTTP endpoint of the REST service, and how
to sign in there.
