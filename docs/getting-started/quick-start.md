---
title: Quick start
description: Install Pagestone and print a first PDF three ways - with the command line, from the REST service with one curl call, and from an AI client over MCP.
---

# Quick start

There are three short paths to a first PDF: the command line for scripts and CI, the REST service
for applications, and MCP for AI clients. This page uses the npm package ([install](#install)).

With Docker, the [container image](container.md#try-it) starts with two commands: it brings the
print browser and needs no Node.js. It also runs on an older host without user namespaces and
seccomp, such as a NAS with Linux 4.4, with [a command of its own](container.md#older-host) and one layer
less in the browser's sandbox.

## Install { #install }

Pagestone needs Node.js 24 from 24.15, or Node.js 26 or later:

```bash
npm install --global pagestone
```

If npm may not write to its global folder, give it one of your own first, for example with
`npm config set prefix ~/.local` and `~/.local/bin` on your `PATH`. To try the state of `main`, or
to work on Pagestone, build the package from a checkout instead
([CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#set-up)).

The npm package brings no print browser, Chromium's headless shell. The first render below asks in
the terminal whether to download it, and goes on after a yes. It asks again when an update needs a
new build. In a script, or for the server, run `pagestone install-browser` first, or set
`PAGESTONE_BROWSER_AUTO_INSTALL=true` ([the print browser](../reference/cli.md#the-print-browser)).
If a render exits with 4 and the code `browser-sandbox`, the host does not let the browser set up its
sandbox. Ubuntu 23.10 and later block it by default
([printing](../concepts/printing.md#the-sandbox)). With the code `browser-launch` on Linux, the system may
lack libraries the browser needs ([the list](../reference/cli.md#libraries-on-linux)).

### Check the package { #verify }

Each release is published by the repository's release workflow with npm provenance. The package's
page on npm shows it under Provenance: it must name the repository `eizedev/pagestone`, the
workflow `.github/workflows/release.yml` and the commit of the release tag.

`npm audit signatures` checks the registry's signatures and that the provenance attestation is
valid; it does not show who built the package. It works only in a project folder, not for global
packages, so install the same version, the one `pagestone --version` prints, into an empty
folder. The registry serves a global install the same tarball.

```bash
mkdir pagestone-check && cd pagestone-check
npm install pagestone@<version>
npm audit signatures --json --include-attestations
```

In its `verified` list, the entry with `"name": "pagestone"` must have `attestations.provenance`.
The list holds every dependency too, so search for that name. Without the options, npm prints only
how many packages have a verified attestation; a package without one is not counted and fails
nothing.

## A first request { #a-first-request }

A render request holds the data, the report and, if you like, its design. Write a short one into
an empty folder:

```bash
cat > report.json <<'EOF'
{
  "schemaVersion": 1,
  "data": [
    {
      "name": "tickets",
      "format": "csv",
      "content": "team,opened,closed\nPlatform,128,131\nData,74,69\nWeb,203,210\n",
      "types": [
        { "column": "opened", "type": "number" },
        { "column": "closed", "type": "number" }
      ]
    }
  ],
  "report": {
    "schemaVersion": 1,
    "title": "Support report",
    "sections": [
      {
        "title": "Overview",
        "blocks": [
          { "type": "kpi", "label": "Tickets closed", "value": 410, "target": { "value": 400, "label": "Target", "better": "higher" } },
          { "type": "text", "format": "markdown", "content": "Every team closed more tickets than it opened, apart from **Data**." },
          {
            "type": "chart",
            "chart": "bar",
            "data": "tickets",
            "category": "team",
            "series": [
              { "column": "opened", "label": "Opened" },
              { "column": "closed", "label": "Closed" }
            ]
          },
          { "type": "table", "data": "tickets", "total": { "label": "Total", "columns": ["opened", "closed"] } }
        ]
      }
    ]
  }
}
EOF
```

It has one data set from CSV, and a section with a key figure, a sentence of Markdown, a bar chart
and a table of the same rows with a total. The [blocks](../reference/blocks.md) page has every
block, and the repository's
[`examples/`](https://github.com/eizedev/pagestone/tree/main/examples) folder a longer request for
each built-in template.

## Command line { #command-line }

```bash
pagestone render report.json -o report.pdf
```

A render with warnings still writes the PDF and lists each warning on standard error with its code
and what to do ([how Pagestone reports problems](index.md#how-pagestone-reports-problems)). Check a
request without printing with `pagestone validate report.json`. The
[command line](../reference/cli.md) page has every command, option and exit code.

## REST service { #rest }

Start the server in one terminal and send it the request from another, in the same folder:

```bash
pagestone-server
```

```bash
curl --fail-with-body --json @report.json http://127.0.0.1:8080/v1/render --output report.pdf
```

`--json` needs curl 7.82 or later; with an older curl, send
`--data-binary @report.json --header 'Content-Type: application/json'` instead.

Without sign-in, the server listens only on loopback, port 8080
([running without sign-in](../reference/rest-api.md#running-without-sign-in)). For another port,
start it with `PAGESTONE_SERVER_PORT=9000 pagestone-server`.

Outside a container with a memory limit, it renders one request at a time, its one slot, and lets
two more from the same caller wait ([capacity](../reference/operations.md#capacity)). A program that
sends more at once gets 429 `server-busy` for the rest. Send those as
[jobs](../reference/rest-api.md#jobs), which wait their turn. The first command keeps the `id` from
the answer, the second shows the job's `state`:

```bash
job=$(curl --fail-with-body --json @report.json http://127.0.0.1:8080/v1/jobs |
  node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).id')
curl --fail-with-body "http://127.0.0.1:8080/v1/jobs/$job"
```

Once the state is `succeeded`, fetch the PDF:

```bash
curl --fail-with-body "http://127.0.0.1:8080/v1/jobs/$job/result" --output report.pdf
```

The [REST API](../reference/rest-api.md) page has every route,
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
