---
title: The print browser downloads only with consent, into a folder of its own
description: An npm install of Pagestone installs a missing print browser only after a yes in the terminal or with the operator's setting browser.autoInstall, never from a request, and keeps it in a folder of its own, where it removes the builds no installed version uses.
status: accepted
date: 2026-12-19
---

# 0007 The print browser downloads only with consent, into a folder of its own

Amends [0006](0006-install-browser.md), the offline part of [0002](0002-neutral-and-offline.md),
and [0005](0005-messages-without-pagestone.md) for the browser folder's name.
Source: the pull request that builds it, on the print browser of an npm install.

## Context and Problem Statement

0006 makes `pagestone install-browser` the one way to install the print browser of an npm install.
Each Pagestone release pins a Playwright version, and each Playwright version names its own build
of Chrome Headless Shell. After `npm update`, the new build was missing. Nothing said so until the
next render failed with the code `launch`, and its message did not tell a missing browser from an
outdated one. The command also installed into Playwright's shared folder with
`--no-remove`, so the old builds stayed there for good, and Pagestone could not clean up without
touching other tools' browsers.

## Considered Options

- Keep 0006: the operator runs `install-browser` after every update, and the error says so.
- Download the browser at `npm install`, in a postinstall script.
- Use a Chrome that is installed on the system.
- Install with consent: a render asks in a terminal, an operator's setting installs without asking,
  and Pagestone keeps its browsers in a folder of its own.

## Decision Outcome

Chosen option: install with consent, in a folder of its own. A postinstall download runs before
anyone agreed to it, and the repository's `.npmrc` and many sites run no install scripts. A system
Chrome is a build Pagestone has not tested, and its version changes beneath it.

- A download happens only after consent: a yes in the terminal, or the setting
  `browser.autoInstall` an operator set (`PAGESTONE_BROWSER_AUTO_INSTALL`, or `--auto-install`
  for one command). `pagestone install-browser` stays, for sites that install from a mirror.
- In a terminal, `render` asks once, naming the size and the download host, and on yes installs
  and goes on with the same render. Without a terminal and without the setting, it downloads
  nothing and fails with the code `browser-missing`, which tells a missing build from an outdated
  one and lists the ways to install it.
- With the setting, the command line installs at its first render, the server at its start, before
  it reports ready. Nothing ever downloads from a request.
- Pagestone keeps its browsers in its own folder, `pagestone/browsers` in the system's cache
  folder, unless `PLAYWRIGHT_BROWSERS_PATH` names another one. After an install it removes only
  the builds in its own folder that no installed Pagestone uses; a folder the operator named it
  leaves as it is. The folder's name is fixed, like the command, so messages that name the folder
  show `pagestone` under any branding too, an exception to 0005.
- The container image brings its browser and stays as it is. Sites without internet access still
  use the image or `install-browser` with a mirror.

This replaces two statements: "An npm install downloads no browser" in 0002's "Offline" list, and
0006's "fetches Chromium once, when an operator runs it". `npm install` itself still downloads
nothing, and any later download needs consent. Everything else in 0002 and 0006 stays.

### Consequences

- Good: after an update, the first render in a terminal offers the new build, and a script or a
  server gets a message that says what is missing and how to fix it.
- Good: old builds no longer pile up, and other tools' browsers are never touched.
- Bad: a browser installed into Playwright's shared folder by an earlier version is not found any
  more. It is downloaded once more into Pagestone's folder, and the old copy stays until someone
  removes it.
- Bad: the size in the question is a measured range, not the exact size of the build.
