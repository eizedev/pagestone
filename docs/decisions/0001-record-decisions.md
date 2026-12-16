---
title: Record decisions as decision records
description: Pagestone records lasting decisions as numbered MADR records in docs/decisions, and this record defines their format.
status: accepted
date: 2026-12-16
---

# 0001 Record decisions as decision records

Source: [#1](https://github.com/eizedev/pagestone/issues/1)

## Context and Problem Statement

Pagestone starts with many decisions already made: the language, the PDF engine, what the first
version covers, that it works offline, and that an operator can rename the service, its answers and
its PDFs. When decisions live only in issues and conversations, people and AI agents cannot see the
reasons, and they can undo a decision by accident. A record written weeks after a decision often
has to say "reason not recorded".

## Considered Options

- Keep decisions in issues and PRODUCT.md.
- Record each decision as an Architecture Decision Record in `docs/decisions/`, from the first
  pull request on.

## Decision Outcome

Chosen option: decision records in `docs/decisions/`, in the minimal template of
[MADR](https://adr.github.io/madr/), written while the reason is still known.

- One decision per file, numbered with four digits, about one page.
- The file starts with front matter: `title`, `description`, `status` and `date`, and
  `superseded_by` once another record replaces it. Then the sections "Context and Problem
  Statement", "Considered Options" and "Decision Outcome" with its "Consequences".
- Each record links its issue or pull request. Work and task state stay in issues.
- An accepted record is not edited, except to set `status: superseded` with `superseded_by`, and to
  add links to the issues that build it or to a record that amends it. An amending record names the
  record it amends in its first paragraph. A change is a new record that supersedes or amends the old
  one. Both link each other.
- Reversible choices with little impact get no record.
- Where no source gives the reason, a record says "reason not recorded". Nobody guesses one.
- The [index](index.md) lists every record with its status and date.

Status means:

| Status | Meaning |
| --- | --- |
| accepted | binding, also before the code that follows it exists. A task that conflicts with it stops and proposes a new record |
| proposed | context. Not binding yet |
| superseded | history. It links the record that replaced it |

A record is accepted when a maintainer decides it, which is usually the merge of the pull request
that adds it. Its behaviour may come later: the record then links the issues that build it. A
record's `date` is the day it was accepted; a proposed record carries the day it was proposed.

### Consequences

- Good: anyone can check a task against the accepted records before it starts.
- Good: the reasons are written down while they are known.
- Bad: the records and the index need upkeep in every pull request that adds or supersedes one.
