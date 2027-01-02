---
title: Getting started
description: Try Pagestone and get a first PDF - with Docker, on an older host such as a NAS, with Docker Compose or with npm - then run it for real, how it reports problems, and what it takes on disk.
---

# Getting started

## Try it { #try-it }

Pick what you have, copy the lines, and see a PDF. The files go into a new folder, `pagestone-try`.
The commands are for bash; on Windows, use WSL.

=== "Docker"

    **Docker.** Start the server:

    ```bash
    mkdir -p pagestone-try && cd pagestone-try
    curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.5.0/docker/seccomp.json
    docker run --rm -p 127.0.0.1:8080:8080 \
      --cap-drop ALL --security-opt no-new-privileges \
      --security-opt seccomp=seccomp.json \
      -e PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true \
      ghcr.io/eizedev/pagestone:0.5
    ```

    Once it says `ready`, open <http://127.0.0.1:8080/> and click `showcase.pdf`: key figures, charts
    and a table, printed by your server. The page also shows how to print your own. Ctrl+C
    stops the server.

    The first file lets the print browser use its whole sandbox. If the server stops with
    `browser-sandbox`, [what the host needs](host.md) checks the host in one line and says what to
    change. If Docker answers "seccomp is not enabled in your kernel", or that check finds no user
    namespaces, use the commands for an [older host or NAS](#older-host-or-nas). They print with a
    weaker sandbox.

=== "Older host or NAS"

    **Older host or NAS.** Where the kernel has no user namespaces and no seccomp, such as on a NAS
    with Linux 4.4, print an example with Docker, without a server and without a network:

    ```bash
    mkdir -p pagestone-try && cd pagestone-try
    curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.5.0/examples/sla.json
    docker run --rm -i --network none \
      --cap-drop ALL --cap-add SYS_ADMIN --cap-add SYS_CHROOT \
      -e PAGESTONE_BROWSER_SANDBOX=setuid \
      --entrypoint pagestone ghcr.io/eizedev/pagestone:0.5 render - < sla.json > sla.pdf
    ```

    Open `sla.pdf`: a report with a cover, key figures, a chart and tables.

    It prints with a warning, as one layer of the browser's sandbox is missing: nothing filters its
    system calls. So print only content you trust this way. The server runs on such a host too, with
    sign-in: [a host without user namespaces](host.md#a-host-without-user-namespaces) sets it up and
    says what this level costs.

=== "Docker Compose"

    **Docker Compose.** Start the server, hardened as for real use:

    ```bash
    mkdir -p pagestone-try && cd pagestone-try
    curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.5.0/docker/compose.yaml
    curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.5.0/docker/seccomp.json
    export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.5 PAGESTONE_REPORTS=.
    docker compose pull
    docker compose up --detach --wait --wait-timeout 120
    ```

    Then open <http://127.0.0.1:8080/> and click `showcase.pdf`: key figures, charts and a table,
    printed by your server. The page also shows how to print your own. `docker compose down`
    stops the server.

=== "npm"

    **npm.** With Node.js 24 from 24.15, or Node.js 26 or later, print without a server:

    ```bash
    npm install --global pagestone
    mkdir -p pagestone-try && cd pagestone-try
    pagestone example
    pagestone render showcase.json --data energy=showcase.csv --output showcase.pdf
    ```

    The first render asks whether to download the print browser ([its size](#what-it-takes-on-disk)).
    Then open `showcase.pdf`: key figures, charts and a table. The
    [examples](examples.md#showcase) page says how to put your own data and words in its two files.

    If npm may not write to its global folder, or a render stops with `browser-sandbox`, as on Ubuntu
    23.10 and later, or with `browser-launch`, as where Linux lacks a library, [the quick start](quick-start.md#install) says what to do.

Started with Docker or Docker Compose as above, the server has no sign-in. Programs and containers on
the same host can reach it, and before Docker 28 also
[machines on the same network segment](https://docs.docker.com/engine/network/port-publishing/).
A first try also skips the check of the image's signature, which [running it for real](#next) has.

## Next { #next }

- **An example to change:** the [examples](examples.md) go from the data to the finished PDF, each with
  its files.
- **A request of your own:** the [quick start](quick-start.md#a-first-request) writes one, and sends
  it by [command line](quick-start.md#command-line), [REST](quick-start.md#rest) and
  [MCP](quick-start.md#mcp) from an AI client.
- **Your own look:** [make a template](own-template.md) from a finished company design, or carry the values
  over [from Word](word-template.md). Then [give it to every report](company-design.md). Until then, the
  [built-in templates](../reference/templates.md) are ready to use.
- **From your own script:** [one command](without-a-server.md) prints a PDF without a server.
- **Run it for real:** the [container image](container.md), its signature checked, hardened and with
  sign-in; the [npm server as a service](service.md); or an untested [Kubernetes](kubernetes.md)
  example.

[Pagestone in a chain](../concepts/chain.md) follows one document from another tool to your own
PDF, with an AI client or a script.

## How Pagestone reports problems

Pagestone prints whatever it can. When something prints but looks poor, such as a chart that had
to skip axis labels, you get a warning with the PDF. A render fails, with a code, only when the
request cannot print as sent. The
[problems](../reference/problems.md) page lists every code with what to do, and
`pagestone explain <code>` prints the same.

- **At your desk.** Check a request first with `pagestone validate request.json`, then render it.
  Read the warnings on standard error: each names its code, its place in the request and what to
  do.
- **Unattended.** Render with `--fail-on warning`, or have the operator set `render.failOn` to
  `warning`, so a render with warnings fails with exit code 1 instead of printing. Use `--json` for
  output a program reads, a [webhook](../reference/webhooks.md) for jobs, and the codes on the
  [log line](../reference/operations.md#lines) for alerts.
- **From an AI client.** The [MCP tools](../reference/mcp.md#warnings) put the warnings first in
  their result and ask the model to tell the user before the PDF is used.

## What it takes on disk

Measured on the package installed with `npm install --omit=dev` on macOS arm64. The
package differs a little on other systems. The browser differs more: on Linux amd64 the headless
shell takes about 291 MiB and FFmpeg 5 MiB.

| Part | About |
| --- | --- |
| the npm package, packed | 1.7 MiB |
| the package installed with its dependencies | 117 MiB, in 58 packages |
| Chromium's headless shell, installed in its folder ([the print browser](../reference/cli.md#the-print-browser)) | 210 MiB on disk |
| FFmpeg, which `pagestone install-browser` downloads too | 3 MiB on disk |
| the [container image](container.md), its files counted inside it | 579 MiB on amd64, 599 MiB on arm64 |

The package carries its own builds of Mermaid and ECharts, so it does not install either as a
dependency. Their licences, with those of the libraries their builds hold, are beside them in the
installed package's `dist/vendor/` folder; Mermaid's are in `mermaid/THIRD_PARTY_LICENSES.txt` there.
The image's size is measured by CI's `image` job on Linux.
