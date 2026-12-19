---
title: Pagestone installs the print browser of an npm install with a command of its own
description: An npm install of Pagestone downloads no browser, and the command install-browser fetches the print browser once, in the Playwright version Pagestone pins, instead of an npx line.
status: accepted
date: 2026-12-17
---

# 0006 Pagestone installs the print browser of an npm install with a command of its own

Amends [0002](0002-neutral-and-offline.md). Source: [#118](https://github.com/eizedev/pagestone/issues/118),
raised by [#115](https://github.com/eizedev/pagestone/issues/115), which built the command. Amended
by [0007](0007-browser-consent.md).

## Context and Problem Statement

0002 says that an npm install downloads no browser, and names
`npx playwright-core install chromium-headless-shell` as the way to fetch Chromium once. Pagestone
now has a command of its own for this job, `pagestone install-browser`. Two instructions for one job
drift apart, and npx can resolve a Playwright version other than the one Pagestone pins, when that
version is not installed next to it.

## Considered Options

- Keep the npx line as the instruction, beside the command.
- Name `pagestone install-browser` as the one way to install the print browser of an npm install.

## Decision Outcome

Chosen option: `pagestone install-browser`, described on the
[command line page](../reference/cli.md#the-print-browser).

- An npm install still downloads no browser. `pagestone install-browser` fetches Chromium once,
  when an operator runs it. It starts the installer of the Playwright version Pagestone pins, never
  through npx, and can list its plan (`--dry-run`) or check the installed browser (`--check`).
- This replaces the npx line in 0002's "Offline" list. Everything else in 0002 stays: sites without
  internet access use the container image, which brings Chromium.

### Consequences

- Good: operators and contributors follow one instruction, which always installs the browser that
  the pinned Playwright version starts.
- Bad: the command exists only once Pagestone is installed. Contributors run it from a checkout as
  `node src/cli/bin.ts install-browser`.
