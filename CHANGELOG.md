# Changelog

All notable changes to Pagestone are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Pagestone follows
[Semantic Versioning](https://semver.org/) as [Versioning](docs/versioning.md) describes.

## [Unreleased]

### Added

- The warning `text-content-dropped`: a text block that lost something to sanitising prints with
  it, such as a link to an `http` address, an image or a `style` attribute. It counts each kind
  and names nothing of the text. Before, a link's address or an image went without a word. A
  render that fails on warnings fails on it too
  ([#561](https://github.com/eizedev/pagestone/issues/561)).
- Pagestone reports which layers of its sandbox Chromium runs with: on Linux, user namespaces or
  the `setuid` helper, each with or without the seccomp-bpf filter of system calls, also on a
  kernel without user namespaces. So a host whose kernel has no seccomp-bpf no longer loses the
  filter without a word.
  `install-browser --check` shows the layers on a line of its own, and the server's `ready` line
  names them as `sandbox`, such as `namespaces+seccomp`.
- The setting `browser.sandbox` (`PAGESTONE_BROWSER_SANDBOX`) says which layers the print browser
  needs before Pagestone prints ([decision 0008](docs/decisions/0008-sandbox-levels.md)). `full`,
  the default, refuses a browser read to lack user namespaces or the seccomp-bpf filter, which
  includes every browser read to run with the `setuid` helper, with the code `browser-sandbox` and a
  message that names the setting. `setuid` prints with Chromium's `setuid`
  helper and without the filter, on a host whose kernel offers neither, such as Linux 4.4 on some
  NAS appliances; the server then warns (`sandbox_reduced`), and `render` and `mcp` write a
  `Warning:` line. At `full`, layers that cannot be read warn too (`sandbox_unknown`). The
  `started` line, `install-browser --check` and `--version` show the level, and `install-browser
  --check` reads the settings, also with `--config`. A server at `setuid` without sign-in that
  other machines may reach, beyond loopback or through a `server.publicUrl` or
  `server.allowedHosts` beyond it, does not start, unless `server.allowUnauthenticatedSetuid`
  allows it. It then repeats that in its log every hour (`open_setuid`). On loopback it warns that
  a proxy on its machine is not detected (`setuid_without_sign_in`). The container image brings the
  helper, checked against a pinned SHA-256 and root-owned with mode 4755. It is the image's only
  file with a `setuid` or `setgid` bit, no file has a file capability, and
  `docker/compose.setuid.yaml` runs it on such a host. The helper's failures in a container (under `no-new-privileges`, without `SYS_ADMIN` or
  `SYS_CHROOT`) now give the code `browser-sandbox` rather than `browser-launch`, and the server's `error` line
  links the code's entry as `docs`. The command line's `mcp` now takes `limits.browserStartMs` too
  ([#503](https://github.com/eizedev/pagestone/issues/503), [#521](https://github.com/eizedev/pagestone/pull/521)).
- The print browser of an npm install downloads only with consent
  ([decision 0007](docs/decisions/0007-browser-consent.md)). When the build a version needs is
  missing, also after an update, `render` asks in a terminal, naming the size and the download
  host, and on yes installs it and goes on. The setting `browser.autoInstall`
  (`PAGESTONE_BROWSER_AUTO_INSTALL`, or `--auto-install` for one command) installs it without
  asking: the command line at its first render, the server at its start, before it reports ready.
  Without either, nothing downloads: a render fails with the new code `browser-missing`, which
  tells a missing build from an outdated one and lists the ways to install it. `browser-launch` now means
  an installed browser that did not start. Pagestone keeps its browsers in a folder of its own
  and removes the builds there that no installed version uses; a browser in Playwright's shared
  folder is not used any more. `install-browser --check` shows the build, the folder and the
  state, and `pagestone --version` the build and whether it is installed
  ([#498](https://github.com/eizedev/pagestone/pull/498)).
- When the print browser does not start on Linux for a missing system library, the message of
  `browser-launch` names the library, and its link goes to the list of packages the browser needs on
  Debian and Ubuntu, on the command line page
  ([#522](https://github.com/eizedev/pagestone/pull/522)).
- The limits of each data set, of all data sets of a request, of each text block, of each diagram
  and of each chart are settings: `limits.data.*`, `limits.text.*`, `limits.diagram.*` and
  `limits.chart.*`. Each has its default, its environment variable and a measured ceiling, such as
  `limits.chart.series` (`PAGESTONE_LIMITS_CHART_SERIES`), 24 by default and up to 1,000. The pages
  of data, text, diagrams and charts say what raising each costs in memory and time, as the
  capacity measurement found it. The problems page and `pagestone explain` name, for each error at
  one of these limits, the setting to raise
  ([#237](https://github.com/eizedev/pagestone/issues/237)).
- The command line holds `--data` files to `limits.data.bytes` and `limits.data.totalBytes`, and
  the hint of `file-too-large` names the setting of the limit that was met
  ([#237](https://github.com/eizedev/pagestone/issues/237)).
- The schemas state the ceilings where they state these limits, such as the source of a text block
  and the series of a chart. So a caller who checks a request with the published schema no longer
  meets the defaults there: the renderer checks the setting
  ([#237](https://github.com/eizedev/pagestone/issues/237)).
- Code that calls `renderPdf` passes these limits as `dataLimits`, `requestDataLimits`,
  `textLimits`, `diagramLimits` and `chartLimits`. A wrong limit given in code fails with an error
  that names the option and the limit, such as `dataLimits.rows must be a whole number of at least
  1`; `readDataSets` and `renderChart` word theirs the same way. The message of
  `report-too-large` names the full key of the budget setting, such as
  `limits.budget.printedCells`
  ([#237](https://github.com/eizedev/pagestone/issues/237)).
- The branding and the operator's locale defaults are settings, in the configuration file as in
  the variables: `branding.*`, such as `branding.name`, and `locale.tag`, `locale.language`,
  `locale.numbers`, `locale.dates` and `locale.timeZone`. Each branding setting keeps its
  variable, such as `PAGESTONE_BRANDING_NAME`; the locale's are new, such as
  `PAGESTONE_LOCALE_TAG`. A wrong value is a `settings-invalid` problem that names the variable or
  the file's key, before the server starts and before the command line renders. `branding-invalid`
  remains for a logo file that cannot be used, which `validate` now reads too. A variable under
  `PAGESTONE_BRANDING_` that names no setting is a problem. In the file, `null` switches off what
  `none` does in a variable. The locale applies to every render on the command line, the REST
  server and the MCP server, after the request's own; code that calls `renderPdf` passes it as
  `locale`
  ([#237](https://github.com/eizedev/pagestone/issues/237)).
- The operator's own templates are a setting. `templates.dir` (`PAGESTONE_TEMPLATES_DIR`) names a
  folder, and each folder in it is one template. A request picks it by the folder's name, beside
  the built-in ones, on the command line, the REST server and MCP. A template is a `template.json` with its
  version, fields and entry, and its Liquid and CSS files. The folder is read once, within limits,
  before the server starts and when a command reads its settings, and each template renders once
  as a trial. A folder or a template that
  cannot be used, or one with a built-in template's name, is a `settings-invalid` problem that
  names the template and the file. A trial that fails on a field the template uses without having
  it, such as an optional `title` printed without `{% if %}`, names the field. The server's
  `started` line names the operator's templates as
  `templates`. Code that calls `renderPdf` or `checkRender` passes the templates as `catalogue`,
  and `readTemplateFolder` reads such a folder. The limits of a template's worker stay fixed
  ([#237](https://github.com/eizedev/pagestone/issues/237),
  [#539](https://github.com/eizedev/pagestone/issues/539),
  [#540](https://github.com/eizedev/pagestone/pull/540)).
- A relative path in the configuration file counts from the file's folder, so the same file works
  whatever folder the server or the command starts in. In a variable it counts from the working
  folder. This holds for every setting that names a file or a folder: `jobs.dir`,
  `templates.dir`, `webhooks.keyFiles`, `branding.logo` and `branding.icon`
  ([#538](https://github.com/eizedev/pagestone/issues/538),
  [#540](https://github.com/eizedev/pagestone/pull/540)).
- Every limit and the time of a job have a ceiling, measured in a container of 2 CPUs and 2 GiB.
  A value above its ceiling stops the server from starting and the command line from rendering.
  The problem names the setting, the ceiling and why it is there, for example 2,400 for
  `limits.budget.pages`. The configuration page shows each ceiling with its reason, and
  says how to ask for a higher one ([#237](https://github.com/eizedev/pagestone/issues/237)).
- `limits.block.imageBytes` can be raised to 23 MiB and `limits.block.svgBytes` to 8 MiB, their
  measured ceilings. A picture over 16 MiB also needs a larger `limits.budget.totalImageBytes`, and
  a drawing over 4 MiB a larger `limits.budget.totalSvgBytes`
  ([#502](https://github.com/eizedev/pagestone/issues/502)).
- A server without sign-in that listens beyond loopback writes a `no_sign_in` line at `warn` at
  every start. The `started` line names how callers sign in as `auth`: `none`, `tokens`, `oidc` or
  `tokens+oidc`. The REST API page has a section on running without sign-in: what it opens, and
  what sign-in changes, route by route.
- The operator's setting `render.namesInProblems` is off by default. With it on, a problem names
  the columns and the data set it is about at the end of its message, such as
  `Column "Umsatz", data set "sales".` Names only, never a value of the data. The names then also reach every
  answer, a job's status and the command line's standard error, but not the server's own log
  lines
  ([#474](https://github.com/eizedev/pagestone/issues/474)).
- Line and bar charts take a title per axis, `valueAxis.title` and `categoryAxis.title`, such as
  Downtime (min): the title names what an axis counts and its unit. The value axis's title stands
  level above it, the category axis's centred below its labels
  ([#291](https://github.com/eizedev/pagestone/issues/291)).
- `valueAxis.min` and `valueAxis.max` set where the value axis of a line or bar chart starts and
  ends. A value beyond them extends the axis. Bars and areas keep 0 on their axis, so a `min` above
  0 or a `max` below 0 fails with `chart-value`
  ([#290](https://github.com/eizedev/pagestone/issues/290)).
- Mermaid diagrams take the request's design: the page, node, text and line colours, the body font
  and its size. A design token a diagram cannot use, such as a colour with alpha, now fails a
  report with a diagram, with the new code `diagram-design`. With the default design, diagrams
  look as before ([#364](https://github.com/eizedev/pagestone/issues/364)).
- The design token `color.chart.negative` for the values of a heatmap below 0, orange in the
  default design ([#294](https://github.com/eizedev/pagestone/issues/294)).
- Warnings: a render that prints, but looks poor or differs from the request, says so beside the
  PDF. Each warning has a `code`, a `message`, a `path` into the request, a `hint` and a `docs`
  link. The first codes are `chart-data-empty`, `chart-labels-ambiguous`, `chart-labels-skipped`,
  `gauge-above-max`, `gauge-below-min`, `pie-all-zero`, `pie-many-slices`, `pie-percent-sum` and
  `pie-slice-unlabelled`. Each hint says in one sentence what the author can do. The command line
  writes them to standard error, `/v1/render` names them in the headers `Report-Warnings` and
  `Report-Warnings-Count`, `/v1/validate`, a job's status and its webhook list them in `warnings`,
  and the log line names their codes. The operator's `render.failOn` (`PAGESTONE_RENDER_FAIL_ON`)
  set to `warning` makes such a render fail with `render-warnings`; a request's `failOn` and
  `--fail-on` may only make it stricter ([#330](https://github.com/eizedev/pagestone/issues/330)).
- The warning `text-glyph-missing`: a report prints characters that no bundled font has, such as
  Chinese ones. It says how many, never which, and its hint says that a font of the machine may
  still print them ([#298](https://github.com/eizedev/pagestone/issues/298)).
- The warning `text-too-small`: a design sets `font.size.small` or `font.size.chart` below 7 pt,
  so its smallest text is hard to read on paper. It sits at the token
  ([#435](https://github.com/eizedev/pagestone/issues/435)).
- The MCP tools put a report's warnings first in their text, one line each with code, place and
  hint, and `structuredContent.warnings` holds the same list. Their descriptions ask the model to
  tell the user. `validate_report` checks data and blocks as `/v1/validate` does, so it returns
  warnings too ([#383](https://github.com/eizedev/pagestone/issues/383)).
- `pagestone explain <code>` prints a code's entry of the problems page: its level, the exit code
  and the HTTP status it leads to, what happened, what to do, an example where one helps and the
  docs link. `--json` writes it as one object, with `exit` and `status`. A name that is no code fails
  with `code-unknown` and names the nearest codes
  ([#384](https://github.com/eizedev/pagestone/issues/384),
  [#549](https://github.com/eizedev/pagestone/issues/549)).
- The [problems](https://pagestone.dev/reference/problems/) page lists every code of an error or
  a warning with its level, what happened and what to do, and every problem links its code's
  entry in `docs`. The pages on data, diagrams, templates, locale, blocks and webhooks link it
  instead of listing the codes again ([#330](https://github.com/eizedev/pagestone/issues/330),
  [#392](https://github.com/eizedev/pagestone/issues/392)). Each entry's link leads to the section
  about its cause, such as a limit ([#417](https://github.com/eizedev/pagestone/issues/417)).
- A `job-timeout` problem names its `step`, the step that ran out of time, in the REST answer, a
  failed job's status, `pagestone render --json` and the MCP tools. A failed request's and a failed
  job's log line add the problem's `step` and its `path`, with each name the caller chose as `*`
  ([#344](https://github.com/eizedev/pagestone/issues/344)).
- The MCP server for AI clients, with the tools `validate_report`, `render_report` and
  `get_schema`, and over HTTP `start_job`, `get_job` and `cancel_job`. `pagestone mcp --output
  <folder>` serves them over stdio and writes each PDF into the folder. The REST server serves
  them at `POST /mcp` (Streamable HTTP, without sessions) with its sign-in, limits, wait list and
  jobs, and checks `Host` and `Origin` as every route does. A cancelled call stops its render. A
  failed request is a tool result with the problem REST would answer with; a full wait list has
  `retryAfterSeconds`. Over HTTP a `render_report` keeps its PDF for an hour as a linked PDF of
  its caller, counted against `jobs.maxLinkedPerOwner` from its start, and its result names the
  job. A PDF is linked as a `resource_link`, over HTTP at `/v1/downloads/<key>` with a key valid
  for an hour. The request log names the `tool`. With issuers,
  `/.well-known/oauth-protected-resource/mcp` publishes the endpoint as an OAuth protected
  resource (RFC 9728). `server.publicUrl` also names the address in these links and the sign-in
  resource, and `/` shows a start page that `server.startPage` turns off. An issuer's `audience` may be a list, and
  is optional with `server.publicUrl`. The [MCP tools](https://pagestone.dev/reference/mcp/) page
  describes them ([#40](https://github.com/eizedev/pagestone/issues/40)).
- A pie block's `share` prints each slice's share of the whole below its value, such as 20.0%
  ([#292](https://github.com/eizedev/pagestone/issues/292)).
- Webhooks: a job created with a `Webhook-Url` header gets one signed `POST` there when it
  succeeds or fails, in the shape of Standard Webhooks, signed with Ed25519 (`v2a`). A receiver
  verifies it with the public keys at `GET /v1/webhook-keys` and the job's `webhook.endpointId`,
  using the official libraries for JavaScript, Python, Go or C#. Up to 5 attempts in about
  15 minutes; the job's status shows the delivery. A webhook reaches public addresses only and
  follows no redirect. Webhooks are off by default: `webhooks.enabled`, `webhooks.keyFiles` and
  `webhooks.allowedHosts` set them up, and `server.publicUrl` gives the status address in the
  message. A server without sign-in that listens beyond loopback does not start with webhooks on
  and `webhooks.allowedHosts` empty, since anyone who reaches it could then have it send signed
  requests to any public address. At most 2 of their DNS lookups run at once, so slow resolvers
  hold at most 2 of the threads the server's file access shares. The [webhooks](https://pagestone.dev/reference/webhooks/) page
  describes them ([#36](https://github.com/eizedev/pagestone/issues/36),
  [#348](https://github.com/eizedev/pagestone/issues/348)).
- Sign-in with OpenID Connect access tokens, such as Authentik's: `auth.issuers` lists up to 10
  issuers, each with its audience and a mapping from the values of one claim, such as `groups`,
  to scopes. The server reads each issuer's keys once it listens and every hour. It checks the
  signature, algorithm, issuer, audience and times of every token. An access token's jobs belong
  to its issuer and subject. A token of an issuer whose keys are not read yet gets 503
  `sign-in-unavailable` with `Retry-After`. Without static tokens, `/readyz` answers ready once
  one issuer's keys are read; `issuersNotLoaded` counts the others. The log names an access token's `issuer` and
  `subject`, and writes `issuer_loaded` and `issuer_unavailable` lines.
  `auth.allowInsecureIssuers` allows a test issuer on plain `http` to loopback
  ([#35](https://github.com/eizedev/pagestone/issues/35)).
- The setting `limits.browserStartMs` limits how long the browser may take to start and pass its
  check, 30 seconds by default. A start that takes longer fails with `browser-launch`, and a later render
  starts a fresh browser ([#305](https://github.com/eizedev/pagestone/issues/305)).
- The server's `started` log line names the versions of ECharts and Mermaid, in the fields
  `echarts` and `mermaid`. The package carries their builds in `dist/vendor/`, now each with a
  `package.json` that names its version and licence, so Grype and the container image's SBOM find
  them ([#297](https://github.com/eizedev/pagestone/issues/297)).
- `pagestone validate` and `POST /v1/validate` read the data sets and render the blocks as a
  render does, charts included, without printing. A column the data set does not have, a CSV value
  column without `types` or a data set without content now fails validation, as it fails a render.
  `validate` takes `--data` and `--root` as `render` does, and `/v1/validate` reads inline content
  and multipart parts. `/v1/validate` takes its turn and keeps to the time limit as a render does,
  and may answer 429 `server-busy`. Diagrams, which it does not draw or measure, and the template's own run
  are left to the render ([#289](https://github.com/eizedev/pagestone/issues/289)).
- Sign-in with static API tokens: once the configuration file sets `auth.tokens`, every route of
  the REST server but `/healthz`, `/readyz`, `/v1/openapi.json` and `/v1/schemas/` needs a token
  with its scope, sent as `Authorization: Bearer`. The one scope so far, `render`, allows
  `/v1/render`, `/v1/validate` and the jobs; a job belongs to the token that created it. A
  missing, unknown or expired token gets 401 `sign-in-required`, a token without the scope 403
  `insufficient-scope`, a token in the address 400. With tokens, the server may listen beyond
  loopback. The log line of a request names its token's name in `token`, and an expired entry is a
  `token_expired` line at the start. `pagestone token new` makes a token and prints its entry. The
  [tokens](https://pagestone.dev/reference/tokens/) page describes them
  ([#34](https://github.com/eizedev/pagestone/issues/34)).
- The REST API: `POST /v1/render` answers with the PDF and `POST /v1/validate` checks a request,
  each taking JSON, or multipart with data sets as parts. `GET /v1/openapi.json` serves the
  OpenAPI document under the operator's name, and `/healthz` and `/readyz` say whether the server
  lives and takes renders. The command `pagestone-server` starts it. The [REST API](https://pagestone.dev/reference/rest-api/) describes it
  ([#31](https://github.com/eizedev/pagestone/issues/31)).
- `/readyz` answers 503 while the server shuts down
  ([#31](https://github.com/eizedev/pagestone/issues/31)).
- Errors of the REST API are RFC 9457 Problem Details with the command line's codes and a status
  that says whose problem it is ([#31](https://github.com/eizedev/pagestone/issues/31)).
- The REST server runs as many renders at once as fit in its container's memory limit, no more
  than its CPUs, or as many as the new setting `limits.concurrency.slots` says. Its start line
  names the number and where it came from. Callers take turns in the wait list. Waiting for a turn
  counts against `limits.jobTimeoutMs`; a `job-timeout` while waiting names the step `queue`. A
  request past `limits.concurrency.waitList` or its caller's share,
  `limits.concurrency.waitPerCaller`, or one that could not finish in time, gets 429
  `server-busy` at once, with `Retry-After` from the last renders' times. A render's answer has a
  `hint` to send it to `/v1/jobs`. The OpenAPI document declares `Retry-After` on every 429, and
  on the 503 `sign-in-unavailable`, as whole seconds. The
  [operations page](https://pagestone.dev/reference/operations/#capacity) has the measurement
  behind the defaults ([#31](https://github.com/eizedev/pagestone/issues/31),
  [#33](https://github.com/eizedev/pagestone/issues/33),
  [#277](https://github.com/eizedev/pagestone/issues/277),
  [#313](https://github.com/eizedev/pagestone/issues/313)).
- The settings `server.port`, `server.host` and `server.allowUnauthenticated` set where the
  server listens. It refuses an address beyond loopback without sign-in, unless the
  operator allows it. The command line checks them too, so a `PAGESTONE_SERVER_` variable that
  names no setting stops it as well ([#31](https://github.com/eizedev/pagestone/issues/31)).
- Every route but `/healthz` and `/readyz` checks `Host` and `Origin` before the sign-in and the
  body. A `Host` that names neither a loopback name, the address the server listens on nor the
  host of `server.publicUrl`, and any `Origin`, get 403 (`host-refused`, `origin-refused`). So a
  web page in a browser on the same machine cannot make the server render, and a page whose name
  resolves to it cannot read its answers. The setting `server.allowedHosts` lists more names
  callers use, such as a Compose or Kubernetes service name; the Compose file names its service
  ([#326](https://github.com/eizedev/pagestone/issues/326)).
- Jobs for reports too slow for a waiting connection: `POST /v1/jobs` checks a request and answers
  202 at once, `GET /v1/jobs/{id}` gives its status, `GET /v1/jobs/{id}/result` its PDF, and
  `DELETE /v1/jobs/{id}` cancels or removes it. With sign-in, only the token that created a job
  sees it; without, its id is the secret. The
  new settings `jobs.timeoutMs`, `jobs.ttlMs`, `jobs.dir`, `jobs.maxQueued`,
  `jobs.maxStoredBytes` and `jobs.maxPerOwner` set its time, how long and where its PDF is kept,
  and how many jobs there may be; past a limit the answer is 429 `server-busy` with
  `Retry-After`, for `jobs.maxQueued` from the renders' times. A `job-timeout`
  of `/v1/render` points to the jobs. The log names a job by its `jobId` on the lines of its
  requests and writes a `job` line when it finishes. Library users can stop `renderPdf` with the
  new option `signal`. The [REST API](https://pagestone.dev/reference/rest-api/#jobs) describes
  them ([#32](https://github.com/eizedev/pagestone/issues/32)).
- The container image holds these docs, built from the same commit, and its server serves them
  under `/docs/` with the file names of the docs site. They need no sign-in, load nothing from
  another host, and stop once `branding.name` gives another name, since they name Pagestone throughout; the
  new setting `docs.serve` (`auto`, `on`, `off`) switches them on or off. Links still follow
  `docsUrl` alone ([#38](https://github.com/eizedev/pagestone/issues/38)).
- The docs for AI agents and search engines: `llms.txt` lists the pages, `llms-full.txt` holds
  them in one file, and each page has its Markdown beside it. Both the docs site and the server's
  copy under `/docs/` have them, and the server's start page names the address. The docs site also
  has a `robots.txt` that names its sitemap ([#363](https://github.com/eizedev/pagestone/issues/363)).
- The REST server serves its JSON Schemas: `GET /v1/schemas/` lists them and
  `GET /v1/schemas/<file>` answers each under the name the docs site publishes it, with its `$id`
  under the branding setting `schemaBaseUrl`. They need no sign-in, and a cache keeps them by their
  `ETag`. A test renders every block type and each template while every connection of the process
  throws, and CI prints each example in a container without a network
  ([#39](https://github.com/eizedev/pagestone/issues/39)).
- The REST server logs one line per event to standard error, in pivotkit's format. It writes a
  line when it starts, is ready and stops, one per request but the health probes, and why it
  does not start. Each answer carries the request's id as `X-Request-Id`, and each problem as
  `requestId`; a W3C `traceparent` gives the line's `traceId`. The new settings `log.level`,
  `log.format` and `log.address` (`PAGESTONE_LOG_` variables) set what it writes, and the
  container image writes JSON. A line never holds the path, the query, a header's value or the
  body of a request. [Operations and logs](https://pagestone.dev/reference/operations/)
  describes the lines ([#268](https://github.com/eizedev/pagestone/issues/268)).
- A [cover](https://pagestone.dev/reference/layout-blocks/#cover) can show a logo above its
  title: its own, in the new field `logo`, else the operator's, from the new
  [branding setting](https://pagestone.dev/reference/branding/) `logo`
  (`PAGESTONE_BRANDING_LOGO`), a PNG or JPEG file. The logo passes the checks of an image block
  and counts as one image of the print budget. It fits in the frame of the new design tokens
  `logo.width` and `logo.height`. Library users read the operator's file with the new export
  `readBrandingLogo`, or check bytes they read themselves with `brandingLogo`, against the image
  limits they pass, the ones their renders use
  ([#258](https://github.com/eizedev/pagestone/issues/258)), and give it to `renderPdf` as
  `logo`. A file that cannot be read throws the new `BrandingFileError`. The command line and the
  server read the file the same way and refuse the same files
  ([#266](https://github.com/eizedev/pagestone/issues/266)). The type `Branding` has the new field
  `logo`, and the new type `Picture` is a logo's or an image block's picture. A cover without
  either looks as before ([#140](https://github.com/eizedev/pagestone/issues/140)).
- The bytes of all SVG blocks of a report count against the new budget setting `totalSvgBytes`,
  4 MiB by default, each block before its check. The check runs in Node.js and its time grows with
  the bytes, so many drawings could hold up the server for seconds even within their drawing cost.
  A report with more SVG than that now fails with `report-too-large`
  ([#186](https://github.com/eizedev/pagestone/issues/186)).
- The operator's settings: the size of a request, the time of a render, the print budget and the
  limits of each block. They come from a JSON configuration file, named by `--config` or
  `PAGESTONE_CONFIG`, with its schema `config-1.json`, and from `PAGESTONE_LIMITS_` environment
  variables, which win over the file. `render` and `validate` read them; a wrong setting stops
  them with `settings-invalid` and every problem, with where it was set. The
  [configuration](https://pagestone.dev/reference/configuration/) lists every setting with its
  default and reason ([#30](https://github.com/eizedev/pagestone/issues/30)).
- The [container image](https://pagestone.dev/getting-started/container/), built from the
  repository with `docker/compose.yaml`. It holds Node.js 26 on Debian 13 slim, the package and
  Chrome Headless Shell. It runs as a user of its own, with a read-only root, no capabilities and a
  seccomp profile that lets Chromium's sandbox create namespaces. CI builds and checks it on amd64
  and arm64 ([#37](https://github.com/eizedev/pagestone/issues/37)). It runs the REST server,
  `pagestone-server`, on port 8080 of every address of the container, with a health check on
  `/readyz`; the command line runs in it with `--entrypoint pagestone`. Without sign-in, the server
  in the image starts only when `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` is `true`; the Compose
  file sets it and publishes the port on the host's loopback only
  ([#31](https://github.com/eizedev/pagestone/issues/31)).
  The Compose file keeps the PDFs of jobs and the requests that wait in the volume `jobs`, mounted
  as `jobs.dir` at the image's `/var/lib/pagestone/jobs`, rather than in the memory of `/tmp`
  ([#276](https://github.com/eizedev/pagestone/issues/276)).
  It mounts the folder of report files that `PAGESTONE_REPORTS` names, requests with their data,
  read-only as `/reports` ([#449](https://github.com/eizedev/pagestone/issues/449)).
  Docker starts the server again after it exits, such as when the browser does not start or the
  container runs out of memory, unless you stopped it (`restart: unless-stopped`,
  [#553](https://github.com/eizedev/pagestone/issues/553)).
- A page, [Pagestone in a chain](https://pagestone.dev/concepts/chain/). It follows a supplier's
  PDF through an AI client or an extraction tool to your own PDF, over MCP or REST. It has a diagram
  and a request that renders as written ([#481](https://github.com/eizedev/pagestone/issues/481)).
- A [quick start](https://pagestone.dev/getting-started/quick-start/) that prints a first PDF
  from the command line, the REST service and an MCP client, and a quick start in the README
  ([#448](https://github.com/eizedev/pagestone/issues/448)).
- An example manifest for [Kubernetes](https://pagestone.dev/getting-started/kubernetes/),
  `docker/kubernetes.example.yaml`, with a page that explains it. It runs the REST server under the
  restricted Pod Security Standard, with the image's seccomp profile and probes. `/tmp` and the
  jobs' folder are `emptyDir` volumes; a Service, an Ingress and NetworkPolicies complete it. No
  cluster has run it yet ([#402](https://github.com/eizedev/pagestone/issues/402)).
- Each release publishes the container image as `ghcr.io/eizedev/pagestone`, with provenance and
  SBOM attestations and a keyless cosign signature. The latest release is rebuilt every week when
  Debian has new packages for it: each rebuild is tagged `<version>-r<n>`, and `<major>.<minor>`
  and `latest` move to it; `<version>` stays the released image. `tini` is the image's first
  process, and CI scans every image for vulnerabilities. The published image is scanned again
  every week, also in a week without a rebuild
  ([#37](https://github.com/eizedev/pagestone/issues/37)).
- The values all charts of a report draw count against the new budget setting `chartValues`, 10,000
  by default, each chart's after its own limits and before ECharts draws it. Drawing a chart and
  checking its SVG take time that grows with its values: a render of one chart at its limit takes
  about 4 seconds on 1 CPU. A report whose charts draw more fails with `report-too-large` at the
  chart that went over ([#231](https://github.com/eizedev/pagestone/issues/231),
  [#299](https://github.com/eizedev/pagestone/issues/299)).
- A key figure with a target shows its state at the value. A triangle in `status.ok` or
  `status.bad` points the way of the deviation. A check or a cross after the deviation marks the
  target met or missed. The check and the cross are drawn in the text colour, so the state reads
  in black and white and without telling colours apart. The block has a thin border and no
  coloured edge. Its status line is `.ps-kpi-status`, with `.ps-kpi-arrow`, `.ps-kpi-deviation` and
  `.ps-kpi-target` for the target alone ([#96](https://github.com/eizedev/pagestone/issues/96),
  [#377](https://github.com/eizedev/pagestone/issues/377)).
- The [chart block](https://pagestone.dev/reference/blocks/#chart): a line, bar, pie, gauge or
  heatmap chart of columns of a named data set, one row per category, slice or cell. It is drawn
  with the request's design and stands in a section or a column. The print budget's new setting
  `charts` (20) limits the charts of a report. A chart error now carries the block's place as its
  `path` ([#155](https://github.com/eizedev/pagestone/issues/155)).
- A line chart's value axis spans its values, so values close together, such as availability
  between 99.7 and 100 %, show how they change; bars and a line with an area keep zero. The `sla`
  example shows availability per month as a line chart
  ([#152](https://github.com/eizedev/pagestone/issues/152)).
- The check of every finished PDF inflates its object and cross-reference streams within 32 MiB
  per stream and 64 MiB for all of them together, before it reads their objects. Each object of an
  object stream is read from its own part of the stream. All cross-reference streams together may
  declare as many entries as the object limit allows, and each must hold the entries it declares.
  A PDF over a limit, with such a stream in a filter other than `FlateDecode`, or with an object
  stream whose table does not match its content, fails the job with `pdf-unreadable`. Chromium writes
  no such streams
  ([#93](https://github.com/eizedev/pagestone/issues/93)).
- A browser that cannot set up its sandbox fails with the new error code `browser-sandbox` and links the
  [sandbox section](https://pagestone.dev/concepts/printing/#the-sandbox). That section now names
  what a Linux host must allow: a kernel with user namespaces, a container seccomp profile that
  lets the browser create them, and AppArmor on Ubuntu. Before, it failed with `browser-launch` and a hint
  to install the browser, which does not help there. A script that matched `browser-launch` for this case
  matches `browser-sandbox` now ([#110](https://github.com/eizedev/pagestone/issues/110)).
- The [diagram block](https://pagestone.dev/reference/blocks/#diagram): a report places a Mermaid
  diagram from its source, in a section or in a column. Pagestone draws each diagram before the
  blocks render, within the time limit of the render, whose `job-timeout` error then names the
  step `diagrams`. A report draws at most 20 diagrams, counted before the first is drawn. Code
  that calls `renderPdf` passes what draws them in its new option `mermaid`, such as the Chromium
  engine; a report with a diagram fails without it
  ([#155](https://github.com/eizedev/pagestone/issues/155)).
- The bytes of all SVG blocks and of the SVG drawn for every diagram count against the new budget
  setting `totalSvgBytes`, 4 MiB by default, each before its check. The check runs in Node.js and
  its time grows with the bytes, so many drawings could hold up the server for seconds even within
  their drawing cost. A report with more SVG than that now fails with `report-too-large` at the
  block that went over ([#186](https://github.com/eizedev/pagestone/issues/186),
  [#207](https://github.com/eizedev/pagestone/issues/207)).
- The [templates reference](https://pagestone.dev/reference/templates/) shows the printed pages
  of each template's example, the reference images the tests compare every print with
  ([#189](https://github.com/eizedev/pagestone/issues/189)).
- [Templates](https://pagestone.dev/reference/templates/) `report-landscape`, `sla`, `invoice` and
  `documentation` beside `report`, each with an example request in the `examples` folder. Every
  page names the report's title at the top and its number of all pages at the foot, as `3 / 12`;
  a cover and the first page have no header. On the landscape pages of `report-landscape`, a pivot
  prints up to 18 columns of values instead of 12, unless the operator set the limit. The invoice
  is a designed PDF, not an e-invoice. The Liquid filter `css_escape` writes text into a
  stylesheet ([#20](https://github.com/eizedev/pagestone/issues/20)).
- [Branding](https://pagestone.dev/reference/branding/) settings, so an operator can run
  Pagestone under their own name. They cover the name, the docs base URL or no docs links, the
  schema base URL, the icon, the support line, the PDF producer and the webhook `User-Agent`, each
  with a `PAGESTONE_BRANDING_` variable. The name becomes its display name, unless
  `PAGESTONE_CLI_NAME` is set, and every PDF's producer. The help ends with a docs link and the
  support line, and a browser that does not start links the printing page. Engine messages and
  schema descriptions no longer name Pagestone, and the schema titles drop the name. A test finds
  the name in no help, error or PDF under another name. An error is reported under the operator's
  name when that one is valid, and a JSON error may carry a `docs` link
  ([#25](https://github.com/eizedev/pagestone/issues/25), [#137](https://github.com/eizedev/pagestone/issues/137)).
- A [print budget](https://pagestone.dev/concepts/limits/) for each report, counted over all
  its blocks together: at most 20,000 printed cells in tables, pivots and the tables of text
  blocks, and 100 pages. Image and SVG blocks count against 20 images, and diagram blocks will
  count against 20 once the report takes them. All PNG and JPEG images together count against 50
  million pixels, read from each file's header before anything decodes it
  ([#120](https://github.com/eizedev/pagestone/issues/120)). The files of all PNG and JPEG images
  count against 16 MiB ([#180](https://github.com/eizedev/pagestone/issues/180)).
  The HTML elements of all text blocks count against 20,000, since laying out text costs
  Chromium memory before the page limit can apply ([#123](https://github.com/eizedev/pagestone/issues/123)).
  The sanitised HTML of all text blocks counts against 2 MiB, since long paragraphs cost memory
  by their bytes with few elements ([#205](https://github.com/eizedev/pagestone/issues/205)).
  A report over the budget fails with `report-too-large` before Chromium is touched, naming the
  setting, its limit and what was counted. The rows of tables and pivots count towards the pages
  first, each at least one line of the design's body text high. A report whose rows alone fill
  more pages than the limit fails before Chromium too. A template opts in with its `page` field
  (`portrait` or `landscape`); the built-in templates do. Chromium prints no more than one page
  past the page limit. The defaults come from measurements, mostly in a container, so that one job
  fits in a slot of 512 MiB; an operator can raise them. A table now prints at most 20,000 rows,
  and a text block at most 20,000 table cells, in HTML as in Markdown
  ([#100](https://github.com/eizedev/pagestone/issues/100),
  [#129](https://github.com/eizedev/pagestone/issues/129)).
- `pagestone install-browser` installs the print browser once, when an operator runs it. It lists
  what it downloads, from where and to where, and Playwright shows the size of each download. Then
  it starts the browser once with its sandbox. `--dry-run` only lists, `--check` starts the
  installed browser without a download. A render without a browser names this command
  ([#85](https://github.com/eizedev/pagestone/issues/85)).
- The [command line](https://pagestone.dev/reference/cli/) `pagestone`: `render` prints a
  render request to a PDF, `validate` checks one against the schemas. The request comes from a
  file or standard input, the PDF goes to a file or standard output. A data set's content can be a
  file given with `--data`, read only from under one root folder. A path with `..`, a path outside
  and a symbolic link that leads out are refused, and so are a device, a pipe and a file over its
  limit.
  Errors keep the engine's codes and paths, as text or as JSON with `--json`, and the exit codes
  tell scripts what failed. `PAGESTONE_CLI_NAME` sets the name the help and messages use; a hint
  that says what to type names the command `pagestone`
  ([#23](https://github.com/eizedev/pagestone/issues/23), [#134](https://github.com/eizedev/pagestone/issues/134)).
- One [time limit](https://pagestone.dev/concepts/#the-time-limit-of-a-render) around the
  whole render, 60 seconds by default, above the limits of each step. `renderPdf` runs a request as
  one job; past its limit it fails with a `JobTimeoutError`, code `job-timeout`, that names the step
  that was running. The job's template worker ends and its browser context closes at once; the
  shared browser stays ([#28](https://github.com/eizedev/pagestone/issues/28)).
- The PDF engine takes a signal that ends a print or a drawing. Loading a document into the print
  page fails after 30 seconds with the engine's own code `print-timeout`, not Playwright's error.
  Starting Chromium fails with `browser-launch` after 30 seconds, not Playwright's 180
  ([#28](https://github.com/eizedev/pagestone/issues/28)).
- The [pivot block](https://pagestone.dev/reference/blocks/#pivot): a pivotkit view over a
  data set, computed by pivotkit-core, so the numbers match what the reader saw in pivotkit. The
  view passes pivotkit's own check with its limits for a view from outside; every error issue fails
  the block. The error lists each issue's code and place in the request in `issues`, and the
  command line prints each on a line ([#113](https://github.com/eizedev/pagestone/issues/113)).
  The pivot prints through the table's styling and chunks, in
  the report's locale, with at most 12 columns of values, 20,000 rows and 20,000 cells
  ([#15](https://github.com/eizedev/pagestone/issues/15), [#100](https://github.com/eizedev/pagestone/issues/100)).
  A pivot that cannot print stops while pivotkit aggregates its cells, with a fifth to a half less
  memory than before. A view that collapses groups counts as if it showed them all
  ([#122](https://github.com/eizedev/pagestone/issues/122)).
- [Templates](https://pagestone.dev/concepts/templates/): a request picks one of the
  operator's templates by name in the new optional field `template`, `report` by default. A
  template is Liquid, with a version and a contract of the fields it gets, and reads its partials
  from memory only. It places the blocks with the bundled fonts and the design tokens as CSS: Inter
  and JetBrains Mono, each in its regular and bold faces. It renders in a fresh worker with limits
  on parse size, time, memory, heap and output size. Mermaid diagrams are measured in the
  bundled body font and carry it in their image
  ([#19](https://github.com/eizedev/pagestone/issues/19),
  [#29](https://github.com/eizedev/pagestone/issues/29)).
- A symbol font: arrows, check marks, shapes, maths operators such as `≥`, and Greek, Cyrillic and
  Hebrew letters print in DejaVu Sans instead of a font of the machine. A document embeds it only
  when it uses such a character. Diagrams and SVG drawings are images that carry only the body
  font, so a symbol in their text still prints in a font of the machine; the docs pages say so
  ([#26](https://github.com/eizedev/pagestone/issues/26),
  [#172](https://github.com/eizedev/pagestone/issues/172)).
- [Blocks](https://pagestone.dev/reference/blocks/) `kpi` and `table` beside `heading` and
  `text`. A key figure shows its target and the exact deviation from it. A table selects, sorts,
  limits and formats the rows of a data set, ends with an optional exact total row, and prints in
  chunks of 1,000 rows, so long tables print in seconds. Amounts can be sent as decimal text and
  are never turned into floating point. An exact value, as text or as a JSON number, holds at
  most 30 digits before the point and 20 after; a number with more fails with `block-value`.
  Every block renders to escaped HTML for a template
  ([#14](https://github.com/eizedev/pagestone/issues/14), [#142](https://github.com/eizedev/pagestone/issues/142)).
- The render request carries [locale settings](https://pagestone.dev/concepts/locale/) in
  `locale`: `tag`, `language`, `numbers`, `dates` and `timeZone`. They come before the operator's.
  Validation refuses an unknown tag or time zone at its path, such as `/locale/tag`, with a hint.
  A tag is at most 35 characters, a time zone at most 64
  ([#87](https://github.com/eizedev/pagestone/issues/87)).
- One [SVG check](https://pagestone.dev/concepts/svg/) for charts, diagrams and the `svg` block,
  with the same bounds and a profile for each source. It weighs each drawing's cost to print: an
  element counts once for each time it is drawn, a filter, a mask, a pattern or a blend mode more,
  also from a `<style>` rule. So does each shadow or image on the root's box. A dashed stroke counts
  the dashes it draws and the entries of its dash array. One whose length the check cannot know is
  refused: dashed text, a shape CSS sizes and a non-scaling stroke. A drawing over a cost of 50,000
  is refused, and the costs of all SVG blocks count against the new budget setting `drawingCost`,
  100,000 by default. A report with many or large filtered drawings may now fail with
  `report-too-large`. A drawing may now hold a reference to nothing, Unicode ids, Inkscape's path
  effects and a font name with an `@`, and takes its size from `width` and `height` when it has no
  `viewBox`. Newly refused are a quoted reference to an id with a space and a path or shape in CSS,
  such as `clip-path: polygon()`. A dash array with a function, a box shadow from a custom
  property, and `attr()` or `if()` in CSS are refused too, and so is a text shadow ([#95](https://github.com/eizedev/pagestone/issues/95),
  [#126](https://github.com/eizedev/pagestone/issues/126),
  [#184](https://github.com/eizedev/pagestone/issues/184),
  [#200](https://github.com/eizedev/pagestone/issues/200),
  [#185](https://github.com/eizedev/pagestone/issues/185)).
- Blocks `image` and `svg`: a PNG or JPEG picture or an SVG drawing from the caller, placed only as
  an image with a `data:` address. A picture must be the type it declares, within 10 MiB and
  25 million pixels read from its header. A drawing is parsed as XML and refused if it holds
  scripts, HTML, links, styles that load something, or references that multiply what Chromium
  draws. Diagrams pass the same check, so a diagram with such references fails too
  ([#14](https://github.com/eizedev/pagestone/issues/14)).
- Blocks `address`, `keyvalue` and `lineitems` for letters and invoices. A key-value pair shows
  text, an exact number or a date in the report's locale. Line items compute each line's amount,
  the net total, the tax of each rate and the total as exact decimals. Each line and each rate's
  tax is rounded to the currency's digits, so the printed amounts add up digit for digit. Their
  cells count against the print budget like a table's
  ([#14](https://github.com/eizedev/pagestone/issues/14)).
- [Layout blocks](https://pagestone.dev/reference/layout-blocks/) `columns`, `pagebreak` and
  `cover`. Columns place blocks side by side and go on over the next pages. A cover stands on a
  page of its own, the CSS page `ps-cover`. In the built-in template, a cover at the start of a
  section takes the place of the report's and the section's title
  ([#14](https://github.com/eizedev/pagestone/issues/14)).
- The render request carries [data sets](https://pagestone.dev/concepts/data/#data-sets-in-a-request):
  each with a name, its format (JSON or CSV), how to read it and its content, inline or as an
  upload or a file under its name. Inline content counts against the data limits, not the
  request schema's text limit. Validation refuses a block that names a data set the request does
  not have, with `block-data-missing` at the block's path. The `data` of a table or pivot block
  follows the data set name pattern ([#91](https://github.com/eizedev/pagestone/issues/91)).
- The [documentation site](https://pagestone.dev), built on every pull
  request and published from main ([#7](https://github.com/eizedev/pagestone/issues/7)).
- A diagram of how a report is made, in the README and on the docs start page, light and dark:
  what you send, Pagestone on your server, and the PDF
  ([#8](https://github.com/eizedev/pagestone/issues/8), [#303](https://github.com/eizedev/pagestone/pull/303)).
  The concepts page shows the steps of one render inside Pagestone.
- An image of a printed page in the README and on the docs start page that shows where each part
  comes from: design, text, tables, charts, key figures, pictures and diagrams. Light and dark,
  with a layout for phones ([#303](https://github.com/eizedev/pagestone/pull/303)).
- [Charts](https://pagestone.dev/concepts/charts/): line, bar, pie, gauge and heatmap,
  drawn by ECharts on the server as SVG in the colours and font of the design tokens. A caller
  sends labels and numbers, never ECharts options; labels stay text, numbers and dates take the
  request's formats, and the SVG passes an allowlist. Limits on labels, series, categories, values
  and SVG size. The package carries ECharts' one ESM file with the licences of ECharts,
  `zrender` and d3, so installing Pagestone pulls in no ECharts and loads the renderer faster
  ([#16](https://github.com/eizedev/pagestone/issues/16),
  [#226](https://github.com/eizedev/pagestone/issues/226)).
- [Text blocks](https://pagestone.dev/concepts/text/) from Markdown or HTML fragments, both
  sanitised against one allowlist: no scripts, styles, forms, frames or images, and links only to
  `https`, `mailto` or a place in the document. Limits on source size, HTML size, table cells and
  nesting; a block over one fails with the limit's code at the block's `content` in the request
  ([#13](https://github.com/eizedev/pagestone/issues/13), [#112](https://github.com/eizedev/pagestone/issues/112)).
- Pagestone runs on Node.js 24 from 24.15, the lowest release of Node.js 24 that `jsdom` supports,
  or Node.js 26 or later. npm warns when it installs Pagestone on another release. The container
  image and CI run Node.js 26, the current long-term support line; CI runs the unit tests on Node.js
  24 too. Node.js 24 stays supported while Node.js supports it, until April 2028
  ([#13](https://github.com/eizedev/pagestone/issues/13),
  [#517](https://github.com/eizedev/pagestone/pull/517)).
- [Design tokens](https://pagestone.dev/concepts/design-tokens/) in the DTCG format, with `pt`
  and `mm` for print: the default design as CSS custom properties (`--ps-...`) and as TypeScript
  constants, generated from one source ([#4](https://github.com/eizedev/pagestone/issues/4)).
- [JSON Schemas](https://pagestone.dev/reference/schemas/) for the report, the design tokens
  and the render request, each with a `schemaVersion`. Validation returns every error at once, with
  its path, the schema keyword and a hint, and never fetches a schema. Design token values are
  typed, so only typed values and checked font names reach CSS. `$extensions` and `$deprecated`
  from design tools are accepted and ignored ([#11](https://github.com/eizedev/pagestone/issues/11)).
  A length is at most 14400 pt either way, the largest page side in the limits of PDF. A `number`
  token is at most 1000 either way. So a page, a margin or a type size from a design stays
  printable ([#80](https://github.com/eizedev/pagestone/issues/80)).
  A design is checked against the default design's tokens the templates read, as they print with the
  default's tokens where it has none. Its margins must leave room on the page (`pageMargins`). The
  page size, type sizes and line heights must be above zero, and margins, spaces and borders zero or
  more (`tokenRange`). These tokens keep their type (`typeMismatch`)
  ([#27](https://github.com/eizedev/pagestone/issues/27)).
- [Printing](https://pagestone.dev/concepts/printing/) in Chromium with its sandbox on, on a
  page that runs no script and loads nothing but `data:`. It refuses a meta refresh, a shadow root,
  a frame and SVG animation, and keeps only `https`, `mailto` and `#` links. Chromium's own
  background services are switched off ([#21](https://github.com/eizedev/pagestone/issues/21)).
- Every finished PDF is [checked](https://pagestone.dev/concepts/printing/#the-finished-pdf)
  before it is returned: JavaScript, open and automatic actions, attachments, forms, annotations
  other than links and link targets other than `https`, `mailto` or a place in the document fail
  the job. A `mailto` link may carry only a subject, a body and copies: the print page drops any
  other field, such as an attachment, and the check refuses it. Pagestone sets the title, the producer and the job's date itself, and removes what
  Chromium wrote, so a PDF names no browser, path, user or host
  ([#22](https://github.com/eizedev/pagestone/issues/22)).
- [Data readers](https://pagestone.dev/concepts/data/) for JSON and CSV. They check the size,
  row, column and cell limits before parsing, and convert numbers and dates only where a column's
  type is declared. Their errors have a code and hold no value from the data
  ([#12](https://github.com/eizedev/pagestone/issues/12)).
- [Mermaid diagrams](https://pagestone.dev/concepts/diagrams/) as images in the report, drawn
  in a page of their own. JavaScript runs only there, behind a policy that runs only the bundled
  Mermaid script, with every request but `data:` blocked and a time limit. A diagram's directives
  cannot loosen Mermaid's strict settings, and the SVG is checked before it is placed as an
  `<img>`. Limits on source, edges, SVG size and time; errors name the block's path. Chromium now
  starts with WebRTC's UDP off. The package carries Mermaid's one browser file with its licences,
  so installing Pagestone pulls in no Mermaid: 163 MiB in 57 packages instead of 362 MiB in 171
  ([#17](https://github.com/eizedev/pagestone/issues/17),
  [#101](https://github.com/eizedev/pagestone/issues/101)).
- [Locale per aspect](https://pagestone.dev/concepts/locale/): language, numbers, dates and
  the time zone are resolved one by one from the request and the operator, never from the machine.
  One set of formatters shows numbers, percentages, amounts in a named currency, dates and times
  ([#18](https://github.com/eizedev/pagestone/issues/18)).

### Changed

- Every code names what it is about first, so no code is a bare word beside codes of other areas.
  The data readers' codes start with `data-` (`data-value`, `data-syntax`, `data-too-large`), the
  print engine's with `browser-`, `print-` or `pdf-` (`browser-sandbox`, `print-timeout`,
  `pdf-refused`), and `locale-invalid`, `time-zone-invalid`, `currency-invalid`,
  `format-invalid`, `sign-in-required`, `server-stopping`, `internal-error` and `usage-error`
  replace the single words. The problems page and `pagestone explain` (`exit` and `status` with
  `--json`) give each code's exit code and HTTP status; a code keeps both. A logo file that cannot be read has the code `branding-unreadable` with exit code 3,
  so `branding-invalid` always exits with 2
  ([#548](https://github.com/eizedev/pagestone/issues/548),
  [#549](https://github.com/eizedev/pagestone/issues/549)).
- A pivot prints a text field of month or day names in calendar order when the view does not sort
  it: "Jan, Feb, Mar" instead of "Feb, Jan, Mar". Every item must be such a name, in English or
  German. A sort in the view wins: `{ "field": "Month", "by": "label" }` keeps A to Z. It comes with
  pivotkit-core 0.15.1 ([pivot block](https://pagestone.dev/reference/blocks/#words-and-locale),
  [#516](https://github.com/eizedev/pagestone/pull/516)).
- The print browser gets only the environment it needs: the variables for its fonts and a
  temporary folder of its own, no longer every variable of the server or the command line
  ([printing](docs/concepts/printing.md#the-sandbox),
  [#504](https://github.com/eizedev/pagestone/pull/504)).
- The npm package ships its JavaScript modules without type declarations (`.d.ts`): no `types`
  field names them, and the modules inside the package are no public interface
  ([#476](https://github.com/eizedev/pagestone/issues/476)).
- The `documentation` template no longer starts each section on a new page. The report's new
  `newPagePerSection` does that in every template, and leaves no page empty after a section that
  ends with a page break or a cover. A `pagebreak` block still ends a page anywhere ([#446](https://github.com/eizedev/pagestone/issues/446)).
- In the built-in templates, the headings of a text block print below the section's title: `#`
  and `##` in the size of a level 3 heading, deeper ones in the body's size. A table in a text
  block looks like a table block, and a code block stands on `color.surface.subtle` ([#446](https://github.com/eizedev/pagestone/issues/446)).
- The MCP tools name a job `jobId` everywhere: `start_job` and `get_job` return the job's status
  with `jobId` instead of `id`, and `cancel_job` returns `{ "jobId", "done" }`, as
  `render_report` and the job tools' argument already named it. Over stdio, the server's
  instructions say there are no job tools
  ([#454](https://github.com/eizedev/pagestone/issues/454)).
- The REST server sizes its render slots for the image byte budget. A slot counts what a render
  of pictures at `limits.budget.totalImageBytes` takes, when that is more than the 450 MiB of a
  render at the other defaults. At the default of 16 MiB a slot counts about 636 MiB, so a
  container of 2 GiB gets 2 slots instead of 3, and one of 4 GiB 5 instead of 8. A raised byte
  budget gives fewer slots; `limits.concurrency.slots` still sets any number
  ([#432](https://github.com/eizedev/pagestone/issues/432)).
- A chart's value axis that does not start at 0 has a small break mark at its foot instead of a
  base line. A plain line of values close together, such as availability, often has such an axis,
  so existing reports get the mark without a new field ([#290](https://github.com/eizedev/pagestone/issues/290)).
- `numberFormat`'s option `fractionDigits` shows exactly that many fraction digits, or more where
  the format always shows more, instead of up to that many: `2` with four prints 2.0000. The
  labels of a chart's value axis and the scale of a heatmap use it
  ([#291](https://github.com/eizedev/pagestone/issues/291)).
- Problems say more about what to do
  ([#454](https://github.com/eizedev/pagestone/issues/454)):
  - Markup the print page refuses, such as a declarative shadow root, fails with the new code
    `print-markup` instead of `data-content`, which now means only a data set's content.
  - On the command line, a `data-content` problem names `--data <name>=<file>` (not over MCP), and an
    unknown option gets a message of its own instead of Node's.
  - `pagestone explain` lists the codes that start with a name that is no code, such as
    `chart-labels`.
  - A table with more rows than it prints and no `limit` points at the block, not at the `limit`
    it does not set.

### Fixed

- Pie slices of the same name each keep their legend entry: two slices called Other
  gave one entry, so a reader could not tell the second slice's colour
  ([#569](https://github.com/eizedev/pagestone/issues/569)).
- The break mark at the foot of a value axis that does not start at 0 is two zigzags one above the
  other, as wide as two labels are high. At print size it read as a tiny glyph like `/W`
  ([#571](https://github.com/eizedev/pagestone/issues/571)).
- The labels of a gauge's ends keep a gap from the arc; on a larger gauge they printed on the
  arc's end ([#571](https://github.com/eizedev/pagestone/issues/571)).
- The message of a text block over a limit gave a bare number, such as "the limit is 262144". It
  now names the size in KiB, the limit and the setting that raises it, with what to do
  ([#558](https://github.com/eizedev/pagestone/issues/558)).
- Raising `limits.block.imageBytes` or `limits.block.svgBytes` had no effect: the request schema
  refused a picture or a drawing over the default size with `maxLength`. The schemas now leave
  their size to the renderer, which checks the operator's limit and refuses a larger one with
  `block-too-large`. A cover's logo over about 384 KiB was refused before the schema as well
  ([#486](https://github.com/eizedev/pagestone/issues/486)).
- A request's nesting and number of values are counted on its text before it is parsed. A multipart
  body's parts and their headers are counted before they are read, and its boundary has at most 70
  characters. Some bodies held the server for seconds: megabytes of brackets, a million tiny parts
  or header lines, or a boundary of thousands of characters. They are now refused at once with
  `request-invalid` or `request-syntax`.
- A cover in a later section no longer leaves an empty page after it: the space before the
  section pushed the cover, a page high, over its page ([#446](https://github.com/eizedev/pagestone/issues/446)).
- The server took Node.js's defaults for how long a caller may take to send a request, and held
  any number of connections. A caller could hold connections open by sending slowly or opening
  many. It now answers 408 to headers that take longer than `server.headersTimeoutMs` (15 s) and
  to a request that takes longer than `server.requestTimeoutMs` (120 s). It holds at most
  `server.maxConnections` (1024) connections, and the log says when it closes new ones
  ([connections](https://pagestone.dev/reference/rest-api/#connections)).
- A server without `jobs.dir` that was killed, such as by an out-of-memory kill, left its jobs'
  folder with their PDFs in the system's temporary folder. The next server on the host now removes
  the folders of servers that no longer run, as the browsers' folders already were. The folder is
  named `report-jobs-<host>-<process id>-<random>`.
- `POST /v1/jobs` refuses a new job past a limit of the jobs with 429 before it reads the body,
  as `/v1/render` does. A job whose body is still being read counts as a waiting job, and the
  server reads at most as many job bodies at once as it renders and lets wait. Before, many large
  job requests at once were all read into memory before any limit applied.
- A key-value value and a key figure's value print in proportional figures, so a hyphen in
  `INV-2026-0417` or the sign of `-1,234.5` no longer prints spaced
  ([#466](https://github.com/eizedev/pagestone/issues/466)).
- On Linux, the print browser lays out text at the widths of its font, as on macOS. With font
  hinting on, it rounded bold letters to whole pixels, so bold text, such as table headers and
  totals, took more room than the engine measured and broke inside words
  ([#447](https://github.com/eizedev/pagestone/issues/447)).
- Table and pivot headers print in proportional figures, so a hyphen in `2026-01` or
  `api-gateway` no longer prints spaced. A pivot measures its columns by the width its text
  prints at, with the columns of one value equally wide, and every table counts the cells'
  padding when it shares out the width. A landscape pivot now fits twelve month headers and
  eighteen columns of four-digit values on one line each
  ([#447](https://github.com/eizedev/pagestone/issues/447)).
- `pagestone-server --help` prints its usage and `--version` its version instead of starting the
  server. Any other argument stops it with exit code 2 and a hint, rather than being ignored
  ([#450](https://github.com/eizedev/pagestone/issues/450)).
- The same diagram gives the same image. Class, requirement, git and architecture diagrams drew
  differently on each render, and the ids of a git diagram's commits, which print as labels,
  changed each time. A Gantt chart draws its line at today's date only where it asks for one with
  `todayMarker`. Journey diagrams draw instead of failing with `diagram-content`
  ([#438](https://github.com/eizedev/pagestone/issues/438)).
- A Gantt chart's dates no longer depend on the machine's time zone. Mermaid read them in the zone
  Chromium took from the system. In a zone with summer time, a chart over the night the clocks go
  forward skipped an hour, and a chart over months placed its dates a pixel off. Diagrams are now
  drawn in UTC, so each hour shows as written ([#506](https://github.com/eizedev/pagestone/issues/506),
  [#531](https://github.com/eizedev/pagestone/pull/531)).
- A design's `color.surface.page` fills the whole sheet in the built-in templates. Before, a dark
  page colour left the margins white, with the header and the page number on white
  ([#445](https://github.com/eizedev/pagestone/issues/445)).
- The MCP tool `get_schema` returns the part of every block type of the report schema, `cover`,
  `columns` and `pagebreak` too, and its hint lists all of them. The part of `columns` carries the
  definitions of the content blocks it refers to, so it resolves on its own
  ([#451](https://github.com/eizedev/pagestone/issues/451)).
- Docs: `POST /v1/jobs` checks only the schemas when it creates a job. Data and block errors show
  as the failed job's `problem`, not as 422
  ([#452](https://github.com/eizedev/pagestone/issues/452)).
- Docs: the OpenAPI document needs the internet by default to resolve the request schema. With
  `schemaBaseUrl` set to the server's own copy, it resolves without
  ([#453](https://github.com/eizedev/pagestone/issues/453)).
- The fonts of a Mermaid diagram come from the design. C4 diagrams print in the body font instead
  of Open Sans, which a report does not carry, and a diagram's own settings can no longer name
  another font. Sequence diagrams print their actors, messages and notes in the body size instead
  of 16px, and timeline diagrams lay out their nodes for the body size
  ([#426](https://github.com/eizedev/pagestone/issues/426)).
- A PDF that `jobs.dir` does not take, such as on a full disk, leaves no `.part` file behind:
  the failed write removes it at once instead of when its job expires. The job's log line names
  the system's code in `error`, such as `ENOSPC` or `EACCES`
  ([#431](https://github.com/eizedev/pagestone/issues/431)).
- A request line with `jobs-store-full` names the system's code in `error` too: for a new job
  whose request `jobs.dir` did not take, and for an MCP tool call whose linked PDF it did not take
  ([#443](https://github.com/eizedev/pagestone/issues/443)).
- A job whose PDF cannot be written to `jobs.dir`, such as on a full disk, fails with
  `jobs-store-full`, as the problems page says, instead of an internal error
  ([#410](https://github.com/eizedev/pagestone/issues/410)).
- Every label of a chart's value axis shows the same fraction digits, such as 99.90 % beside
  100.00 %, instead of 100 % beside 99.95 %. So does the scale of a heatmap
  ([#291](https://github.com/eizedev/pagestone/issues/291)).
- A section's title no longer stands alone at the foot of a page. When the section's first block,
  such as a chart or columns, does not fit below it, the title moves to the next page with it
  ([#407](https://github.com/eizedev/pagestone/issues/407)).
- A chart in a column is drawn at the column's width instead of being scaled down, so its text
  prints at 7.5 pt, the size of the new token `font.size.chart`. A chart prints its data labels
  only where all of them fit. A pie has a legend below; in a narrow column its slices carry only
  their shares. A gauge's arc spans two thirds of a circle, with the value between its ends
  ([#283](https://github.com/eizedev/pagestone/issues/283),
  [#286](https://github.com/eizedev/pagestone/issues/286)).
- A columns block stacks its columns at the full width where a block needs a wider column than it
  has, or a chart would lose its legend or cut its texts. It warns with `columns-stacked`, which
  says how many columns or whether a landscape page would fit. The
  [columns](https://pagestone.dev/reference/layout-blocks/#columns) page names the width each
  block needs. The page header and number print at `font.size.small`, 7.5 pt, and a diagram's
  labels at `font.size.body`. `font.size.tiny` is gone: a design that set it sets
  `font.size.small` instead ([#283](https://github.com/eizedev/pagestone/issues/283)).
- A heatmap prints its scale in about six steps with round bounds, which the legend names, instead
  of a gradient between the lowest and the highest value. Values below 0 take the new token
  `color.chart.negative` and values above 0 `color.accent`, so negative values no longer look like
  the lowest positive ones. A missing cell prints with an outline and a dash, so
  it no longer looks like the lowest value or the page
  ([#294](https://github.com/eizedev/pagestone/issues/294)).
- The fonts section names the scripts the bundled fonts cover. A character none of them has, such
  as a Chinese one, prints in a font of the machine, and in the container image as a missing-glyph
  sign; the image check makes sure
  ([#298](https://github.com/eizedev/pagestone/issues/298)).
- A chart's error names the chart block's field and the data row, counted from 1, instead of the
  chart Pagestone builds from it: `Row 3: The value must be a number from ...` at
  `/series/1/column`, not `series 2, value 3` at the block. A heatmap cell given twice names both
  rows. A design token a chart cannot use fails at the token, such as
  `/tokens/tokens/color/chart/1`, and a colour with alpha says that charts need opaque colours. A
  missing column says that names match exactly, and when only the case differs
  ([#288](https://github.com/eizedev/pagestone/issues/288)).
- A line on a line chart whose colour has less than 3:1 contrast against the page lies on a wider
  line in `color.line.strong`, as bars, slices and points already had an outline. Light series
  colours on a white page and dark ones on a dark page no longer fade into it
  ([#285](https://github.com/eizedev/pagestone/issues/285)).
- The default chart colours have different hues and lightness, so neighbouring series stay apart
  for readers with a colour vision deficiency. Each line marks its points with its own shape, and
  the legend shows it; after the eighth series, lines are dashed and then dotted, so no two of the
  24 series look alike. Bars take the colours again from the ninth series; the charts page says
  so ([#284](https://github.com/eizedev/pagestone/issues/284)).
- Chromium's own temporary files, such as its shared memory, now go into its browser's folder, not
  the system's temporary folder. After a kill, the next start removes them with that folder
  ([#358](https://github.com/eizedev/pagestone/issues/358)).
- A gauge outside its scale prints an arrow after its value: ▴ above `max`, where the arc is full,
  and ▾ below `min`, where it is empty, and warns (`gauge-above-max`, `gauge-below-min`). A line, a bar or a heatmap over a data set with no rows
  prints a dash in the middle of its empty plot instead of an empty chart without a sign, and warns (`chart-data-empty`). A heatmap
  of no cells shows no scale ([#293](https://github.com/eizedev/pagestone/issues/293),
  [#330](https://github.com/eizedev/pagestone/issues/330)).
- A pie that would mislead warns: one whose slices are all 0, which drew two equal halves and now
  draws none (`pie-all-zero`), and one in the `percent` format whose slices do not add up to 100
  (`pie-percent-sum`). A slice of 0 no longer gets a label with a line to nothing
  (`pie-slice-unlabelled`) ([#292](https://github.com/eizedev/pagestone/issues/292),
  [#330](https://github.com/eizedev/pagestone/issues/330)).
- A job that waits keeps its request as a file in `jobs.dir`, readable by the server's user only,
  not in the server's memory. Up to `jobs.maxQueued` requests of `limits.requestBytes` could take
  more memory than a small container has. The file is removed once the job starts to render, or, for a job
  cancelled while it waits, before it shows as cancelled
  ([#315](https://github.com/eizedev/pagestone/issues/315),
  [#349](https://github.com/eizedev/pagestone/issues/349)).
- A render that hits its time limit now counts in the mean render time, as long as it ran and at
  least as a mean render. Left out, the mean stayed low under overload, so `Retry-After` was too
  short and requests that could not finish in time were let in
  ([#314](https://github.com/eizedev/pagestone/issues/314)).
- A chart prints every category, heatmap row and column, and legend entry. A label wraps to at
  most two lines in its room and ends with an ellipsis when more would follow. Before, the axis
  left out labels that would overlap, without a sign. Two different names that print as the same
  label, also dates that a format prints alike, warn with `chart-labels-ambiguous` at their field. An axis too dense for that prints every
  k-th label in full, at a fixed interval, and warns with `chart-labels-skipped`
  ([#281](https://github.com/eizedev/pagestone/issues/281),
  [#330](https://github.com/eizedev/pagestone/issues/330)).
- A chart's value axis shows the fraction digits its steps need where the number format shows
  fewer, also on an axis that starts at zero and on stacked bars. With the default format, values
  from 0.001 to 0.002 now read in steps of 0.0005, where labels such as 0.001 repeated before
  ([#282](https://github.com/eizedev/pagestone/issues/282)).
- A chart whose column of values holds text, as a CSV column does until the data set's `types`
  say `number`, fails with an error that names the row and points to `types`. The charts page and
  the chart block's reference say when a column needs the type
  ([#287](https://github.com/eizedev/pagestone/issues/287)).
- A table's total over a column that holds text fails with an error that names the row in the data
  set and points to `types`, as a chart's does. A CSV column holds text until `types` say `number`
  ([#331](https://github.com/eizedev/pagestone/issues/331)).
- A chart treats every category, label, series and column name as plain text, also a name that
  JavaScript objects have, such as `__proto__`, `constructor` or `toString`. The copy of ECharts'
  build in the package keys the text width cache of `zrender` with an object without a prototype
  ([#304](https://github.com/eizedev/pagestone/pull/304)).
- A render fails at its time limit also when a step does not stop: 10 seconds after the time ran
  out, it is no longer waited for. A browser that still runs such work takes no new render and
  closes once its other renders ended, the next render starts a fresh one, and `/readyz` answers
  503 until the work ends. Closing the engine waits at most 30 seconds for its browsers
  ([#305](https://github.com/eizedev/pagestone/issues/305)).
- Validation refuses a chart block that lacks a field its chart type needs or has one it does not
  take, such as a pie with `series`. The error names that field. This holds for
  `pagestone validate`, `POST /v1/validate` and an editor with the report schema. A render
  validates first, so it now fails with `request-invalid` and the issue `required` or `not`, where
  it failed with `block-value`. Before, only the render refused such a block
  ([#289](https://github.com/eizedev/pagestone/issues/289)).
- A plain line chart's value axis spans its values only where the chart's number format shows each
  label of that axis as a text of its own. Otherwise it starts at zero, as a bar's does, also for
  one value or equal values. Before, values close together compared with the format, such as 0.3 and
  0.1 + 0.2, got an axis whose labels were all the same. Very small differences, such as between
  1e-10 and 1e-10 + 1e-20, got no labels where `NODE_ENV` was `production`
  ([#263](https://github.com/eizedev/pagestone/issues/263)).
- A chart whose values are all smaller than 1e-15, but not all 0, now fails with `chart-value`;
  1e-15 mirrors the largest value. Before, such a chart, for example of values around 1e-300,
  failed only where `NODE_ENV` was not `production`. Elsewhere, as in the container image, it was
  drawn without labels on its value axis. A small value beside larger ones draws as before
  ([#261](https://github.com/eizedev/pagestone/issues/261)).
- A table, a pivot or line items no longer start at the foot of a page with their heading, header
  and one row, nor leave their total row alone on a new page. A table starts and ends with at least
  three rows on a page, its total among the last. A table of more than 1,000 rows prints in
  chunks. A chunk's repeated header no longer stands alone at the foot of a page: each chunk starts
  with at least three rows under it ([#234](https://github.com/eizedev/pagestone/issues/234),
  [#236](https://github.com/eizedev/pagestone/issues/236)).
- A text block's id can no longer take the place of a chart's. The ids Pagestone gives the page now
  start with `ps-`, such as a chart's `ps-chart-1-...` (before `chart-1-...`), and a text block
  drops an id that starts so. Before, a text with an id such as
  `chart-1-...` before a chart could turn a reference inside the chart, such as its clip path, to
  the text's element ([#211](https://github.com/eizedev/pagestone/issues/211)).
- A browser whose Node.js process was killed, for example by a container's memory limit, no
  longer leaves its files in the temporary folder for good. Each browser keeps its profile in a
  folder of its own there, and the next start of a browser removes the folders of processes that
  no longer run. A container that restarts often collected one profile per kill before
  ([#84](https://github.com/eizedev/pagestone/issues/84)). The engine's `close()` resolves once
  the folders of its browsers are removed, so a process that exits right after it leaves none
  ([#255](https://github.com/eizedev/pagestone/issues/255)).
- A Chromium that does not start is no longer started again for every job. After a failed start,
  jobs fail at once with the same `browser-launch` or `browser-sandbox` error for a second, a wait that doubles
  with each failure in a row up to a minute. A browser refused with `browser-unsafe` stays refused until the
  process restarts. Before, a host with a missing browser or a blocked sandbox started one Chromium per
  request ([#82](https://github.com/eizedev/pagestone/issues/82)).
- The flow diagram on the README and the docs start page is readable on phones. On a screen up to
  860 pixels wide, a narrow layout from top to bottom takes its place. Its smallest text stays above
  12 pixels on a phone 375 pixels wide, where the wide layout shrank it to about 5
  ([#68](https://github.com/eizedev/pagestone/issues/68)).
- A report of many blocks stops at the render's time limit. Before, each table, pivot or other
  block rendered without a break, so a report of hundreds of tables over a large data set held the
  thread far past the limit and failed only afterwards. Now the render stops at the next block,
  also in a column, and other work runs between blocks
  ([#114](https://github.com/eizedev/pagestone/issues/114)).
- The SVG check of diagrams and of a caller's SVG images no longer makes a `jsdom` window for
  each drawing. Each window cost about 1.3 MB outside the JavaScript heap, so a long-running
  server grew with every drawing it checked; closing the window did not free it. One shared window
  now parses every drawing into a document of its own
  ([#196](https://github.com/eizedev/pagestone/issues/196)).
- `renderPdf` and `renderDocument` check the block limits of their options as they check the
  print budget: a wrong value, such as `pivotCells: 0`, or an unknown name fails with a
  `RangeError` that names the setting, before any data is read. Before, the value reached pivotkit,
  whose error named one of its own limits instead
  ([#121](https://github.com/eizedev/pagestone/issues/121)).
- The check of every finished PDF refuses a PDF with more than 100,000 indirect objects, or with
  more than 32 arrays and dictionaries inside each other in one object, with `pdf-unreadable`. It
  stops reading at the object after the limit, also inside an object stream, and checks the
  nesting before the PDF is written anew. Counting its pages stops at the first page over the
  page limit, and a page tree with more kids than the PDF has objects is refused with
  `pdf-unreadable`. The size limit of 256 MiB now holds while Chromium hands over the PDF, before
  Pagestone holds all of it
  ([#127](https://github.com/eizedev/pagestone/issues/127), [#164](https://github.com/eizedev/pagestone/issues/164), [#177](https://github.com/eizedev/pagestone/pull/177)).
- A renderer that ends while Chromium prints, for example at a container's memory limit, fails
  the job with `print-crash`, and the shared browser prints on. Before, Chromium's failed print could
  reach the caller without a code ([#128](https://github.com/eizedev/pagestone/issues/128)).
