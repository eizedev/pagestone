---
title: Chromium never prints without its sandbox, and a lowered sandbox is the operator's choice
description: Pagestone prints only with Chromium's whole sandbox by default; an operator's setting lets it print with Chromium's helper and without the syscall filter on hosts that cannot give more, with a warning, and an open server at that level needs a setting of its own.
status: accepted
date: 2026-12-19
---

# 0008 Chromium never prints without its sandbox, and a lowered sandbox is the operator's choice

Source: [#503](https://github.com/eizedev/pagestone/issues/503), and
[#515](https://github.com/eizedev/pagestone/pull/515), which builds it.
[#524](https://github.com/eizedev/pagestone/issues/524) spells out what `full` refuses.
It amends no record: none stated the sandbox rule before.

## Context and Problem Statement

Pagestone prints content from callers in Chromium. On Linux, Chromium's sandbox has two layers:
namespaces of its own for each page, set up with user namespaces or its `setuid` helper, and the
seccomp-bpf filter of system calls. Since #512, Pagestone reads which layers the running browser
has. Some hosts cannot give both: a NAS appliance with Linux 4.4 has neither user namespaces nor
seccomp. There Chromium starts only with its `setuid` helper, and then without the filter. The
container image did not bring the helper, so such a host could not print at all. Pagestone is a
general tool, run by operators on hosts they do not always choose. It should be secure by default,
but not lock out an operator whose host cannot give the strongest setup.

## Considered Options

- Refuse every host without both layers.
- Print with whatever sandbox Chromium sets up, and report the layers.
- Run Chromium without its sandbox where it cannot set one up (`--no-sandbox`).
- A sandbox level the operator sets: the whole sandbox by default, the `setuid` helper without the
  filter only when the operator asks for it.

## Decision Outcome

Chosen option: a sandbox level the operator sets. Refusing every such host locks its operators
out. Printing with whatever runs lowers the sandbox without anyone deciding it. Running without a
sandbox leaves nothing between caller content and the host.

- Chromium never prints without a sandbox. `--no-sandbox` and the other switches that turn it off
  stay refused, at every level.
- `browser.sandbox` is `full` by default: the browser fails to start with the code `sandbox` when
  its layers are read to lack user namespaces or the filter. A browser read to run with the
  `setuid` helper lacks user namespaces, so `full` refuses it whatever its filter. That covers
  the layer values `setuid`, `setuid+seccomp` and `setuid+unknown`, where Pagestone cannot tell
  whether a filter is Chromium's own ([which layers run](../concepts/printing.md#which-layers-run)).
  Layers that cannot be read at all are not refused, and show as `unknown`, with a warning that
  `full` could not check them.
- `setuid` lets the browser print with its `setuid` helper and without the filter. It refuses no
  layers, so it also admits user namespaces without the filter (`namespaces`). The server, `render`
  and `mcp` warn once the browser started, and `started`, `install-browser --check` and
  `--version` show the level.
- A server at `setuid` without sign-in that other machines may reach does not start, unless the
  operator also sets `server.allowUnauthenticatedSetuid`. Other machines may reach it when it
  listens beyond loopback, or when `server.publicUrl` or `server.allowedHosts` names a host beyond
  it, as a proxy or another container in front of it needs. With it, the server warns at its start
  and every hour. Webhooks on an open server stay refused without such an exception. The rule
  keys on the level the operator set, as it decides before the browser starts: its messages say
  the browser "may" lack the filter, which it has where the kernel offers seccomp. A proxy on the
  same machine that sends a loopback `Host` cannot be seen, so a server at `setuid` without
  sign-in on loopback warns at its start.
- The container image brings the helper from Playwright's full Chromium of the same build,
  root-owned with mode 4755. The image build checks the helper against a SHA-256 the Dockerfile
  pins for each architecture, so a changed download fails the build rather than becoming root's
  program. A new Playwright build needs new values, read from its image check. No other file keeps a `setuid` or `setgid` bit, nor any file a
  file capability; the image check verifies both. Under the hardened
  Compose file (`no-new-privileges`) it is inert, and on a host with user namespaces Chromium uses
  those first.

### Consequences

- Good: a host without user namespaces and seccomp prints, and the operator chose the cost.
- Good: the default stays the whole sandbox, and every lowered setting shows in the log.
- Bad: at `setuid` on a kernel without seccomp, code that takes over a page can make every system
  call the kernel offers.
- Bad: the image build downloads the full Chromium for one file, and the image holds one `setuid`
  file.
