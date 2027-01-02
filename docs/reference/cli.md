---
title: Command line
description: The Pagestone command line - render a request to a PDF or validate it, with data sets from files under one root folder, errors as text or JSON, and exit codes for scripts.
---

# Command line

The command `pagestone` prints a render request to a PDF, checks a request without printing
and writes example files to start from. It also installs the print browser, says what a code means,
makes API tokens, and serves the MCP tools.
Use it from scripts and CI. This page lists its commands, options, exit codes and errors.

It comes with the npm package `pagestone`. Printing needs the print browser, which the npm package
does not bring: `render` asks for it, or installs it with your consent
([the print browser](#the-print-browser)). Validating does not need it.

## Commands

```bash
pagestone example
pagestone render request.json --data services=services.csv --output report.pdf
pagestone validate request.json --data services=services.csv
pagestone render request.json --fail-on warning --output report.pdf
pagestone reports
pagestone templates
pagestone render --report monthly-sla --data sla=sla.csv --output sla.pdf
pagestone template example
pagestone template preview company
pagestone install-browser
pagestone explain chart-labels-skipped
pagestone token new --name reports --scope render
pagestone mcp --output reports
pagestone --help
pagestone render --help
```

| Command | What it does |
| --- | --- |
| `example [name]` | Writes the files of an [example](../getting-started/examples.md) into the current folder, says what each is and names the command that prints it. Without a name, it writes the showcase. It never replaces a file: if one of them is there, or the PDF that command writes, it writes none and fails with `file-exists`. |
| `render [request]` | Prints the request to a PDF. |
| `validate [request]` | Checks the request against the [schemas](schemas.md) and lists every error. Then it reads the data sets and renders the blocks as `render` does, charts included, and stops at the first error, such as a column the data set does not have. It prints no PDF: it lists the warnings and says that the request is valid ([errors](#errors)). It leaves diagrams, which it does not draw or measure, the template's own run and the pages to `render`, so a [wide table](../concepts/tables.md#wide-tables) can warn with another code there. |
| `templates` | Lists the [templates](templates.md#the-list) a request may name, with a line on each and the one it extends. `--json` writes them as `GET /v1/templates` answers. With a [broken template](templates.md#a-broken-template) in the folder, it names each problem and fails with `template-broken`. |
| `reports` | Lists the [reports on the server](../concepts/reports.md) of the folder `reports.dir` names: what each shows, and the values and data it takes. `--json` writes them as `GET /v1/reports` answers. With a [broken report](../concepts/reports.md#a-broken-report) in the folder, it names each problem and fails with `report-broken`; with only a [broken template](templates.md#a-broken-template), with `template-broken`. |
| `template new <name>` | Writes the smallest [template](#templates-of-your-own) of your own: a design with the first colours and a placeholder for your logo. |
| `template example [name]` | Writes a [finished template](../getting-started/own-template.md#start) to start from. Without a name, it writes `company`. |
| `template preview <template> [request]` | Prints a sample report with a template, or your request. |
| `template check <template>` | Lists the problems of a template, or says that it can be used. It prints no PDF. |
| `install-browser` | Installs the print browser once, or checks it ([the print browser](#the-print-browser)). |
| `explain <code>` | Prints what a code of an error or a warning means: its level, the exit code and the HTTP status it leads to, what happened and what to do. It adds an example where one helps, and the docs page with more. `--json` writes one object of `code`, `level`, `exit`, `status`, `meaning`, `action`, `example`, `docs` and `see`, the last two links; a field a code does not have is left out. For a name that is no code, it fails with `code-unknown` and names the nearest codes. The [problems](problems.md) page lists the same entries. |
| `token new` | Makes an API token for the REST server and prints it once, with its entry for the configuration ([tokens](tokens.md#making-a-token)). |
| `mcp` | Serves the [MCP tools](mcp.md#over-stdio) on standard input and output, for an AI client that starts it, until the client closes standard input. |

The request is a JSON file as the [request schema](schemas.md) describes. Without a file name, or
with `-`, the command reads it from standard input. A request file must be a regular file, so a
pipe such as `<(command)` is refused: give `-` and pipe it to standard input instead. A request is
at most 64 MiB by default ([the size of a request](../concepts/limits.md#the-size-of-a-request));
a larger file is refused before it is read, and standard input once it passes the limit.

## Options

| Option | Commands | What it does |
| --- | --- | --- |
| `-o`, `--output <file>` | `render`, `template preview` | Writes the PDF to this file, in place of one that is there. With `-`, the PDF goes to standard output, and so does that of `render` without the option. `template preview` then writes `<template>-preview.pdf`. |
| `-o`, `--output <folder>` | `mcp` | The folder each PDF goes into, as a new file. It must exist. Required. |
| `--data <name>=<file>` | `render`, `validate`, `template preview` | Gives the content of the data set `<name>` as a file. Once per data set. |
| `--report <name>` | `render`, `validate`, `template preview` | Takes a [report by its name](#a-report-by-its-name) in place of a request. |
| `--template <name or folder>` | `render`, `validate` | The [template](../concepts/templates.md#try-a-folder) to print with, in place of the request's or the report's, also of one the request sends: a template's folder, or a name from `pagestone templates` ([which one is meant](#templates-of-your-own)). |
| `--root <folder>` | `render`, `validate`, `template preview` | The folder every `--data` file must lie in. |
| `--value <name>=<text>` | `render`, `validate`, `template preview` | Gives a [named value](#named-values) of the report. Once per value. |
| `--values <file>` | `render`, `validate`, `template preview` | Gives named values as a JSON file ([named values](#named-values)). |
| `--fail-on <level>` | `render`, `validate`, `template preview` | `warning` fails on any warning, without a PDF; `critical` prints with warnings. It may only be stricter than the operator's `render.failOn` ([failing on warnings](problems.md#failing-on-warnings)). |
| `--auto-install` | `render`, `template preview`, `mcp` | Installs a missing print browser without asking, as the setting `browser.autoInstall` does ([the print browser](#the-print-browser)). |
| `--config <file>` | `render`, `validate`, `reports`, `templates`, `template preview`, `template check`, `mcp`, `install-browser` | The [configuration file](configuration.md) with the operator's settings. Without it, the file `PAGESTONE_CONFIG` names, if any. |
| `--list` | `example`, `template example` | Names every example and what it is; writes nothing. |
| `--dir <folder>` | `template new`, `template example` | The folder the template's folder goes into, made when it is missing. Without it, the current folder. |
| `--dry-run` | `install-browser` | Only lists the files, from where and to where; downloads nothing. |
| `--check` | `install-browser` | Downloads nothing: shows the build, its folder and its state, then starts the installed browser once and shows the layers of its sandbox and the level `browser.sandbox` sets. |
| `--name <name>` | `token new` | The token's name, unique among the tokens. Required. |
| `--scope <scope>` | `token new` | A [scope or set](tokens.md#scopes) the token allows. Once per scope; at least one. |
| `--owner <name>` | `token new` | For a token that [replaces another](tokens.md#expiry-rotation-and-removal): the `owner` in that one's entry, or its name if it has none, so that the new one keeps its reports. |
| `--expires <day>` | `token new` | The last day the token is valid, `YYYY-MM-DD`, in UTC. |
| `--json` | all | Writes an error as one JSON object to standard error, and a render's warnings as one object too. `validate` writes its answer for a valid request, warnings included, as one JSON object to standard output ([errors](#errors)); `token new`, `explain` and `example` write their output as one JSON object too. |
| `-h`, `--help` | all | Shows the help of the command. |
| `--version` | none | Shows the version, on a second line the print browser's build and whether it is installed, and on a third the sandbox level `browser.sandbox` sets. Given without a command. |

Without `--output`, `render` refuses to write a PDF to standard output when that is a terminal:
give `--output`, or send standard output to a file. It writes the PDF only once it is printed and
checked, so a render that fails before it prints leaves no file behind. It writes the output file
as a shell redirection would: an existing file is replaced, a link is followed, and a device such
as `/dev/stdout` works, without the check for a terminal. A write that fails part-way, or is
interrupted, can leave a partial file.

## Data files and the root folder

A request names its [data sets](../concepts/data.md#data-sets-in-a-request). A data set without
inline `content` gets its content from a file the command line is given with `--data`. The
command reads such a file only when it lies under the root folder:

- The root is the folder `--root` names. Without it, it is the folder of the request file, or the
  current folder when the request comes from standard input or `--report` stands in its place.
- A path is taken from the current folder, as a shell completes it. An absolute path works too.
- A path with `..` is refused, also when it would stay under the root.
- The path is resolved with its symbolic links. A link that leads outside the root is refused,
  whether it is the file itself or a folder on the way.
- Only a regular file is read: a folder, a device such as `/dev/zero` and a named pipe are refused.
- The resolved file is opened without following a link in its last part, and checked on the open
  file. A folder on the path that someone swaps for a link at the same moment is not seen. So give
  a root that only you, or people you trust, can write to. A hard link counts as a file under the
  root.
- A data file is at most 10 MiB, and all of them together at most 32 MiB, by default. These are the
  settings `limits.data.bytes` and `limits.data.totalBytes` of the
  [data limits](../concepts/data.md#limits). A file over its own limit is refused before it is
  read, and a file that takes them over the total once it is read; the hint names the setting and its variable.

A `--data` for a name the request does not have fails, and so does a data set with content both
inline and from a file. The command line reads no other file, and it makes no network connection
([network requests](../network-requests.md)), apart from the download of the
[print browser](#the-print-browser) you agreed to.

## Named values

A report can declare [named values](../concepts/values.md), such as a customer and a period. The
command line gives them beside the request file, so one file prints the report of every customer:

```bash
pagestone render monthly.json --values december.json --value customer="Example Ltd" --output example.pdf
```

- `--values` names a JSON file with one object: each value under its name, as the request's
  `values` holds them, such as `{ "period": "December 2026", "uptime": 99.87 }`. Give it once.
- `--value` gives one value as text. A number is written with a point, such as `99.87`, and a date
  as `2026-12-31`. Everything after the first `=` is the value.
- For each name, `--value` wins over the file, and the file over the request's own `values`.
- The file may lie anywhere, as the request file may; the [root folder](#data-files-and-the-root-folder)
  holds for data files only.

## A report by its name

`--report` prints or checks a [report on the server](../concepts/reports.md) from the folder
`reports.dir` names. It stands for a request that holds only the name, so give the values and the data
with their options, and no request file:

```bash
PAGESTONE_REPORTS_DIR=reports pagestone render --report monthly-sla \
  --value customer="Example Ltd" --value status=met --data sla=sla.csv --output sla.pdf
```

The data is read as the description says. `--report` has no option for another `format`, `delimiter` or
`decimal`: name the report in a [request file](../concepts/reports.md#rendering-a-report-by-its-name)
and give them there.

So a description can be tried on your own machine before it goes to the server.

## Templates of your own

The commands of `template` make a [template](../concepts/templates.md#your-own-templates), the look of your
reports, and show it. None needs a setting or a server.
[Make your own template](../getting-started/own-template.md) leads through them.

- **The template** of `preview` and `check`, and of `--template`, is a template's folder, by its path or by its
  name in the current folder. Or it is the name of a template on offer, built in or from `templates.dir`. A
  template's folder here wins over the same name on offer, but not over a built-in template's. A folder with none
  of a template's files does not count. A template it extends is looked for beside its folder first.
- **The folder it read** stands in the output of each command, for `render` and `validate` on standard error. With
  `--json`, `check` and `preview` name it as `folder`. `render` and `validate` then say it only when a folder wins
  over a name on offer, in a line of its own before any other: `{"template":"acme","folder":"/reports/acme"}`.
- **No file is replaced** by `new` and `example`: they fail with `file-exists` when the folder is there. An
  example that extends another writes that one too, and leaves it as it is when it is there. Something else under
  that name stops it.
- **`preview`** writes `<template>-preview.pdf` and replaces the one before. `--output` names another file, which it
  replaces too. In the template's own folder, it writes the PDF beside that folder and refuses an `--output` in it, since
  a template holds only its own files. With a request, it takes the options of `render` for its data and values.
- **`check`** ends with exit code 1 and [`template-broken`](problems.md#template-broken) for a template that
  cannot be used, or whose [logo is broken](templates.md#a-broken-logo). Text below 7 pt and the name of a
  token that does not exist are warnings, which leave the exit code 0. Of `layout.css`, it checks the pictures and
  the names of the tokens, not the rest of the CSS.
- **`--json`** writes one object: `template` with the name or folder, `files` and `next` for `new` and
  `example`, `template`, `folder`, `output` and `next` for `preview`, and `valid`, `template`, `folder` and
  `warnings` for `check`. On Windows, `next` is missing for a folder whose name no quotes make safe in both `cmd` and
  PowerShell. Each problem of a broken template stands in `settings` with its `source` and `message`.

## The print browser

Printing needs Chrome Headless Shell, in the build that Pagestone's pinned Playwright version names.
Each Pagestone version may name another build, so after an update the build can be missing. The
npm package brings none, and Pagestone downloads it only with consent
([decision 0007](../decisions/0007-browser-consent.md)):

- **In a terminal**, `render` asks once whether to install it, naming the size and the download
  host. On yes, it installs the browser and goes on with the same render. Enter alone counts as
  yes. It does not ask when `CI` is set, or when the request comes from standard input.
- **With the setting** `browser.autoInstall` (`PAGESTONE_BROWSER_AUTO_INSTALL=true`, or
  `--auto-install` for one command), `render` installs it without asking and says so in one line on
  standard error. `mcp` installs it before it serves, and the [server](rest-api.md#starting-the-server)
  at its start, before it reports ready. Nothing downloads during a request.
- **Otherwise**, as in a script or a pipe, nothing downloads. The render fails with exit code 4 and
  the code `browser-missing`, says whether the build is missing or only an older one is there, and
  lists the ways to install it:

```text
pagestone: The print browser Chrome Headless Shell <version> (build <build>) is not installed. Only an older build (<build>) is there, from an earlier version. (browser-missing)
It looks for it in /home/me/.cache/pagestone/browsers. Install it in one of these ways:
- give --auto-install, or set browser.autoInstall (PAGESTONE_BROWSER_AUTO_INSTALL=true), and a render installs it without asking
- run "pagestone install-browser" once
- use the container image, which brings its browser
See https://pagestone.dev/reference/problems/#browser-missing
```

The [container image](../getting-started/container.md) brings its browser and needs none of this.

`pagestone install-browser` installs the browser when you run it, for example on a site that
downloads from a mirror:

```bash
pagestone install-browser --dry-run   # which files, from where, to where; downloads nothing
pagestone install-browser             # downloads, then starts the browser once
pagestone install-browser --check     # downloads nothing; shows the state, starts the browser once
```

Before it downloads, the command lists each file with its first address and the folder it goes
to, as Playwright reports them. A file installed already is listed but not downloaded again.
Playwright installs FFmpeg with the browser, and shows the size of each download as it starts.
The output leaves out the user and password of a mirror's address.
[Network requests](../network-requests.md#installing) names the hosts. A proxy is set with
`HTTPS_PROXY`, a mirror with `PLAYWRIGHT_DOWNLOAD_HOST`; both are Playwright's. A mirror has to start
with `http://` or `https://`, otherwise the command fails with `browser-install` and starts nothing.

Pagestone keeps the browser in a folder of its own: `~/.cache/pagestone/browsers` on Linux (or
under `XDG_CACHE_HOME`), `~/Library/Caches/pagestone/browsers` on macOS and
`%LOCALAPPDATA%\pagestone\browsers` on Windows. After an install, it removes the builds in that
folder that no installed Pagestone version uses. With `PLAYWRIGHT_BROWSERS_PATH`, the browser goes
to that folder instead, and Pagestone removes nothing there: other tools may keep their browsers in
it. Pagestone reads the same variable when it prints. The folder's name stays `pagestone` under
any [branding](branding.md), as the command does.

At the end, and with `--check`, the command starts the browser once the way every print does, with
its sandbox and the operator's settings (`--config`, `PAGESTONE_CONFIG` and the variables). It
shows the layers of that sandbox and the level of `browser.sandbox`:

```text
Sandbox: namespaces+seccomp (user namespaces and the seccomp-bpf filter of system calls)
Sandbox level: full (browser.sandbox)
```

[Which layers run](../concepts/printing.md#which-layers-run) explains each value. A line starting
with `Warning:` follows when the level cannot vouch for the layers
([the sandbox level](../concepts/printing.md#the-sandbox-level)). At `full`, that is when they could
not be read. At `setuid`, it is when the browser runs, or may run, without the seccomp-bpf filter.
`render` and `mcp` write the same warning to standard error when the browser starts, once for each
different warning. Only `--check` needs the settings to be right: after an install, a wrong setting
gives the line
`Sandbox: not checked, a setting is wrong (validate names it)`.
`--check` first shows the build, the folder and whether the build is installed. If
the browser is not installed, it exits with 4 and `browser-missing`. If it does not start, it exits
with 4 and the code `browser-sandbox` when the host does not let the browser set up its sandbox, or the
sandbox lacks a layer the level requires ([printing](../concepts/printing.md#the-sandbox)). For
any other reason the code is `browser-launch`, such as a missing system library
([below](#libraries-on-linux)). A failed download exits with 4 and the code `browser-install`.

### System libraries on Linux { #libraries-on-linux }

On Linux, the print browser needs system libraries that a small system may lack, such as a Debian
slim container. Without them it does not start: the code is `browser-launch`, and the message names the
first missing library, such as `libnspr4.so`. The system names only one at a time, so install the
whole list. On Debian 13 and Ubuntu 24.04, these packages install them:

```bash
sudo apt-get install --no-install-recommends libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 \
  libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 libexpat1 libfontconfig1 \
  libfreetype6 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libwayland-server0 \
  libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2
```

On Debian 12 and Ubuntu 22.04, the same packages have names without `t64`:

```bash
sudo apt-get install --no-install-recommends libasound2 libatk-bridge2.0-0 libatk1.0-0 \
  libatspi2.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 libexpat1 libfontconfig1 \
  libfreetype6 libgbm1 libglib2.0-0 libnspr4 libnss3 libpango-1.0-0 libwayland-server0 \
  libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2
```

- Playwright's list for Ubuntu 22.04 also names `libwayland-client0`.
- `libgbm1` pulls in Mesa and LLVM, which the browser does not use. The
  [container image](../getting-started/container.md) installs `libgbm1` without them.
- Other distributions name the same libraries in their own way.

If the message names no library, the browser did not start for another reason
([`browser-launch`](problems.md#browser-launch)).

## Errors

Errors go to standard error; standard output carries only the PDF, or for `mcp` the protocol. No
error shows a stack trace. As text, an error names its code in parentheses, the place in the request
where it knows one, and a hint:

```text
pagestone: request.json is not a valid render request. (request-invalid)
  /report/sections/0/blocks: Is missing. (required) The blocks of the section, at most 1000.
See https://pagestone.dev/reference/problems/#request-invalid
```

With `--json`, the same error is one JSON object on one line:

```json
{
  "code": "request-invalid",
  "message": "request.json is not a valid render request.",
  "errors": [
    {
      "path": "/report/sections/0/blocks",
      "schemaPath": "report-1.json#/properties/sections/items/required",
      "code": "required",
      "message": "Is missing.",
      "hint": "The blocks of the section, at most 1000."
    }
  ],
  "docs": "https://pagestone.dev/reference/problems/#request-invalid"
}
```

| Field | What it is |
| --- | --- |
| `code` | what went wrong. Match on it, not on the message |
| `message` | the error in words |
| `hint` | what to do about it, when there is a hint |
| `path` | the place in the request as a JSON Pointer, such as `/data/0` or `/report/sections/1/blocks/0/sort` |
| `errors` | for `request-invalid`: every error validation found, as the [schemas page](schemas.md#errors) describes |
| `budget` | for `report-too-large`: the setting, its limit and what was counted ([limits](../concepts/limits.md#a-report-over-its-budget)) |
| `settings` | for `settings-invalid`: every wrong setting, each with its `source` (the variable, or the file and the key in it) and its `message`. For `report-broken` and `template-broken`: every problem of the broken reports and templates, its `source` the file and the place in it. As text, each is a line of its own |
| `step` | for `job-timeout`: the step that was running when the time ran out ([the time limit](../concepts/index.md#the-time-limit-of-a-render)) |
| `issues` | for `block-view`: every issue of a pivot's view: pivotkit's `code` and the issue's `path` in the request ([blocks](blocks.md#errors)). As text, each is a line of its own |
| `warnings` | for `render-warnings`: the warnings the render stopped on |
| `docs` | the code's entry on the [problems](problems.md) page, or for `browser-launch`, `browser-sandbox` and `browser-unsafe` the page of the fix, below the [branding](branding.md) setting `docsUrl`. As text, it is the last line, after `See`. Left out when docs links are off |

The codes of the engine pass through unchanged, and the [REST API](rest-api.md#answers) answers
with the same codes. The command line renders with the limits of the
[configuration](configuration.md), the same settings the server reads. The
[problems](problems.md) page lists every code, the command line's own among them, with its level,
what happened and what to do; `pagestone explain <code>` prints the same.

A render that prints with warnings writes each to standard error, after the PDF is written, and
exits with 0. `validate` writes them the same way, as text:

```text
pagestone: warning: The axis has no room for all 365 labels: one in every 4 prints. (chart-labels-skipped)
  at /report/sections/0/blocks/1/category
  Show fewer categories, such as weeks instead of days, or a line chart instead of bars.
  See https://pagestone.dev/reference/problems/#chart-labels-skipped
```

Problems of the operator's [own fonts](../concepts/fonts.md#your-own-fonts) come before the warnings, such as a
file that cannot be used or a family without a bold file. They print when the command succeeds, and change
no exit code:

```text
pagestone: warning: fonts.dir, Corporate-Bold.ttf: It is no TTF, OTF, WOFF or WOFF2 font.
```

With `--json`, a render writes both as one line, `{"warnings":[...],"settings":[...]}`: the warnings with
the fields of an error's item, and the fonts' problems with their `source` and `message`. A list without
an entry is left out.

`validate` says that a request is valid on standard output, after its warnings. As text, it writes
the line `request.json is a valid render request.` With `--json`, it writes the line the
[REST API](rest-api.md) answers: `{"valid":true}`, with the warnings in its `warnings` list when
there are any. On standard error are at most the line of
[the template's folder](#templates-of-your-own) and the one with the fonts' `settings`. A script can
read the result or go by the exit code alone.

With `--fail-on warning`, or the operator's `render.failOn` set to `warning`, a render or a check
with warnings fails with `render-warnings` and exit code 1, on standard error, also with `--json`.
A render then writes no PDF.

## Exit codes

Each code keeps its exit code; the [problems](problems.md) page names it in its table.

| Exit code | Meaning |
| --- | --- |
| 0 | Done: the PDF is written, or the request is valid. |
| 1 | The request or its data cannot be rendered as sent: it is not valid, or the engine refused it. |
| 2 | Wrong usage: an unknown command or option, a missing value, or a wrong setting. |
| 3 | A file cannot be read or written, or is refused: outside the root, too large, not a file. |
| 4 | The print browser cannot be installed or does not start, or the PDF engine, a template's worker or a diagram's page failed on its own. |
| 5 | An unexpected error: a bug, to be reported. |

## The display name

The help and the messages call the command line by its display name, except where a hint says
what to type (below): `pagestone` by default. An
operator sets another one in the environment variable `PAGESTONE_CLI_NAME`, or names every
interface at once with the [branding](branding.md) setting `name`. `PAGESTONE_CLI_NAME` wins, so
the command line can have a name of its own. From `PAGESTONE_CLI_NAME`, control characters are
removed, and the name is cut to 64 characters.

The command itself stays `pagestone`. An operator who wants another command name adds a symbolic
link. The display name never comes from the name the command was started under: a shell alias, a
wrapper script and the npm shim on Windows show the real script path there
([decision 0002](../decisions/0002-neutral-and-offline.md)).

Where the display name stands:

- in front of every message in text output, such as `Acme Reports: "print" is not a command.`
- in the `Usage:` line of each help and in its text

Where the command `pagestone` stays, because the display name may be no command at all:

- in a hint that says what to type, such as `Run "pagestone --help" for the commands.`,
  `pagestone install-browser` or `pagestone install-browser --check`
- in the help's line on `--help`: `Show this help, or a command's with "pagestone <command> --help".`

The messages of the engine, such as those of validation, do not name Pagestone
([decision 0005](../decisions/0005-messages-without-pagestone.md)).

The overview of the help ends with a `Docs:` line and the support line. Both come from the
[branding](branding.md) settings, and each can be switched off.
