---
title: Security baseline
description: What Pagestone guarantees about untrusted input, the print browser, the server and the container image, each promise with the code that enforces it and the test that proves it.
---

# Security baseline

Five answers about the server as it comes. Ask whoever will run it which
[exceptions](#what-changes) apply.

- **Your data:** the caller, the program that asks for a PDF, chooses between two ways. A PDF
  [returned at once](#the-server) is not kept, nor is its data or a design sent with it. For one to
  [fetch later](reference/rest-api.md#jobs), the server saves the data until printing starts and the PDF
  for an hour. Its event log holds [no report data](reference/operations.md#privacy), but the caller's
  address, each saved PDF's ID and, with sign-in, the caller's name. Where the operator switches on
  [uploaded reports](concepts/uploaded-reports.md), the server keeps each one with the user name of who uploaded it,
  until it is deleted and its time in the trash is over
  ([details](concepts/uploads-setup.md#people)).
- **Connections:** the server sends no usage data. It contacts only what its operator switches on
  ([full list](network-requests.md)).
- **Access:** only programs on the same computer reach the server. They need no
  [sign-in](reference/tokens.md). With sign-in, printing takes a token, a digital key. Across a
  network, use sign-in and a [proxy that encrypts](reference/rest-api.md#where-it-listens).
- **Untrusted content:** what a caller sends never [runs as code or reads a file](#untrusted-input).
  It prints [without scripts or network, in a sandbox](#the-print-browser), a closed-off area meant to
  protect the computer.
- **Weaknesses:** report one [in private](https://github.com/eizedev/pagestone/blob/main/SECURITY.md#reporting-a-vulnerability).
  Only the [latest release](https://github.com/eizedev/pagestone/blob/main/SECURITY.md#supported-versions)
  gets fixes. Pagestone looks for no updates: watch for and install new releases and rebuilt Docker
  images. A [public notice](https://github.com/eizedev/pagestone/security/advisories) and the
  changelog name Pagestone's own fixed weaknesses.

### What changes these answers { #what-changes }

- **It runs in Docker:** the image alone
  [refuses to start](getting-started/container.md#the-server-in-the-image) without sign-in, unless a
  setting allows it. The ready-made Compose file sets that: the same computer, other containers and,
  before Docker 28, the local network can print without sign-in.
- **Other computers can reach it [without sign-in](reference/rest-api.md#running-without-sign-in)**,
  also through a proxy: anyone there can use it without a password. Turn sign-in on first.
- **PDFs to fetch later, without sign-in:** the ID in the log suffices to
  [fetch one](reference/operations.md#privacy). Protect the log like a PDF.
- **It crashes:** saved data and PDFs stay until the
  [next start](reference/rest-api.md#jobs) with the same settings deletes them.
- **An AI assistant uses it:** run by the assistant, Pagestone leaves PDFs
  [in a folder](reference/mcp.md#the-pdf) until someone deletes them. A server keeps each PDF up to an
  hour; whoever has its [link](reference/mcp.md#the-pdf) can open it, even with sign-in.
- **It runs on an old computer or a NAS** (storage appliance): the operator can allow a
  [weaker sandbox](concepts/printing.md#the-sandbox-level). Then print only content you trust.
- **Webhooks are on**, messages about a PDF's result: they carry its ID to
  [addresses callers name](reference/webhooks.md).
- **The log is set to `debug`:** an error message may quote report data.

## How to read this page { #how-to-read }

This page lists what Pagestone guarantees, one promise per row. Each row names the code that
enforces the promise and tests that check it. A test tries examples, not every case; where a part is
known to have no test, the row says so. The page is for operators who must answer for what Pagestone
can do, and for reviewers who check a release against it. A promise that loses its code or its test
is a defect. A way around one is a vulnerability: report it as
[SECURITY.md](https://github.com/eizedev/pagestone/blob/main/SECURITY.md) says.

Paths are in the [repository](https://github.com/eizedev/pagestone). A test is named as its file and
the start of its title, or as its file alone where all of it counts.

## What Pagestone trusts

- **Untrusted:** everything a caller sends. That is the data, the Markdown and HTML text, the
  report schema, uploaded reports, pictures and diagram source. So is a
  [design sent with a request](concepts/templates.md#a-look-for-one-print). Over REST and MCP, so are the
  caller and the AI model themselves.
- **Trusted:** the operator's configuration, its token and key files, the templates in
  `templates.dir`, with their designs, logos and pictures ([your own templates](concepts/templates.md#your-own-templates)), the reports in
  `reports.dir` ([reports on the server](concepts/reports.md)), the fonts in `fonts.dir`
  ([your own fonts](concepts/fonts.md#your-own-fonts)). A caller's own
  layout, CSS, logo and pictures are planned, sandboxed: [#44](https://github.com/eizedev/pagestone/issues/44).

Trusted does not mean without a fault. A damaged font, design or logo file must not stop the server or
fill its memory.

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| A damaged design, logo or font file does not stop the server. Its log names the file, and prints go on in the last good state ([a broken file](concepts/folders.md#a-broken-file)). | `src/server/folders.ts` | `test/server/default-template.test.ts`: `a broken change prints the last good state, a correction counts without a restart`, `starts with a broken logo, and refuses only what shows it until it is corrected`; `test/server/fonts.test.ts`: `a font added, broken and corrected counts without a restart` |
| A font file is unpacked and read only within limits. | `src/engine/fonts/tables.ts`, `src/engine/fonts/font-file.ts`, `src/engine/fonts/characters.ts` | `test/engine/fonts/font-file.test.ts`: `is not unpacked beyond what a font may hold`, `with thousands of names that share one text is read without a copy for each`, `with a list that gives every code of Unicode a glyph is refused, not kept` |

## The print browser

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| The print page runs behind a content security policy that allows no script and only `data:` for images and fonts. | `src/engine/pdf/chromium/print-page.ts` | `test/engine/pdf/print-layers.test.ts`: `the content security policy stops scripts and requests`; for the whole page, `test/engine/pdf/print-page.test.ts`: `no internal address, cloud metadata or outside host is reached`, `no file is read` |
| Every request of the print page except `data:` is blocked, and a navigation of its main frame fails the job. | `src/engine/pdf/chromium/isolated-page.ts` | `test/engine/pdf/mermaid-page.test.ts`, whose page has the same block: `requests of every kind reach nothing`; `test/engine/pdf/print-page.test.ts`: `a navigation of the print page fails the whole job` |
| Chromium always runs with its sandbox. A browser with a switch that turns part of it off is refused with `browser-unsafe`. | `src/engine/pdf/chromium/launch.ts` | `test/engine/pdf/chromium-engine.test.ts`: `refuses to start a browser without its sandbox`; `test/engine/pdf/sandbox-switches.test.ts`: `the check of the sandbox switches` |
| At `browser.sandbox` `full`, the default, a browser that uses Chromium's `setuid` helper or lacks the system call filter is refused, where its layers can be read ([the sandbox level](concepts/printing.md#the-sandbox-level), decisions 0008 and 0009). | `src/engine/pdf/chromium/sandbox-level.ts` | `test/engine/pdf/sandbox-level.test.ts`: `full refuses the layers read to lack user namespaces or the filter` |
| Chromium gets only the few environment variables it needs for its fonts, home and temporary files, and none that names a library, a hook or a proxy, such as `LD_PRELOAD`. | `src/engine/pdf/chromium/browser-environment.ts` | `test/engine/pdf/browser-environment.test.ts`: `the running browser gets no variable of the server's own and none that steers it` |
| Chromium's background services are off, and it contacts nobody while it starts, prints and idles. | `src/engine/pdf/chromium/launch.ts` | `test/engine/pdf/background-services.test.ts`: `Chromium contacts nobody while it starts, prints and idles` |

[Printing](concepts/printing.md) describes every layer of the print page and the sandbox.

## Untrusted input

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| Markdown and HTML pass one sanitising path with a fixed allowlist: no scripts, styles, forms, frames or images, and links only to `https`, `mailto` and `#`. | `src/engine/text/sanitise.ts` | `test/engine/text/sanitise.test.ts`: `known bypasses` |
| A named value is never read as Markdown or HTML: it goes in after the text is parsed and sanitised, escaped ([named values](concepts/values.md#a-value-is-data)). | `src/engine/text/fill.ts` | `test/engine/text/fill.test.ts`: `a value prints as typed in both formats, in code and in a table too` |
| A named value changes no link's host, path steps or mail recipients: such an address is dropped with a warning. A value may be a whole mail address only where the report leaves the whole recipient to it. | `src/engine/text/filled-address.ts` | `test/engine/text/fill.test.ts`: `a link's address is dropped with the warning when a value makes it none, or is all of it`, `a link's address takes no other host from a value` |
| Charts are drawn on the server as SVG, without a browser, and pass an allowlist without scripts, links, images or event handlers. | `src/engine/charts/echarts/renderer.ts`, `src/engine/svg/chart.ts` | `test/engine/svg/chart.test.ts`: `svg sanitiser`; `test/engine/charts/hostile.test.ts`: `stay text in every chart type` |
| Diagrams and caller drawings pass one SVG check: nothing that runs, links out or loads, within limits of size and drawing cost ([SVG check](concepts/svg.md)). | `src/engine/svg/check.ts` | `test/engine/diagram/mermaid.test.ts`: `an external image or style in the diagram fails the block and reaches nothing`; `test/engine/blocks/image.test.ts`: `scripts, HTML, links, event handlers and loaded styles are refused`; `test/engine/svg/cost.test.ts`: `the cost limit holds for one drawing`; `test/engine/svg/check.test.ts` |
| Mermaid draws in a page of its own that runs only the bundled Mermaid. Caller text reaches it only as diagram source and as checked values of the design, and an `init` directive cannot loosen it. | `src/engine/pdf/chromium/mermaid-page.ts` | `test/engine/pdf/mermaid-page.test.ts`: `Mermaid is loaded, and the page runs no other script`; `test/engine/diagram/mermaid.test.ts`: `cannot loosen security, bring HTML labels or change the design` |
| A design sent with a request is checked before anything prints, and reaches the stylesheet, the charts and the diagrams only as checked values. A layout, CSS, a logo or pictures beside it are refused, and no later print uses it. | `src/engine/schema/template-checks.ts`, `src/engine/schema/request.ts`, `src/engine/tokens/css.ts`, `src/engine/tokens/drawing.ts` | `test/engine/templates/sent-design-errors.test.ts`: `a sent design has the errors of the same design in a folder`; `test/engine/validate-tokens.test.ts`: `become only typed CSS`; `test/engine/charts/design.test.ts`: `refuses hostile token values`; `test/engine/diagram/theme.test.ts`: `refuses hostile values of a design`; `test/engine/templates/sent-template.test.ts`: `refuses ${what} at its place`, `changes only what it sets, and only its own print` |
| A template renders in a fresh worker without environment variables, ended at its limits of time, memory and output. | `src/engine/templates/host.ts`, `src/engine/templates/limits.ts` | `test/engine/templates/containment.test.ts`: `the timeout, the output cap and an abort end a render`, `the worker's heap ends a render`, `the worker sees no environment variable` |
| A template reads no file: LiquidJS takes partials only from the template's own files, held in memory, and data cannot name one. | `src/engine/templates/setup.ts` | `test/engine/templates/containment.test.ts`: `a template reaches no file` |
| One time limit covers the whole render, also a step that ignores its signal. It cannot interrupt work that runs in one go, such as reading the data or laying out a chart; the [limits](concepts/limits.md) bound that work, and raising them lengthens it. | `src/engine/job.ts` | `test/engine/job.test.ts`: `a step that does not end on its signal still ends the job at the limit` |
| Input counts against limits before it is used: the request body, data, text, pictures, SVG and pages ([limits](concepts/limits.md)). | `src/server/body.ts`, `src/engine/schema/limits.ts`, `src/engine/budget.ts` | `test/server/bodies.test.ts`: `a body over limits.requestBytes is request-too-large`; `test/engine/request-data.test.ts`: `all data sets of a request together`; `test/engine/text-bytes-budget.test.ts`; `test/engine/other-text-budget.test.ts`; `test/engine/image-bytes-budget.test.ts`; `test/engine/drawing-budget.test.ts`; `test/engine/budget-pages.test.ts` |
| REST and MCP take no file paths. The command line reads only the files it is given, under its root folder, and refuses a link that leaves it. | `src/cli/files.ts` | `test/cli/files.test.ts`: `refuses a path with ".."`, `refuses an absolute path outside the root`, `refuses a symbolic link that leads outside` |
| Every finished PDF is checked before it leaves: no JavaScript, forms, attachments or launch actions, and links only to `https`, `mailto` and in-document targets. | `src/engine/pdf/finished-engine.ts`, `src/engine/pdf/finish/check.ts` | `test/engine/pdf/factories.test.ts`: `every engine factory index.ts exports returns an engine wrapped in finished()`; `test/engine/pdf/finish.test.ts`: `the check refuses` |
| A PDF names no browser, user, host or path of the machine that printed it. | `src/engine/pdf/finish/metadata.ts` | `test/engine/pdf/finished-print.test.ts`: `the engine's PDFs name no user, host or path of the machine that printed them` |
| An error holds no value of the request: no data, text, named value, column or data set name and no value of a design, only a path into the request. The operator's setting `render.namesInProblems` adds names, and a request that names a report on the server gets the names in its description ([problems](reference/problems.md#names-in-problems)). | `src/engine/errors.ts` | `test/engine/error-privacy.test.ts`: `the error holds no value of the request`; `test/engine/values/check.test.ts`: `no message holds a value, and a name only with namesInProblems` |

## The server

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| Without sign-in, the server listens only on loopback unless the operator sets `server.allowUnauthenticated` ([running without sign-in](reference/rest-api.md#running-without-sign-in)). | `src/server/open.ts` | `test/server/server.test.ts`: `refuses an address beyond loopback without sign-in` |
| At `browser.sandbox` `setuid`, a server without sign-in that other machines can reach does not start unless the operator sets `server.allowUnauthenticatedSetuid`. | `src/server/sandbox.ts` | `test/server/sandbox.test.ts`: `an open server at setuid does not start` |
| With sign-in, every route with a scope needs a token that has it ([routes](reference/rest-api.md#routes)), and the log names a token only by its name. | `src/server/auth/sign-in.ts` | `test/server/auth.test.ts`: `answers 401 without a token`, `answers 403 to a token without the scope`, `answers an expired token as it answers an unknown one` (these three over MCP too), `need a token with the scope render`, `names the token of each request by its name`; over MCP with an issuer, `test/server/auth/resource.test.ts`: `points a caller without a token at the metadata`, `refuses on the MCP endpoint a token of another audience` |
| The configuration holds a static token only as its SHA-256 hash: `pagestone token new` writes the hash, and an entry with a field for the token itself is refused. | `src/engine/auth/tokens.ts`, `src/cli/token.ts` | `test/engine/auth/tokens.test.ts`: `a new token is 32 random bytes in base64url, and its hash is SHA-256`, `refuses every other entry that is not as described`; `test/cli/token.test.ts`: `prints the token and the entry with its hash` |
| An OpenID Connect issuer is reached only over `https`, or plain `http` to loopback with `auth.allowInsecureIssuers`. | `src/server/auth/discovery.ts` | `test/server/auth/oidc.test.ts`: `refuses an issuer on plain http without auth.allowInsecureIssuers` |
| Every route except the health probes refuses a foreign `Host` and any `Origin`, before sign-in and before the body is read. The check stands before all routes; the tests try it on some of them. | `src/server/guard.ts`, `src/mcp/http.ts` | `test/server/guard.test.ts`: `a foreign Host is refused on every route`, `an Origin is refused`; `test/server/mcp.test.ts`: `refuses a foreign Host and any Origin`; `test/server/auth.test.ts`: `a server with tokens checks the Origin before the sign-in` |
| With sign-in, a job belongs to the token that created it; another token gets 404. A job and its PDF are gone after `jobs.ttlMs`. | `src/server/jobs/store.ts`, `src/server/jobs/jobs.ts` | `test/server/auth.test.ts`: `belong to the token that created them: another token gets 404 for each`; `test/server/jobs.test.ts`: `a job past its time to live answers 404 and its PDF is gone` |
| Nobody uploads a report until the operator gives them the right, and an update gives nobody a new one. | `src/engine/auth/scopes.ts`, `src/server/reports/routes.ts` | `test/server/reports/uploads.test.ts`; `test/server/reports/mcp.test.ts`: `without uploads, the tools and their descriptions are those of every server` |
| Another person's private report answers as a name nobody has, on REST, over MCP and in a render. Who manages reports learns only its name, its owner and whether it prints ([who may do what](concepts/uploaded-reports.md#who-may-do-what)). | `src/server/reports/access.ts` | `test/server/reports/access.test.ts`; `test/server/reports/mcp.test.ts`: `a private report answers every tool like a name nobody has` |
| A render that `/v1/render` answers leaves neither its request, a design sent with it included, nor its PDF in the server's temporary folder, home folder or `jobs.dir`. | `src/server/render.ts`, `src/engine/pdf/chromium/pdf-stream.ts` | `test/server/nothing-kept.test.ts`: `a render answered at once leaves neither its request nor its PDF on the disk` |
| On Linux and macOS, the PDFs of jobs are readable by the server's user only. | `src/server/jobs/store.ts` | `test/server/jobs-store.test.ts`: `the PDFs are readable by the server's user only` |
| Parallel renders, the wait list, the request bodies read at once and each caller's jobs are bounded; past a bound the answer is 429 at once. | `src/server/slots.ts`, `src/server/reading.ts`, `src/server/jobs/admission.ts` | `test/server/concurrency.test.ts`: `past limits.concurrency.waitList gets 429 at once`, `the render routes read as many bodies at once as the server renders and lets wait`; `test/server/jobs-limits.test.ts`; `test/server/mcp-limits.test.ts` |
| The log holds no path, query, header value or body of a request. At `log.level` `debug`, though, the message of an unexpected error may quote one. [What is never logged](reference/operations.md#privacy) names every exception, such as the caller's address. | `src/server/log.ts`, `src/server/requests.ts` | `test/server/request-log.test.ts`: `nothing a caller sent reaches the log`, `writes an error line with its kind` |
| The examples of the start page exist only without sign-in, print only the data that comes with Pagestone, in the operator's look, and a failed print is not repeated within a minute. A browser that says another site sent it, or that it fetches ahead, is refused; browsers say so only over `https` and to loopback ([their limits](reference/mcp.md#examples-on-the-start-page)). | `src/server/examples.ts` | `test/server/examples.test.ts`: `an example is printed once, also for callers that ask at the same time`, `a failed example answers for a minute, then prints again`, `a page of another site gets nothing and starts no render`, `with sign-in` |
| The docs the server serves load nothing from another host. | `src/server/docs.ts` | `test/server/docs.test.ts`: `answers a page with a policy of the server's own origin and the page's inline script` |
| Webhooks are off by default. On, they go only to `https`, to port 443 unless the host is in `webhooks.allowedHosts`, and never reach loopback, private, link-local or metadata addresses, checked again on the connected socket. Two cases are in [what it does not promise](#what-it-does-not-promise). | `src/server/webhooks/target.ts`, `src/server/webhooks/address.ts` | `test/server/webhooks-server.test.ts`: `without webhooks, a job that names one gets 422`, `refuses a webhook address it never sends to, before the job is created`, `with a list of hosts, only those hosts, on any port`; `test/server/webhook-send.test.ts`: `the socket's address is checked once more after it connects` |
| A server without sign-in beyond loopback, with webhooks on, starts only with `webhooks.allowedHosts`. | `src/server/webhooks/start.ts` | `test/server/webhooks-server.test.ts`: `without sign-in beyond loopback, webhooks to any host do not start the server` |
| Every webhook message is signed; with webhooks on and no usable key, the server does not start. | `src/server/webhooks/send.ts`, `src/server/webhooks/keys.ts` | `test/server/webhooks.test.ts`: `delivers one signed message a receiver verifies with the public key and the endpoint ID` |

## Offline

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| No telemetry, update check or error reporting. A default render makes no connection ([network requests](network-requests.md)). The tests watch renders and the browser; no test watches the server between renders. | the absence of such code; `src/engine/pdf/chromium/launch.ts` for Chromium | `test/engine/offline.test.ts`: `every block type and each template's example render without a connection from the main thread`; `test/engine/pdf/background-services.test.ts`: `Chromium contacts nobody while it starts, prints and idles`; the image's check without a network in `.github/workflows/image-check.yml` |
| The print browser is downloaded only with consent: a yes in a terminal, `browser.autoInstall` or `pagestone install-browser`, never during a request ([decision 0007](decisions/0007-browser-consent.md)). | `src/cli/browser.ts`, `src/server/browser.ts`, `src/engine/pdf/chromium/install.ts` | `test/cli/ensure-browser.test.ts`: `without a terminal or the setting it downloads nothing`; `test/server/browser.test.ts`: `without browser.autoInstall, a missing browser stops the server with the ways to install it` |

## The container image

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| The image runs as its own user, not as root. | `docker/Dockerfile` | `test/repository/container.test.ts`: `the image runs as its own user, not as root` |
| The image allows no start without sign-in by itself; the Compose file allows it and publishes the port on the host's loopback only. | `docker/Dockerfile`, `docker/compose.yaml` | `test/repository/container.test.ts`: `the image runs the server under tini, healthy by /readyz, and allows no unauthenticated start itself`, `the Compose file publishes the server without sign-in on the host's loopback only` |
| The only `setuid` file is Chromium's sandbox helper of the same build. | `docker/Dockerfile` | `test/repository/container.test.ts`: `the image brings the setuid helper of the same build` |
| The Compose file runs it with a read-only root, no capabilities, `no-new-privileges`, the seccomp profile and limits on memory and processes. | `docker/compose.yaml`, `docker/seccomp.json` | `test/repository/container.test.ts`: `the Compose file runs the image hardened, with the seccomp profile` |

## Build and release

| Promise | Enforced in | Proved by |
| --- | --- | --- |
| Every action the workflows use is pinned by its commit, not by a tag that can move. | `.github/workflows/`, `.github/actions/scan-image/action.yml` | `test/repository/supply-chain.test.ts`: `every action a workflow or an action uses is pinned by its commit` |
| The npm package is published with provenance through trusted publishing; the workflow uses no npm token. | `.github/workflows/release.yml` | `test/repository/supply-chain.test.ts`: `the npm package is published with provenance through trusted publishing` |
| Each pushed image carries a provenance and an SBOM attestation, and its digest is signed with cosign, without a key ([published images](getting-started/container.md#published-images)). | `.github/workflows/image-publish.yml` | `test/repository/supply-chain.test.ts`: `the image is pushed with a provenance and an SBOM attestation` |
| Every image is scanned for known vulnerabilities when it is built, after it is pushed and every week. A critical or high one with a fix stops a release's image before its push. After a push, and in the weekly rebuild, it fails the run once the image is out, and calls for a patch release. | `.github/actions/scan-image/action.yml`, `.github/workflows/image-check.yml` | `test/repository/supply-chain.test.ts`: `a fixable critical or high finding fails a scan unless its caller says otherwise`, `every image is scanned, and a release's image is checked with a blocking scan before its push` |

## Settings that loosen it

Each of these is off or at its strict value by default. An operator sets one on purpose, and the
page that owns it says what it opens. The [Compose file](getting-started/container.md#the-server-in-the-image)
sets two of them: `server.allowUnauthenticated`, and `server.allowedHosts` to the name `pagestone`.
On a [host without user namespaces](getting-started/host.md#a-host-without-user-namespaces), a second
file laid over it asks for sign-in again, but sets `browser.sandbox` to `setuid` and lowers the
container's hardening.

| Setting | What it loosens |
| --- | --- |
| `server.allowUnauthenticated` | A server without sign-in may listen beyond loopback ([running without sign-in](reference/rest-api.md#running-without-sign-in)). |
| `browser.sandbox` `setuid` | Chromium may print with its `setuid` helper and without the system call filter ([the sandbox level](concepts/printing.md#the-sandbox-level)). |
| `server.allowUnauthenticatedSetuid` | Such a server may also be reached by other machines without sign-in. |
| `server.allowedHosts`, `server.publicUrl` | The [Host check](reference/rest-api.md#host-and-origin) takes their hosts beside loopback. [Behind a proxy](reference/rest-api.md#where-it-listens), set `server.publicUrl`. |
| `templates.dir` | The server renders the operator's own templates, which are trusted code ([your own templates](concepts/templates.md#your-own-templates)). |
| `auth.allowInsecureIssuers` | An OpenID Connect issuer may use plain `http` on loopback, for tests ([tokens](reference/tokens.md)). |
| `webhooks.enabled` | Callers may have the server send signed messages to public `https` hosts ([webhooks](reference/webhooks.md)). |
| `render.namesInProblems` | Problems may name the columns, the data sets and the named values of a request ([problems](reference/problems.md)). |
| `browser.autoInstall` | The print browser may be downloaded without a yes in a terminal ([the print browser](reference/cli.md#the-print-browser)). |

One setting is on by default: `log.address` writes each caller's address into the server's log,
behind a proxy the proxy's. `off` leaves it out ([the log's settings](reference/operations.md#settings)).

## What it does not promise

- **Without sign-in, a job's id is its only secret**, and one caller can use up the limits of all
  ([running without sign-in](reference/rest-api.md#running-without-sign-in)).
- **A linked PDF of an MCP call** opens for whoever has its link, for its hour
  ([the PDF](reference/mcp.md#the-pdf)).
- **A template in `templates.dir` is the operator's code.** Its worker bounds time, memory and
  output, but does not defend against the template's author.
- **A template is open to every caller.** Whoever may render may use each one, and whoever may list them reads
  its name and description ([the list](reference/templates.md#the-list)). Who names a
  [broken one](reference/templates.md#a-broken-template) reads what is wrong in its files.
- **A name nobody else can take** tells that someone has a private report or one in the trash under it
  ([names](concepts/uploaded-reports.md#names)).
- **A static token is one person to the server.** Whoever has it sees the private
  [uploaded reports](concepts/uploaded-reports.md#private-and-shared) of its owner.
- **A report in `reports.dir` is open to every caller.** Whoever may render sees it in the list and may
  print it ([the list](concepts/reports.md#the-list)). Who names a [broken one](concepts/reports.md#a-broken-report)
  reads what is wrong in its file.
- **A webhook's public address can still lead inward.** From a container, the host's own public
  address is public. On an IPv6 network whose DNS64 uses a prefix of its own, or on a host with an
  ISATAP tunnel, a name can carry a private IPv4 address in an address that looks public.
  `webhooks.allowedHosts` closes both ([what a webhook may reach](reference/webhooks.md#what-a-webhook-may-reach)).
- **The hardening of the container** comes from the Compose file or the same flags on `docker run`,
  not from the image alone ([what the Compose file sets](getting-started/container.md#what-the-compose-file-sets)).
