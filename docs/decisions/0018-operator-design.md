---
title: The operator's design is a default, and a broken file refuses only what needs it
description: The operator's look is a default that a template named or sent for a report wins over, token by token; a broken file of the operator prints in its last good state, and without one only the prints that need it are refused.
status: accepted
date: 2027-01-01
---

# 0018 The operator's design is a default, and a broken file refuses only what needs it

Source: [#792](https://github.com/eizedev/pagestone/issues/792). Amended by
[0020](0020-template-holds-the-look.md): the look, logo included, comes from a template alone.

## Context and Problem Statement

An operator wants every report in the company's look without each caller sending it. What may a
report still change, and what prints while the operator's file is broken?

## Considered Options

- The operator can make the design binding, and a report's own design is refused or ignored.
- The operator's design is a default, and a report's own design wins.

For a broken file:

- The server does not start, as it did for a broken logo.
- The report prints in the neutral design.
- The last good state prints; without one, the prints that need the file are refused.

## Decision Outcome

Chosen option: the operator's design is a default. The order is the report's design, the operator's
design, the neutral default design, token by token. There is no switch that makes it binding.

Chosen option for a broken file: the last good state, else a refusal with the file and the reason.
Every report needs the design, so a broken one without a last good state refuses every print. A
broken logo refuses only a cover without a logo of its own, and a broken or unknown default template
only a request that names no template. The server starts and runs in each case.

### Consequences

- Good: a report with a reason to look different can, without the operator.
- Good: no report leaves without the company's look unnoticed.
- Good: a mistake in one file takes no other report with it.
- Bad: an operator cannot force the look. Who needs that checks it outside Pagestone.
- Bad: a server that starts with a broken design and no `storage.dir` prints nothing until the file is
  corrected.
- Bad: a broken logo no longer stops the start, so it is noticed in the log or at the first cover.
