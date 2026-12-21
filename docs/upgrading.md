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

Install the version you had before. Nothing needs converting back: the server keeps only its jobs,
and [their files](reference/rest-api.md#jobs) end with every restart, also with this one.

1. Take settings out of the configuration that only the newer version has. The older one refuses a
   setting it does not know with `settings-invalid`, names it, and does not start.
2. Install the older version, here `0.1.0`:

    - **npm, installed globally.** The second command downloads the older version's print browser
      again if it uses another build, since the update removed that one:

        ```bash
        npm install --global pagestone@0.1.0
        pagestone install-browser
        ```

    - **npm as a service:** the commands of [its update](getting-started/service.md#update), with
      `pagestone@0.1.0` in place of `pagestone@latest`.
    - **The container image:** in the clone the [container page](getting-started/container.md)
      makes, take the release's files, name the image by its version, and start it with the
      settings and Compose files you use. It brings its own browser. The page also says how to
      check the image's signature:

        ```bash
        git fetch --depth 1 origin tag v0.1.0
        git checkout v0.1.0
        export PAGESTONE_REPORTS=../examples
        export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone:0.1.0
        docker compose --file docker/compose.yaml up --detach --wait --wait-timeout 120
        ```

        A tag with a full version never moves. To go back to a weekly rebuild instead, name it as
        `<version>-r<n>`, or by its digest: `docker image ls --digests` lists the images still on
        the host.

3. Keep that version until the fault is fixed: `latest` and the tag of the minor version, `0.1`,
   name the newer one again. Then report the fault as an
   [issue](https://github.com/eizedev/pagestone/issues).

## Releases

No release has a breaking change yet.
