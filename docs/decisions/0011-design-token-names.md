---
title: Design token names follow one scheme of groups and variants
description: A design token's variants are tokens of one group, the usual one named default, never a name with a hyphen suffix; a thing with one value is one token; status colours are named as the levels of a problem; and a design token may stand only where the default design has a token or nothing.
status: accepted
date: 2026-12-20
---

# 0011 Design token names follow one scheme of groups and variants

Amends [0003](0003-design-tokens.md), which names only the prefix and the characters of a token
name. Source: [#541](https://github.com/eizedev/pagestone/issues/541) and
[#547](https://github.com/eizedev/pagestone/issues/547).

## Context and Problem Statement

Token names are public interface, and they freeze with 0.1.0. Before that, the default design
named its tokens in several ways. `border.width` was a token and `border.width-strong` its
variant with a hyphen suffix, while `color.line.default` and `color.line.strong` were tokens of
one group. The status colours were `ok`, `warn` and `bad`, while the problems they colour have the
levels `warning` and `critical`. In CSS a dot and a hyphen both become a hyphen, so a design that
wrote `border.width.strong` made the same property as the default `border.width-strong`. The
stylesheet took the design's value and the charts, which read the design by path, did not (#547).

## Considered Options

- Keep the names, and explain the differences on the design tokens page.
- Rename what breaks one scheme before 0.1.0, and refuse the designs that the scheme cannot read.

## Decision Outcome

Chosen option: one scheme, before 0.1.0. A name a designer guesses from its neighbours must be the
name the templates read.

- A group holds the variants of one thing, each a token of its own. Where one variant is the usual
  one, it is named `default`: `border.width.default` and `border.width.strong`.
- A variant is never a hyphen suffix of another token's name. A design token whose CSS property a
  default token has at another path is refused with `cssNameClash`, and the hint names the
  default's path.
- A thing with one value is one token, such as `color.accent` and `border.radius`. A token holds
  no tokens, and a group is no token: a design token inside a default token, or where the default
  design has a group, is refused with `tokenPath`.
- The status colours are named as the [levels](../reference/problems.md) of a problem: `ok`,
  `warning` and `critical`.
- These names stay as they are, for these reasons:
  - `font.size` names what each size prints (`body`, `h1` to `h3`, `chart`, `code`, `kpi`,
    `cover`, `small`), not a place on a scale, so a design can change one role without a name that
    then says the wrong thing.
  - `space.1` to `space.6` are one numbered scale. Two close steps are a matter of values.
  - `color.chart.negative` is the one colour with a role among the numbered chart series.
  - A hyphen joins the words of one name, such as `on-accent` and `line-height`.
- [Design token names](../reference/design-tokens.md) explains the scheme and lists every token.
  `npm run tokens` writes its table from `src/engine/tokens/default.ts`, and a test fails while it
  is stale.

### Consequences

- Good: a variant sits beside its siblings, and a design cannot set a property under a second name.
- Good: a status colour has the name of the level it shows.
- Bad: a single token cannot get a variant later without a rename: `color.accent.hover` needs
  `color.accent` to become `color.accent.default`, which is a breaking change.
- Bad: the old names were never released, so they get no migration. A design that sets
  `color.status.warn` adds a token no template reads, as any token of the design's own does.
