# Security policy

## Scope

These are in scope:

- the npm package `pagestone`: its engine, command line, REST service and MCP server
- the container image built from this repository

Pagestone treats these as untrusted: the data, the Markdown and HTML text, the report schema, the
design tokens, the pictures and diagrams a caller sends, and the reports people
[upload](docs/concepts/uploaded-reports.md). Over REST and MCP, the callers and the
AI model are untrusted too. The operator's own files are trusted: the configuration, the templates in
`templates.dir`, the report descriptions in `reports.dir`, the fonts in `fonts.dir`, the design of
`design.file` and the logo of `branding.logo`. A damaged font, design or logo file must still not stop the
server. The [security baseline](docs/security.md)
lists what Pagestone guarantees, each promise with the code that keeps it and its test.

Report a way to break a promise of the baseline, or to:

- run code, or script in the print page, from any of them
- make Pagestone read a file, or send a request to an address the operator did not configure.
  The one such address by design is a job's webhook once the operator switches webhooks on. A
  webhook counts when it reaches an address that
  [what a webhook may reach](docs/reference/webhooks.md#what-a-webhook-may-reach) refuses.
- escape the limits of the template worker, which bound the operator's templates
- put something dangerous into a PDF, such as a link outside `https`, `mailto` and in-document links
- get another caller's job, result or token, or a result after it expired
- read another person's private report, or change, share or delete a report without the
  [right to do so](docs/concepts/uploaded-reports.md#who-may-do-what)
- leak a token or a secret into a PDF, a log line or an error
- exhaust memory or CPU past the configured limits on parallel jobs, input size or render time

A vulnerability in a dependency, such as Chromium, LiquidJS, ECharts or Mermaid, belongs to that
project. Please report it here too if Pagestone ships an affected version. The server's `started`
log line names the versions of ECharts and Mermaid it carries, and so does
`dist/vendor/<library>/package.json` in the npm package.

## Reporting a vulnerability

Please report privately through GitHub's
[Report a vulnerability](https://github.com/eizedev/pagestone/security/advisories/new)
(Security tab, Advisories), not in a public issue. If you cannot use GitHub, email `oss@eize.dev`.

Include the version, how you run it (npm or the container image), steps to reproduce and what you
expected.

## What happens next

- The maintainer confirms that the report arrived and says whether it can be reproduced.
- The fix is made in private and released.
- After the fixed release, a GitHub security advisory and the changelog name the vulnerability,
  with credit to you unless you prefer not.

Until the fix is released, no issue, commit or pull request describes the vulnerability.

## Supported versions

Only the latest release is supported.
