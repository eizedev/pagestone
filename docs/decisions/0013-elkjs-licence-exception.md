---
title: The elkjs inside Mermaid's build is an exception to the permissive licence rule
description: Pagestone carries `elkjs`, which Mermaid's browser build holds, under EPL-2.0 with its licence and the address of its source; any other copyleft licence still needs a decision.
status: accepted
date: 2026-12-20
---

# 0013 The elkjs inside Mermaid's build is an exception to the permissive licence rule

Source: [#642](https://github.com/eizedev/pagestone/issues/642), built in
[#666](https://github.com/eizedev/pagestone/pull/666). Mermaid 13 does not hold `elkjs`, so nothing
needs this exception at present. [Record 0014](0014-permissive-licences-only.md) proposes to end it.

## Context and Problem Statement

[CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#dependencies)
asks that every library is permissive and free for companies. Pagestone carries Mermaid's browser
build, and that one file holds code of about 70 packages. One of them, `elkjs`, draws Mermaid's ELK
layout. It is offered under EPL-2.0 or GPL-3.0-or-later. Both are copyleft: free for companies, but
not permissive. EPL-2.0 is weak copyleft: whoever passes the compiled code on must carry its
licence and say where its source is.

## Considered Options

- Carry `elkjs` under EPL-2.0, with its licence text and the address of its source.
- Carry it under GPL-3.0-or-later.
- Leave the ELK layout out, with a build of Mermaid without `elkjs`.

## Decision Outcome

Chosen option: carry `elkjs` under EPL-2.0. Its obligations cover only `elkjs` itself, which
Pagestone carries unmodified inside Mermaid's build. GPL-3.0-or-later would reach further. A build
of Mermaid of our own would take a diagram layout from users, and it would add a build that
Pagestone has to maintain.

- `scripts/mermaid-licences.ts` writes the licence of `elkjs` and where its source is (the Java
  source of the Eclipse Layout Kernel at the same version) into
  `dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt`, which the package and the image carry.
- The exception covers `elkjs` inside Mermaid's build only. Any other copyleft licence still needs
  a maintainer's decision.

### Consequences

- Good: Mermaid's diagrams keep the ELK layout.
- Good: the licence file meets the notice and source duty of EPL-2.0 on every build.
- Bad: the licence rule in CONTRIBUTING.md has an exception that contributors need to know.
- Bad: the licence of `elkjs` is checked again with each Mermaid update. A changed licence needs a
  new decision.
