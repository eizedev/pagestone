---
title: Quick start
description: Install Pagestone and print a first PDF three ways - with the command line, from the REST service with one curl call, and from an AI client over MCP.
---

# Quick start

There are three short paths to a first PDF: the command line for scripts and CI, the REST service
for applications, and MCP for AI clients. The simplest first path is the
[container image](container.md): it brings the print browser and needs no Node.js. This page uses
the npm package ([install](#install)).

## Install { #install }

Pagestone needs Node.js 24 from 24.15, or Node.js 26 or later. It has no release yet, so build the
package from the repository and install it:

```bash
git clone https://github.com/eizedev/pagestone.git
cd pagestone
npm ci
npm run build
npm install --global "$(npm pack --silent)"
```

If npm may not write to its global folder, give it one of your own first, for example with
`npm config set prefix ~/.local` and `~/.local/bin` on your `PATH`.

From the first release, 0.1.0, `npm install --global pagestone` installs it without the build. The
commands below use the examples in the repository's `examples/` folder, so run them in its folder.

The npm package brings no print browser, Chromium's headless shell. The first render below asks in
the terminal whether to download it, and goes on after a yes. It asks again when an update needs a
new build. In a script, or for the server, run `pagestone install-browser` first, or set
`PAGESTONE_BROWSER_AUTO_INSTALL=true` ([the print browser](../reference/cli.md#the-print-browser)).
If a render exits with 4 and the code `browser-sandbox`, the host does not let the browser set up its
sandbox. Ubuntu 23.10 and later block it by default
([printing](../concepts/printing.md#the-sandbox)). With the code `browser-launch` on Linux, the system may
lack libraries the browser needs ([the list](../reference/cli.md#libraries-on-linux)).

## Command line { #command-line }

```bash
pagestone render examples/report.json -o report.pdf
```

`report.pdf` is the example report. A render with warnings still writes the PDF and lists each
warning on standard error with its code and what to do
([how Pagestone reports problems](index.md#how-pagestone-reports-problems)). Check a request
without printing with `pagestone validate examples/report.json`. The
[command line](../reference/cli.md) page has every command, option and exit code.

## REST service { #rest }

Start the server in one terminal and send it the example from another:

```bash
pagestone-server
```

```bash
curl --fail-with-body --json @examples/report.json http://127.0.0.1:8080/v1/render --output report.pdf
```

Without sign-in, the server listens only on loopback, port 8080
([running without sign-in](../reference/rest-api.md#running-without-sign-in)). It renders a few requests at once,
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
