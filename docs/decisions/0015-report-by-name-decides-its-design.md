---
title: A report on the server decides its design and its checks
description: A caller that names a report on the server sends only its values and data; the template, tokens, locale and data checks come from the report's description, and everyone who may render may use every report.
status: accepted
date: 2026-12-29
---

# 0015 A report on the server decides its design and its checks

Source: [#778](https://github.com/eizedev/pagestone/issues/778). Amended by
[0020](0020-template-holds-the-look.md): a request may choose the template, and no report holds tokens.

## Context and Problem Statement

An operator can keep the description of a report on the server, and a caller names it in place of the
whole report. What may such a caller still change?

## Considered Options

- A caller may replace any part, such as the template or the locale.
- A caller sends only values, data with how it is written, and a stricter `failOn`.

## Decision Outcome

Chosen option: only values, data and `failOn`. The same report then looks the same for everyone, and no
caller can switch off a check of the data. The request fails with `report-field-fixed` when it sends
anything else.

Everyone who may render sees and uses every report. Rights per report belong to
[#799](https://github.com/eizedev/pagestone/issues/799), which adds owners.
[Decision 0017](0017-uploaded-reports.md) limits who sees an uploaded report.

A broken description never stops the server: one wrong file must not take every other report with it.
Only requests that name the report fail, with `report-broken` and what is wrong in the file, and the
log names each problem at the start. A folder that cannot be read is a wrong setting and stops the
start.

### Consequences

- Good: an operator changes a design in one place, and it holds for all callers from the next start. Since
  [#793](https://github.com/eizedev/pagestone/issues/793), a running server takes the change over.
- Good: a program or an AI client needs to know no layout.
- Bad: a broken report is noticed only by who reads the log, checks the folder or asks for the report.
- Bad: a report in two languages is two descriptions.
- Bad: nothing in a description is secret from someone who may render.
