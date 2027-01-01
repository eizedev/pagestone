---
title: The operator's fonts come as files and are read by Pagestone itself
description: A folder of font files, found by the family each file names; a small reader of our own takes the widths from them, so every label and column is measured in the font that prints, and only the operator brings fonts.
status: accepted
date: 2027-01-02
---

# 0019 The operator's fonts come as files and are read by Pagestone itself

Source: [#316](https://github.com/eizedev/pagestone/issues/316).

## Context and Problem Statement

A company's report has to print in the company's font. Pagestone sizes table columns and chart labels
before Chromium prints them, so it has to know how wide each character of that font is. Where do the
fonts come from, and what reads them?

## Considered Options

Where they come from:

- The fonts installed on the machine.
- A folder of files that the operator names.
- Files in a request or in a template's folder too.

What reads the widths:

- Chromium measures each text before the print.
- A font package from npm.
- A small reader of our own.

## Decision Outcome

Chosen option: a folder of files, `fonts.dir`. A font of the machine prints differently on the next one.
Files from a request would let a caller feed Chromium's font code, and the right to embed a font is the
operator's to hold.

Chosen option: a reader of our own, in `src/engine/fonts/`. It reads the names, the weight, the list of
characters and their widths, from TTF, OTF, WOFF and WOFF2. Node.js itself unpacks all four, so
it needs no package. It never touches the outlines: Chromium checks those itself. Measuring in Chromium
would take a round trip for each label, while ECharts asks for widths synchronously.

A variable font is refused. Its widths change with the weight, so it would need far more of the format.

### Consequences

- Good: a report looks the same on every machine, and nothing overlaps in a wide font.
- Good: no new dependency, and the bundled fonts' widths come from the same reader.
- Bad: kerning and ligatures do not count, as with the bundled fonts.
- Bad: who has only a variable font has to make static files from it.
- Bad: each diagram carries its own copy of the font, so a file over 1 MiB is left out there, and so is
  a family whose copies in one report are over 8 MiB together.
