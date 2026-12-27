---
title: The licence rule has no exception for elkjs any more
description: Mermaid 13's browser build holds no `elkjs`, so the exception for its copyleft licence ends and every library Pagestone adds is permissive again.
status: accepted
date: 2026-12-27
---

# 0014 The licence rule has no exception for elkjs any more

Source: [#787](https://github.com/eizedev/pagestone/issues/787). Supersedes
[0013](0013-elkjs-licence-exception.md).

## Context and Problem Statement

Record 0013 allowed one copyleft library: `elkjs` under EPL-2.0, inside the browser build of
Mermaid 12. Since 0.2.0 Pagestone carries Mermaid 13. Its browser build holds no `elkjs`, and the
packages it does hold are under the MIT licence. Someone who checks the licences would still list a
copyleft package that is not there.

## Considered Options

- End the exception.
- Keep it, in case a later Mermaid brings `elkjs` back.

## Decision Outcome

Chosen option: end the exception, because nothing uses it. The licence rule in
[CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#dependencies)
holds for every library again. If a later Mermaid brings `elkjs` back, that needs a new decision, as
any other copyleft licence does.

### Consequences

- Good: the licence rule has no exception that contributors need to know.
- Good: the licences the package and the image carry with Mermaid are all permissive.
- Bad: diagrams have no ELK layout. One that asks for it prints with
  [Mermaid's usual layout](../concepts/diagrams.md#what-a-diagram-can-and-cannot-do).
- Bad: each Mermaid update needs a look at the licences in its build, as before.
