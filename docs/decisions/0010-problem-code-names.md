---
title: Each problem code names its subject first, and carries one exit code and one status
description: Every problem code has at least two words and starts with what it is about, the engine's codes with their area or block, and the catalogue of codes gives each code the one exit code and HTTP status the programs answer with.
status: accepted
date: 2026-12-20
---

# 0010 Each problem code names its subject first, and carries one exit code and one status

Amends [0008](0008-sandbox-levels.md), which names the code `sandbox`, now `browser-sandbox`.
Source: [#548](https://github.com/eizedev/pagestone/issues/548) and
[#549](https://github.com/eizedev/pagestone/issues/549).

## Context and Problem Statement

The problem codes are interface: a renamed code, or a code with another exit code or status, is a
breaking change ([versioning](../versioning.md)). They freeze with 0.1.0. Before that, 24 codes
were single words, such as `value` beside `block-value` and `chart-value`, and `too-large` beside
`request-too-large`. Each code's exit code and status were computed from the error's cause, so no
page and no command could show the contract that versioning promises.

## Considered Options

- Keep the single words and explain them on the problems page.
- Give every code its subject as the first word, and keep each code's exit code and status in the
  catalogue of codes.

## Decision Outcome

Chosen option: the subject first, and the answer in the catalogue. A code that reads alone in a log
line or a Problem Details answer must not need its area to be understood.

- A code has at least two words, in lower case with dashes.
- The engine's codes start with their area or block. The data readers' codes start with `data-`,
  the templates' with `template-`. Blocks and their warnings start with `block-`, `chart-`, `text-`
  or `diagram-`, or the chart's name (`pie-`, `gauge-`, `columns-`). The print engine's start with
  `browser-`, `print-` or `pdf-`, by the step that failed.
- The codes of the request, the server and the command line name their subject (`job-`, `webhook-`,
  `file-`, `sign-in-`) or what is wrong with it (`locale-invalid`, `usage-error`, `not-found`). These
  areas say which program answers, not what a code is about, so they have no prefix of their own.
- Each code's entry in `src/engine/codes/` holds its exit code on the command line and the HTTP
  status of its REST answer. A warning has neither, and so has a code only an MCP tool answers
  with. The server and the command line read them there; the problems page and
  `pagestone explain` show them. An engine code answers by its level:
  critical exits with 1 and answers 422, a fault exits with 4 and answers 503. So a changed level is
  a breaking change too.
- `test/engine/codes.test.ts` checks the words, the prefixes and the answers by level. The
  problems page is generated from the catalogue, and a test keeps it equal, so a changed exit code
  or status shows in the page's diff.

### Consequences

- Good: a code is readable on its own, and a developer reads its exit code and status on the
  problems page or from `pagestone explain --json`.
- Good: the server and the command line cannot answer a code in two ways.
- Bad: codes are longer, and the server's and the command line's codes follow a looser rule than
  the engine's.
