---
title: Print without a server
description: Print one PDF with a single command and be done, from a script or by hand - what a container, an npm install and a running server each need once and for each PDF.
---

# Print without a server

Pagestone does not have to run all the time. A script can start it for one PDF, and it is gone again
afterwards: no server, no port, no token.

## What you need { #needs }

| | A container for each PDF | Installed with npm | A running server |
| --- | --- | --- | --- |
| **Good for** | scripts on a computer with Docker | a computer that has Node.js | web applications, many users |
| **You need** | Docker on Linux, on a [host the browser can use](host.md) | Node.js 24 from 24.15, or Node.js 26 or later | either of the two, and a port |
| **Once** | download the image and one settings file | [install it](quick-start.md#install) with its print browser; on Linux, also some libraries, and on Ubuntu 23.10 or later a [permission for the browser](../concepts/printing.md#the-sandbox) | start it [with Docker](container.md#the-server-in-the-image) or [npm](quick-start.md#rest), and give each application a [token](../reference/tokens.md) |
| **For each PDF** | a container starts, prints and is removed | `pagestone render` | one web request |
| **What stays** | the image | the package and the browser | the server |

The print browser is Pagestone's own copy of Chrome, not the one on your desktop. The image has it
inside. An npm install keeps it for later runs; if you delete its folder, it only has to be downloaded
again. [What it takes on disk](index.md#what-it-takes-on-disk) lists the sizes.

Every way takes the same request: one JSON file with the report and its data. Your script builds it,
and [a first request](quick-start.md#a-first-request) shows a short one. Pagestone fetches no data and
sends no mail.

## One command { #command }

In an empty folder, get the settings file for Docker and a sample request:

```bash
curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.2.1/docker/seccomp.json
curl -fsSL -o request.json https://raw.githubusercontent.com/eizedev/pagestone/v0.2.1/examples/sla.json
```

Then print it:

```bash
docker run --rm --interactive --network none \
  --read-only --tmpfs /tmp:size=512m,mode=1777 --memory 2g --memory-swap 2g --pids-limit 512 \
  --cap-drop ALL --security-opt no-new-privileges --security-opt seccomp=seccomp.json \
  --entrypoint pagestone ghcr.io/eizedev/pagestone:0.2 \
  render - --fail-on warning < request.json > report.pdf
```

- The request goes in on standard input and the PDF comes out on standard output.
- `--network none` leaves the container without any connection. It needs none.
- `seccomp.json` lets the browser [set up its sandbox](host.md#the-seccomp-profile). Docker's own
  default blocks that. A NAS or an older host may need [another command](index.md#older-host-or-nas).
- `--fail-on warning` fails the command when something in the report needs a look, such as a table
  that is too wide. Leave it out to print anyway.
- When the command fails, throw `report.pdf` away: it is empty. The
  [exit code](../reference/cli.md#exit-codes) tells a script why; 125 and above come from Docker.
- Run `docker pull ghcr.io/eizedev/pagestone:0.2` now and then. Docker keeps the image it has, and this
  gets the fixes. [Published images](container.md#published-images) says more, also on the signature.

With npm, the same is `pagestone render request.json --output report.pdf --fail-on warning`.

The [monthly service reports](../recipes/service-reports.md) are a worked example: one PDF per customer,
also on a schedule or in [GitLab CI](../recipes/gitlab-ci.md).

## What was tested { #tested }

Every change to Pagestone runs the commands with Docker on Linux, on amd64 and arm64, with the image
and the files of that change. The npm command was tried by hand on macOS. Docker on macOS or Windows is
not tested.
