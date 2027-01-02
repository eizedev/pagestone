---
title: Upgrading
description: What to change in your setup when a Pagestone release breaks something, release by release, what an npm update needs, and how to go back to the version before.
---

# Upgrading

This page says what to do when a release of Pagestone breaks your setup: each break, who is
affected and the steps, release by release. The [changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md)
marks each break **Breaking** and links its section here. [Versioning](versioning.md) says which
releases may break something.

A release that changes the description or the schema of an [MCP tool](reference/mcp.md#the-tools)
says so here too: MCP clients must reconnect to see it.

## After an npm update

A Pagestone release may print with a newer build of the print browser. After `npm update`, the
first `render` in a terminal asks whether to download it. Scripts, the renders of `pagestone mcp`
and the server download nothing unless `browser.autoInstall` is set; they fail with
`browser-missing` until the build is installed
([the print browser](reference/cli.md#the-print-browser)). Pagestone removes the older builds in
its own folder once the new one is installed. The container image brings the matching build with
each release.

## Go back after an update { #way-back }

Install the version you had before. Nothing needs converting back. [The files of jobs](reference/rest-api.md#jobs)
end with every restart, also with this one. [Uploaded reports](concepts/uploaded-reports.md) stay in `storage.dir`: a version
before 0.4 does not know them and leaves them alone, so they are there again after the next update.

An older version lacks the security fixes that came after it, which the
[changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md) lists. Go back to it only
where you trust everyone who can send it a request.

1. Keep a copy of the configuration file and the variables for the next update. Then take out what only the newer version
   knows. The older version does not start on it, with exit code 2, and its message names the setting.

    0.4 and every version before it stop on these from 0.5:

    - **A new setting in the file:** `design`, `fonts` and `templates.default`.
    - **The variable `PAGESTONE_TEMPLATES_DEFAULT`.** `PAGESTONE_DESIGN_FILE` and `PAGESTONE_FONTS_DIR` may
      stay: 0.4 logs a warning and prints in the neutral design.
    - **A `branding.logo` that is an SVG or broken.** Name a PNG or a JPEG.

    0.3 also stops on these from 0.4:

    - **A new setting in the file:** `storage`, `folders`, and all of `reports` but `dir`.
    - **A new `PAGESTONE_REPORTS_` variable:** all but `PAGESTONE_REPORTS_DIR`, such as
      `PAGESTONE_REPORTS_UPLOADS`. `PAGESTONE_STORAGE_DIR` and `PAGESTONE_FOLDERS_RELOAD_MS` may stay:
      0.3.0 starts with them, does not use them and logs a warning.
    - **A new [scope or set](reference/tokens.md#scopes)** in `auth.tokens` or `auth.issuers`: `user`,
      `manager` and each `reports:` scope. Write `render` for `user` and `manager`, and remove the
      `reports:` scopes. An empty list is fine: that token then opens nothing that needs a scope.
    - **The field `owner`** of a token.
    - **A broken template** in `templates.dir`. Correct it, or move it out.

    What callers send fails too where it is new: the name of an uploaded report or of one in an
    [area](concepts/reports.md#the-folder), such as `monitoring/sla-report`, `reportVersion`, and newer
    blocks or fields. For 0.3.0, put a report of an area directly into `reports.dir` and call it by the
    file's name.
2. Install the older version, here `0.4.1`:

    - **npm, installed globally.** The second command downloads the older version's print browser
      again if it uses another build, since the update removed that one:

        ```bash
        npm install --global pagestone@0.4.1
        pagestone install-browser
        ```

    - **npm as a service:** the commands of [its update](getting-started/service.md#update), with
      `pagestone@0.4.1` in place of `pagestone@latest`.
    - **MCP through `npx`:** write `pagestone@0.4.1` in place of `pagestone@0.5` in the
      [client's configuration](reference/mcp.md#over-stdio), and install that version's browser:

        ```bash
        npx -y pagestone@0.4.1 install-browser
        ```

    - **The container image:** [below](#container-way-back).

3. Restart what still runs the newer version: the server, and the AI client that started
   `pagestone mcp`.
4. Keep the older version until the fault is fixed: `latest` and the minor version, `0.5`, name the
   newer one again. Then report the fault as an [issue](https://github.com/eizedev/pagestone/issues).

### The container image { #container-way-back }

Each image brings its own browser. Choose the image by what the update was:

| The update was | Go back to |
| --- | --- |
| a weekly rebuild of the same version | the rebuild before it, `<version>-r<n>`, such as `0.4.0-r2` after a bad `0.4.0-r3`; before `r1`, the release itself, `0.4.0` |
| a new release | the last rebuild of the version before; `<version>` alone is the image as first released, without Debian's later fixes |

These tags never move. The [package page](https://github.com/eizedev/pagestone/pkgs/container/pagestone)
lists them, and `docker image ls --digests` the images still on the host.

Before you start the older image:

- Name every Compose file you started the server with, in the same order, and set the same variables.
  Without your own file, the server loses what it sets, such as sign-in.
- To check the signature first, use the [container page](getting-started/container.md)'s commands from
  `digest=` with the older tag, such as `0.4.1`, in place of `0.5`. They set `PAGESTONE_IMAGE`, so
  leave out its line below.

In the clone the container page makes, name the image and start it: here `0.4.1`, or its last rebuild
if the package page lists one. After a new release, first take the files of the version before. `--no-build` makes a wrong tag fail, instead of building the clone
under its name:

```bash
git fetch --depth 1 origin tag v0.4.1
git checkout v0.4.1
export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.4.1
docker compose --file docker/compose.yaml up --no-build --detach --wait --wait-timeout 120
```

A host [without user namespaces](getting-started/host.md#a-host-without-user-namespaces) needs its
second file. There, the last command is:

```bash
docker compose --file docker/compose.yaml --file docker/compose.setuid.yaml up --no-build --detach --wait --wait-timeout 120
```

If such a host runs the `docker run` line instead, set `PAGESTONE_IMAGE` to the older tag as above, stop
the container and run the line again.

## Releases

### From 0.4 to 0.5 { #from-0-4 }

Requests and reports of 0.4 go on working. Without the new settings, two things print differently:

- **A [key figure](reference/blocks.md#key-figure) with a target:** the target, a check or a cross, and the
  deviation stand below the value. The green and the red of the default design are darker, and the deviation
  prints in them. A design with a dark page that sets no `color.status.ok` and `color.status.critical` needs
  both now, in light values, or the deviation is hard to read.
- **Bars with [`labels`](concepts/line-bar-charts.md#values):** when a value has no room, the others now
  print, with the warning `chart-values-skipped`. A render that fails on warnings (`failOn`) fails for such a
  chart.

A broken [`branding.logo`](reference/branding.md#the-logo) no longer stops the start. `render` and
`validate` fail only for a report with a cover that has no logo of its own. Whoever relied on the start to
find a broken logo now watches the server's log for the event `logo_broken`.

#### Take 0.5 { #take-0-5 }

An image or a package pinned to `0.4`, as the pages of 0.4 showed it, never becomes 0.5, and 0.4 gets
no more fixes. So change the pin:

- **npm, installed globally:** run `npm install --global pagestone@0.5`, then
  `pagestone install-browser`. Restart what still runs 0.4: a `pagestone-server` you started, and an
  AI client that started `pagestone mcp`.
- **npm as a service:** the commands of [its update](getting-started/service.md#update).
- **MCP through `npx`:** write `pagestone@0.5` in place of `pagestone@0.4` in the
  [client's configuration](reference/mcp.md#over-stdio), run
  `npx -y pagestone@0.5 install-browser`, and restart the client.
- **The container image from the Compose file:** in the clone, run
  `git fetch --depth 1 origin tag v0.5.0` and `git checkout v0.5.0`. Then run both blocks of the
  [container page](getting-started/container.md#container-image) again, from `digest=`.
- **The container image from the Compose file without a clone**, as
  [Try it](getting-started/index.md#try-it) sets it up: in its folder, `pagestone-try`, run the
  lines of the tab "Docker Compose" again, from the first `curl`.
- **The container image from a `docker run` line:** write `:0.5` in place of `:0.4`, and fetch the
  `seccomp.json` of `v0.5.0` if the line names one.
- **Kubernetes:** the steps of [its update](getting-started/kubernetes.md#update).

#### Some Liquid filters and loops print something else { #template-filters }

Templates run on a newer LiquidJS, which follows Ruby Liquid more closely. The built-in templates print
as before. A template of your own gets no error, but it prints something else when it does one of these:

| The template | Before | Now |
| --- | --- | --- |
| calculates with a text that starts with a number, such as `3px` or `3,5` | 0 | 3 |
| calculates with a text such as `1e3` | 1000 | 1 |
| calculates with a text such as `.5` | 0.5 | 0 |
| uses `replace` with an empty search text, such as `-` into `ab` | `a-b` | `-a-b-` |
| has several loops with `offset:continue` | a later loop can start at the same place again | each goes on where the one before ended |
| uses `uniq` or `compact` with a property | the property is ignored | it counts |
| uses `round` with a fraction of digits, such as 2.7 | does not round to 2 digits | rounds to 2 digits |
| keeps entries with `where_exp` by a bare value, such as `"item.total"` | only `true` keeps an entry | every value but `false` and `nil` keeps it, also 0 and an empty text |
| drops entries with `reject_exp` by a bare value | an entry with `nil` is dropped | it is kept |
| looks for an entry with `find_exp`, `find_index_exp` or `has_exp` by a bare value that is 0 or an empty text | not found | found |
| counts a text with emojis with `size`, as a filter or as `.size` | an emoji counts as 2 or more | most count as 1 |
| formats a time with `date` in a fixed time zone, on a server whose own zone has clock changes | some hours around the change print an hour off | other hours do, and for some zones more of them |

Who is affected: people with templates of their own in `templates.dir`. Numbers such as `12` and `1.5` in a
text count as before.

What to do: print a report with each of your templates before the update and again after it, and compare
them. If one differs, search the template for the filters above, for `.size`, for `offset:continue` and for
filters that calculate, such as `plus` and `times`:

- **Numbers:** send them as JSON numbers, or in a text as `0.5` and `1000`.
- **Bare values:** write the comparison, such as `"item.active == true"`. Comparisons work as before.
- **Times:** run Pagestone with the environment variable `TZ=UTC`, on the server and the command line.
  Then `date` prints a time right in every time zone you name. This also changes what `date` prints
  without a time zone, and how it reads a time without an offset. So name the zone in the template, and
  send times with `Z` or an offset, such as `2026-07-01T12:00:00Z`.

### From 0.3 to 0.4 { #from-0-3 }

Requests and reports of 0.3 go on working, except where a section below says so. Uploads stay off until
you switch them on.

#### Take 0.4 { #take-0-4 }

From 0.3, go straight to the newest version: the steps of [Take 0.5](#take-0-5), with `0.3` where they say
`0.4`. Then read the sections below and those [from 0.4 to 0.5](#from-0-4).

#### MCP takes one message per request { #mcp-one-message }

`POST /mcp` takes one JSON-RPC message per request. An array of them, which only the MCP revision 2025-03-26
knew, gets 400 with a JSON-RPC error, and none of them runs.

Who is affected: people with an MCP client of their own that sends arrays.

What to do: send each message in a request of its own. Clients made with an MCP SDK
do so already, unless they were told to send arrays.

#### A broken template no longer stops the start { #broken-template }

One [broken template](reference/templates.md#a-broken-template) in `templates.dir` stopped the server
and the command line with exit code 2. Now they start without it, and only a request that uses it
fails, with [`template-broken`](reference/problems.md#template-broken). Files and folders in
`templates.dir` that are no template are left out.

Who is affected: people who relied on the failed start to find a broken template, such as in a
deployment.

What to do: run `pagestone reports` with the server's settings before you start the server. It ends with exit
code 1 and names every broken template and report. Or watch the server's log for the event
`template_broken`.

#### A folder in `reports.dir` is an area { #report-areas }

The server ignored folders in [`reports.dir`](concepts/reports.md#the-folder). Now each is an area, and a
`.json` file in it is a report, such as `monitoring/sla-report`.

Who is affected: people who keep `.json` files in such a folder that callers must not see, such as
drafts or old versions. The [list](concepts/reports.md#the-list) shows them, and everyone who may render
may print them.

What to do: move these files out of `reports.dir`, or give their folder a name that starts with a dot.

#### No report is named `versions` { #versions-reserved }

The name `versions` is reserved. A file `versions.json` in [`reports.dir`](concepts/reports.md#the-folder)
is a [broken report](concepts/reports.md#a-broken-report) now, and the log names it.

Who is affected: people whose report on the server has this name.

What to do: rename the file, and use the new name in the requests.

#### MCP clients reconnect { #mcp-uploads }

`render_report`, `validate_report` and `start_job` take a request with the new field `reportVersion`, and
`get_schema` returns it. A server that takes [uploaded reports](concepts/uploaded-reports.md) also has
[more tools](reference/mcp.md#uploaded-reports), and describes `list_reports` and `get_schema` anew.

Who is affected: people who use the MCP tools.

What to do: reconnect the client, or restart it.

#### A changed file counts without a restart { #changes-count }

The server read `templates.dir` and `reports.dir` only when it started. Now it takes changes over
[while it runs](concepts/folders.md).

Who is affected: people who change files in these folders and expect them to count from the next restart.

What to do: prepare changes in another folder and copy them in when they are to count. Or switch the
looks off with [`folders.reloadMs`](reference/configuration.md#the-folders) set to `0`.

### From 0.2 to 0.3 { #from-0-2 }

[Upgrading from 0.2 to 0.3](upgrading-0-2.md) has its breaks and their steps. From 0.2 to a later
release, read both pages.

### From 0.1 to 0.2 { #from-0-1 }

[Upgrading from 0.1 to 0.2](upgrading-0-1.md) has its breaks and their steps. From 0.1 to a later
release, read that page, then [the one from 0.2 to 0.3](upgrading-0-2.md) and this one.
