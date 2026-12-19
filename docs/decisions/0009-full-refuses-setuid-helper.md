---
title: The sandbox level full refuses the `setuid` helper whatever its filter
description: At the sandbox level full, Pagestone refuses a browser read to run with Chromium's `setuid` helper whatever its filter, because the helper means the browser lacks user namespaces.
status: accepted
date: 2026-12-19
---

# 0009 The sandbox level full refuses the `setuid` helper whatever its filter

Amends [0008](0008-sandbox-levels.md). Source:
[#524](https://github.com/eizedev/pagestone/issues/524).

## Context and Problem Statement

0008 says that `full` refuses a browser whose layers are read to lack user namespaces or the
filter, and that layers which cannot be read are not refused. Since
[#521](https://github.com/eizedev/pagestone/pull/521), Pagestone reads a value in between:
`setuid+unknown`, the `setuid` helper with a filter Pagestone cannot tell as Chromium's own
([which layers run](../concepts/printing.md#which-layers-run)). 0008's wording refuses it, since
the helper means the browser lacks user namespaces. A reader of 0008 cannot see that. The filter of
`setuid+unknown` is not proven, but the helper is read, and that alone means the browser lacks
user namespaces. So the value is not one of the layers that cannot be read.

## Considered Options

- Leave 0008 as it is: its rule already covers the value.
- Say in a record which layer values `full` refuses when the browser runs with the helper.

## Decision Outcome

Chosen option: say it. A rule that holds only for readers who know the code does not guard it.

- A browser read to run with the `setuid` helper lacks user namespaces, so `full` refuses it
  whatever its filter: the layer values `setuid`, `setuid+seccomp` and `setuid+unknown`.
- Layers that cannot be read at all (`unknown`) are still not refused at `full`: they print with
  the warning 0008 names.

### Consequences

- Good: the records, the code and printing.md agree on what `full` refuses.
- Bad: the rule for `full` is read across two records.
