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

    0.5 knows no template without a `template.json`, and takes the company's look from two settings. So where
    `templates.default` names a template of a design and a logo, take it out, and set `design.file` and
    `branding.logo` to the two files in its folder. The files need no change. Send no `template` with the name of a
    report, which 0.5 refuses, and no template as content: its `design` goes back to the field `tokens`, as it is, and its
    `extends` becomes the `template`.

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
2. Install the older version, here `0.5.0`:

    - **npm, installed globally.** The second command downloads the older version's print browser
      again if it uses another build, since the update removed that one:

        ```bash
        npm install --global pagestone@0.5.0
        pagestone install-browser
        ```

    - **npm as a service:** the commands of [its update](getting-started/service.md#update), with
      `pagestone@0.5.0` in place of `pagestone@latest`.
    - **MCP through `npx`:** write `pagestone@0.5.0` in place of `pagestone@0.6` in the
      [client's configuration](reference/mcp.md#over-stdio), and install that version's browser:

        ```bash
        npx -y pagestone@0.5.0 install-browser
        ```

    - **The container image:** [below](#container-way-back).

3. Restart what still runs the newer version: the server, and the AI client that started
   `pagestone mcp`.
4. Keep the older version until the fault is fixed: `latest` and the minor version, `0.6`, name the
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
  `digest=` with the older tag, such as `0.5.0`, in place of `0.6`. They set `PAGESTONE_IMAGE`, so
  leave out its line below.

In the clone the container page makes, name the image and start it: here `0.5.0`, or its last rebuild
if the package page lists one. After a new release, first take the files of the version before. `--no-build` makes a wrong tag fail, instead of building the clone
under its name:

```bash
git fetch --depth 1 origin tag v0.5.0
git checkout v0.5.0
export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.5.0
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

### From 0.5 to 0.6 { #from-0-5 }

The whole look of a report now comes from a [template](concepts/templates.md): its colours and
fonts, the logo and the layout. Three other places are gone: the settings `design.file` and `branding.logo`, and the
field `tokens` of a request and of a report on the server. Nothing prints in other colours unnoticed: each of them
is refused, with a message that says what to do.

Who is affected: people who set one of the two settings, send `tokens`, or keep them in a report on the server.
Everyone else has nothing to change, but should read [what else is different](#default-template-refuses). Prepare the
templates as the sections below say, then change the settings and the version in one go.

#### Take 0.6 { #take-0-6 }

An image or a package pinned to `0.5`, as the pages of 0.5 showed it, never becomes 0.6, and 0.5 gets
no more fixes. So change the pin:

- **npm, installed globally:** run `npm install --global pagestone@0.6`, then
  `pagestone install-browser`. Restart what still runs 0.5: a `pagestone-server` you started, and an
  AI client that started `pagestone mcp`.
- **npm as a service:** the commands of [its update](getting-started/service.md#update).
- **MCP through `npx`:** write `pagestone@0.6` in place of `pagestone@0.5` in the
  [client's configuration](reference/mcp.md#over-stdio), run
  `npx -y pagestone@0.6 install-browser`, and restart the client.
- **The container image from the Compose file:** in the clone, run
  `git fetch --depth 1 origin tag v0.6.0` and `git checkout v0.6.0`. Then run both blocks of the
  [container page](getting-started/container.md#container-image) again, from `digest=`.
- **The container image from the Compose file without a clone**, as
  [Try it](getting-started/index.md#try-it) sets it up: in its folder, `pagestone-try`, run the
  lines of the tab "Docker Compose" again, from the first `curl`.
- **The container image from a `docker run` line:** write `:0.6` in place of `:0.5`, and fetch the
  `seccomp.json` of `v0.6.0` if the line names one.
- **Kubernetes:** the steps of [its update](getting-started/kubernetes.md#update).

#### The look of every report: `design.file` and `branding.logo` { #the-look-of-every-report }

With one of these settings, or its variable `PAGESTONE_DESIGN_FILE` or `PAGESTONE_BRANDING_LOGO`, the server and every
command stop with exit code 2. The two files become a template. They need no change, and every report prints as before:

1. Choose the folder for your templates: the one `templates.dir` names already, or a new one, here `templates`.
2. Copy the files into a new template, here `company`. Is there a folder `templates/company` already? Then take another
   name, here and in the next steps, so that nothing in it is overwritten. The logo keeps its type: `logo.svg`, `logo.png` or `logo.jpg`.

    ```bash
    mkdir -p templates/company
    cp design.json templates/company/design.json
    cp logo.svg templates/company/logo.svg
    ```

3. Take the old settings out and set these, here as variables:

    ```bash
    export PAGESTONE_TEMPLATES_DIR="$PWD/templates"
    export PAGESTONE_TEMPLATES_DEFAULT=company
    ```

    In the configuration file, it is `"templates": { "dir": "templates", "default": "company" }` in place of
    `design` and the `logo` of `branding`. In a container, mount the folder of the templates.

4. Did `templates.default` name a template already, such as `quarterly`? Then that one still gives the layout. Add
   `company/template.json` with `{ "extends": "quarterly" }`, and set `templates.default` to `company`.

Then `pagestone validate` with any request says whether all is well.

One thing is stricter: a design with text below 7 pt now warns on each report with
[`text-too-small`](reference/problems.md#text-too-small), which fails a render that fails on warnings (`failOn`).

#### `tokens` in requests and reports { #tokens-in-requests-and-reports }

A request with `tokens` fails with `request-invalid`. Move their value, as it is, to `template.design`:

| 0.5 | 0.6 |
| --- | --- |
| `"tokens": { ... }` | `"template": { "design": { ... } }` |
| `"tokens": { ... }, "template": "sla"` | `"template": { "extends": "sla", "design": { ... } }` |

Nothing has to lie on the server for that ([a look for one print](concepts/templates.md#a-look-for-one-print)), and a request without
a template keeps the operator's default one, as before.

One thing is stricter. `tokens` that named a font first that is neither Inter, JetBrains Mono nor one of `fonts.dir`
printed in the next font, with a warning. Now that is [an error](concepts/fonts.md#a-font-without-a-file). Start the
list with another font, or ask the operator to add the font's files.

A [report on the server](concepts/reports.md) that holds
them is [broken](concepts/reports.md#a-broken-report), in `reports.dir` and [uploaded](concepts/uploaded-reports.md)
alike: it does not print until it is corrected. A report names its template and holds none, so its `tokens` become a
template on the server:

1. Put the value of `tokens`, as it is, into the file `design.json` of a new folder in `templates.dir`, such as
   `solar/design.json`.
2. Did the report also name a `template`, such as `sla`? Add `solar/template.json` with
   `{ "extends": "sla" }`, so that it keeps that layout. If it named none, and `templates.default` names a template with a layout of its own,
   extend that one.
3. Do the `tokens` name a font first that no file has? Correct it as for a request.
4. Take `tokens` out, and write `"template": "solar"`.

Reports with the same colours share one template. Who may not write into `templates.dir`, such as a person who uploads
reports, asks the operator for the template. You can put the templates there before the
update: 0.5 does not use them, though its log calls one with a `template.json` broken, and every other template goes on
working. An uploaded report prints again once its owner
[uploads](concepts/uploaded-reports.md) it without `tokens`.

`pagestone reports` names every report of `reports.dir` that still holds them. For uploaded ones, look for
`report_broken` in the server's log after the start.

#### A default template without which nothing prints { #default-template-refuses }

The look of the [default template](reference/templates.md#the-default-template) now lies under that of every other
template. So where `templates.default` names one of your own, a broken or missing one refuses every print, not only a
request that names no template.

Who is affected: people who set `templates.default`.

What to do: run `pagestone templates` after the update, and correct what it names. Requests that name another template,
such as `invoice`, print as before, since a template of 0.5 has no design. Once you add a design or a logo to
yours, they print in that look too.

#### A broken template starts without its last good state { #last-good-state }

With `storage.dir`, a template that is broken when the server starts prints [as it last did](concepts/folders.md#a-broken-file).
0.6 keeps a template in another form and does not use what 0.5 kept. So a template that is broken at the
update no longer prints, and as the default one it stops every print.

Who is affected: people who set `storage.dir` and have a broken template in `templates.dir`.

What to do: check the folder of each template with 0.6 before the update, here with npm or with Docker, and correct what
it names. Do it in a terminal where none of the settings that are gone is set, nor `PAGESTONE_CONFIG` with a file that
holds one. Does a template name a font of yours? Then set `PAGESTONE_FONTS_DIR`, in Docker with
`-v "$PWD/fonts:/fonts:ro" -e PAGESTONE_FONTS_DIR=/fonts` before the name of the image:

```bash
npx -y pagestone@0.6 template check templates/quarterly
docker run --rm --network none -v "$PWD/templates:/templates:ro" \
  --entrypoint pagestone ghcr.io/eizedev/pagestone:0.6 template check /templates/quarterly
```

#### Codes and log events { #codes-and-events }

Who is affected: people whose program, alert or AI client reads one of these. What to do: look for the new name.

- The problem codes `design-broken`, `branding-invalid` and `branding-unreadable` are gone. `template-broken` takes
  their place.
- The warning `text-font-unavailable` is gone. A design that names a font no file has makes its template broken.
- The log's events `design_broken` and `logo_broken` are gone. `template_broken` takes their place.
- [`list_templates`](reference/mcp.md#the-tools) is a new MCP tool, and the schema of `render_report` changed: MCP clients must
  reconnect.

#### Also different { #also-different }

- **Callers may choose the template of a report on the server.** A request that names such a report may now also name a
  `template`, which wins over the report's. 0.5 refused that. So a caller can print your report in the look of any
  template on offer.

### Earlier releases { #earlier }

Each step has a page of its own. Read those from your version on, the oldest first, then the sections above:

- <span id="from-0-1"></span><span id="take-0-2"></span><span id="diagrams-are-drawn-with-mermaid-13"></span><span id="text-limits"></span><span id="refused-inputs"></span><span id="stalled-answers"></span><span id="a-wide-table-warns-with-table-split"></span>[From 0.1 to 0.2](upgrading-0-1.md)
- <span id="from-0-2"></span><span id="take-0-3"></span><span id="mcp-clients-reconnect"></span><span id="numbers-in-pivots-follow-the-language"></span><span id="custom-sort"></span>[From 0.2 to 0.3](upgrading-0-2.md)
- <span id="from-0-3"></span><span id="take-0-4"></span><span id="mcp-one-message"></span><span id="broken-template"></span><span id="report-areas"></span><span id="versions-reserved"></span><span id="mcp-uploads"></span><span id="changes-count"></span>[From 0.3 to 0.4](upgrading-0-3.md)
- <span id="from-0-4"></span><span id="take-0-5"></span><span id="template-filters"></span>[From 0.4 to 0.5](upgrading-0-4.md)
