---
title: Mermaid's build holds permissive code only, and the exception for elkjs ends
description: With Mermaid 13, no part of the browser build Pagestone carries is under a copyleft licence, so the permissive licence rule needs no exception.
status: proposed
date: 2026-12-26
---

# 0014 Mermaid's build holds permissive code only, and the exception for elkjs ends

Source: [#513](https://github.com/eizedev/pagestone/issues/513). Proposes to supersede
[0013](0013-elkjs-licence-exception.md), which holds until this record is accepted.

## Context and Problem Statement

[Record 0013](0013-elkjs-licence-exception.md) allowed `elkjs` under EPL-2.0, because Mermaid 12's
browser build held it. Mermaid 13 draws without it. Its build holds Mermaid's own packages, all
under the MIT licence, and parts taken over from other projects under permissive licences, which its
notices name.

## Considered Options

- End the exception, now that Mermaid 13 does not need it.
- Keep it, in case a later Mermaid build holds `elkjs` again.

## Decision Outcome

Proposed option: end the exception. The rule in
[CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#dependencies)
would hold for every dependency again, those inside a carried build too.

- `scripts/mermaid-licences.ts` writes the licence and the notices of each package in Mermaid's
  build into `dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt`. A package without a licence stops the
  build, and a test fails on a licence that is not permissive.

### Consequences

- Good: contributors need to know no exception.
- Good: the list of licences comes from the installed packages, with no texts kept by hand.
- Bad: a later build of Mermaid that holds `elkjs` again would need a new decision.
