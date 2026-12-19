---
title: Security baseline
description: What Pagestone guarantees about untrusted input, the print browser, the server and the container image, each promise with the code that enforces it and the test that proves it.
---

# Security baseline

This page lists what Pagestone guarantees, one promise per row. Each row names the code that
enforces the promise and a test that fails when it breaks. It is for operators who must answer for
what Pagestone can do, and for reviewers who check a release against it. A promise that loses its
code or its test is a defect. A way around one is a vulnerability: report it as
[SECURITY.md](https://github.com/eizedev/pagestone/blob/main/SECURITY.md) says.

Paths are in the [repository](https://github.com/eizedev/pagestone). A test is named as its file and
the start of its title.

## What Pagestone trusts

- **Untrusted:** everything a caller sends. That is the data, the Markdown and HTML text, the
  report schema, the design tokens, pictures and diagram source, and over REST and MCP the caller
  and the AI model themselves.
- **Trusted:** the operator's configuration, its token and key files, and the templates in
  `templates.dir`. Such a template prints what its files hold; its worker bounds time and memory,
  but is no security boundary ([your own templates](concepts/templates.md#your-own-templates)). A
  caller's own template comes later, sandboxed
  ([#44](https://github.com/eizedev/pagestone/issues/44)).

## The print browser

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| The print page runs with JavaScript off, behind a content security policy that allows only `data:` for images and fonts. | `src/engine/pdf/chromium/print-page.ts` | `test/engine/pdf/print-layers.test.ts`: `the content security policy stops scripts and requests` |
| Every request of the print page except `data:` is blocked, and a navigation of its main frame fails the job. | `src/engine/pdf/chromium/isolated-page.ts` | `test/engine/pdf/print-page.test.ts`: `a navigation of the print page fails the whole job` |
| Chromium always runs with its sandbox. A browser with a switch that turns part of it off is refused with `unsafe`. | `src/engine/pdf/chromium/launch.ts` | `test/engine/pdf/chromium-engine.test.ts`: `refuses to start a browser without its sandbox` |
| At `browser.sandbox` `full`, the default, a browser that uses the `setuid` helper or lacks the system call filter is refused ([decisions 0008 and 0009](concepts/printing.md#the-sandbox-level)). | `src/engine/pdf/chromium/sandbox-level.ts` | `test/engine/pdf/sandbox-level.test.ts`: `full refuses the layers read to lack user namespaces or the filter` |
| Chromium gets no environment variable of the server and none that steers it, such as `LD_PRELOAD` or a proxy. | `src/engine/pdf/chromium/browser-environment.ts` | `test/engine/pdf/browser-environment.test.ts`: `the running browser gets no variable of the server's own` |
| Chromium's background services are off, and it contacts nobody while it starts, prints and idles. | `src/engine/pdf/chromium/launch.ts` | `test/engine/pdf/background-services.test.ts`: `Chromium contacts nobody` |

[Printing](concepts/printing.md) describes every layer of the print page and the sandbox.

## Untrusted input

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| Markdown and HTML pass one sanitising path with a fixed allowlist: no scripts, styles, forms, frames or images, and links only to `https`, `mailto` and `#`. | `src/engine/text/sanitise.ts` | `test/engine/text/sanitise.test.ts`: `known bypasses` |
| Charts are drawn on the server as SVG, without a browser, and pass an allowlist without scripts, links, images or event handlers. | `src/engine/charts/echarts/renderer.ts`, `src/engine/svg/chart.ts` | `test/engine/svg/chart.test.ts`: `svg sanitiser`; `test/engine/charts/hostile.test.ts`: `stay text in every chart type` |
| Diagrams and caller drawings pass one SVG check: nothing that runs, links out or loads, within limits of size and drawing cost ([SVG check](concepts/svg.md)). | `src/engine/svg/check.ts` | `test/engine/svg/check.test.ts`: `what a drawing may not hold` |
| Mermaid draws in a page of its own that runs only the bundled Mermaid. Caller text reaches it only as diagram source, and an `init` directive cannot loosen it. | `src/engine/pdf/chromium/mermaid-page.ts` | `test/engine/pdf/mermaid-page.test.ts`: `Mermaid is loaded, and the page runs no other script`; `test/engine/diagram/mermaid.test.ts`: `script and HTML in labels stay text` |
| A template renders in a fresh worker that sees no environment variable and no file, ended at its limits of time, memory and output. | `src/engine/templates/host.ts`, `src/engine/templates/limits.ts` | `test/engine/templates/containment.test.ts`: `the timeout, the output cap and an abort end a render`, `a template reaches no file` |
| One time limit covers the whole render, also a step that ignores its signal. | `src/engine/job.ts` | `test/engine/job.test.ts`: `a step that does not end on its signal still ends the job at the limit` |
| Input counts against limits before it is used: the request body, data, text, pictures, SVG and pages ([limits](concepts/limits.md)). | `src/server/body.ts`, `src/engine/schema/limits.ts`, `src/engine/budget.ts` | `test/server/bodies.test.ts`: `a body over limits.requestBytes is request-too-large`; `test/engine/text-bytes-budget.test.ts` |
| REST and MCP take no file paths. The command line reads only the files it is given, under its root folder, without following a link out of it. | `src/cli/files.ts` | `test/cli/files.test.ts`: `refuses a path with`, `refuses an absolute path outside the root` |
| Every finished PDF is checked before it leaves: no JavaScript, forms, attachments or launch actions, and links only to `https`, `mailto` and in-document targets. | `src/engine/pdf/finished-engine.ts`, `src/engine/pdf/finish/check.ts` | `test/engine/pdf/factories.test.ts`: `every engine factory`; `test/engine/pdf/finish.test.ts`: `the check refuses` |
| A PDF names no browser, user, host or path of the machine that printed it. | `src/engine/pdf/finish/metadata.ts` | `test/engine/pdf/finished-print.test.ts`: `the engine's PDFs name no user, host or path` |
| An error holds no value of the request: no data, text, column or data set name. | `src/engine/errors.ts` | `test/engine/error-privacy.test.ts`: `the error holds no value of the request` |

## The server

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| Without sign-in, the server listens only on loopback unless the operator sets `server.allowUnauthenticated` ([running without sign-in](reference/rest-api.md#running-without-sign-in)). | `src/server/open.ts` | `test/server/server.test.ts`: `refuses an address beyond loopback without sign-in` |
| At `browser.sandbox` `setuid`, a server without sign-in that other machines can reach does not start unless the operator sets `server.allowUnauthenticatedSetuid`. | `src/server/sandbox.ts` | `test/server/sandbox.test.ts`: `an open server at setuid does not start` |
| With sign-in, every route with a scope needs a token that has it, on loopback too ([routes](reference/rest-api.md#routes)). Tokens are kept as hashes and never logged. | `src/server/auth/sign-in.ts`, `src/engine/auth/tokens.ts` | `test/server/auth.test.ts`: `names the token of each request by its name` |
| An OpenID Connect issuer is reached only over `https`, or plain `http` to loopback with `auth.allowInsecureIssuers`. | `src/server/auth/discovery.ts` | `test/server/auth/oidc.test.ts`: `refuses an issuer on plain http` |
| Every route except the health probes refuses a foreign `Host` and any `Origin`, before sign-in and before the body is read. | `src/server/guard.ts`, `src/mcp/http.ts` | `test/server/guard.test.ts`: `a foreign Host is refused on every route`, `an Origin is refused` |
| With sign-in, a job belongs to the token that created it; another token gets 404. A job and its PDF are gone after `jobs.ttlMs`. | `src/server/jobs/store.ts`, `src/server/jobs/jobs.ts` | `test/server/auth.test.ts`: `belong to the token that created them`; `test/server/jobs.test.ts`: `a job past its time to live answers 404` |
| Parallel renders, the wait list and each caller's jobs are bounded; past a bound the answer is 429 at once. | `src/server/slots.ts`, `src/server/jobs/admission.ts` | `test/server/concurrency.test.ts`: `past limits.concurrency.waitList gets 429 at once`; `test/server/jobs-limits.test.ts` |
| The request log holds nothing a caller sent, even at debug. | `src/server/log.ts`, `src/server/requests.ts` | `test/server/request-log.test.ts`: `nothing a caller sent reaches the log` |
| Webhooks are off by default. On, they go only to `https` and never reach loopback, private, link-local or metadata addresses, checked again on the connected socket. | `src/server/webhooks/target.ts`, `src/server/webhooks/address.ts` | `test/server/webhooks-server.test.ts`: `without webhooks, a job that names one gets 422`; `test/server/webhook-send.test.ts`: `the socket's address is checked once more` |
| A server without sign-in beyond loopback, with webhooks on, starts only with `webhooks.allowedHosts`. | `src/server/webhooks/start.ts` | `test/server/webhooks-server.test.ts`: `without sign-in beyond loopback, webhooks to any host do not start the server` |
| Every webhook message is signed; with webhooks on and no usable key, the server does not start. | `src/server/webhooks/send.ts`, `src/server/webhooks/keys.ts` | `test/server/webhooks.test.ts`: `delivers one signed message` |

## Offline and neutral

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| No telemetry, update check or error reporting. A default render makes no connection ([network requests](network-requests.md)). | the absence of such code; `src/engine/pdf/chromium/launch.ts` for Chromium | `test/engine/offline.test.ts`: `every block type and each template's example render without a connection`; the image's check without a network in `.github/workflows/image-check.yml` |
| The print browser is downloaded only with consent: a yes in a terminal, `browser.autoInstall` or `pagestone install-browser`, never during a request ([decision 0007](decisions/0007-browser-consent.md)). | `src/cli/browser.ts`, `src/engine/pdf/chromium/install.ts` | `test/cli/ensure-browser.test.ts`: `without a terminal or the setting it downloads nothing` |

## The container image

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| The image runs as its own user, not as root. | `docker/Dockerfile` | `test/repository/container.test.ts`: `the image runs as its own user, not as root` |
| The only `setuid` file is Chromium's sandbox helper of the same build. | `docker/Dockerfile` | `test/repository/container.test.ts`: `the image brings the setuid helper of the same build` |
| The Compose file runs it with a read-only root, no capabilities, `no-new-privileges`, the seccomp profile and limits on memory and processes. | `docker/compose.yaml`, `docker/seccomp.json` | `test/repository/container.test.ts`: `the Compose file runs the image hardened, with the seccomp profile` |

The hardening of the last row comes from the Compose file, or the same flags on `docker run`, not
from the image itself ([what the Compose file sets](getting-started/container.md#what-the-compose-file-sets)).
