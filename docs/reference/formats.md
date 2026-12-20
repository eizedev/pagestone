---
title: Formats
description: The number and date formats of tables, key figures, key-value pairs and charts, and how Pagestone keeps exact numbers exact.
---

# Formats

A [table](blocks.md#table)'s columns, a [key figure](blocks.md#key-figure),
[key-value pairs](blocks.md#key-value-pairs) (also a cover's details) and a
[chart](blocks.md#chart) take a format that says how their numbers or dates show. The field
`number` holds a number format, and `date` a date format; a key figure has only `number`.
[Line items](blocks.md#line-items) take none: they show amounts in their currency and read
quantities and prices as [exact numbers](#exact-numbers). A [pivot](blocks.md#pivot)'s
measures take [pivotkit's formats](https://pivotkit.eize.dev/concepts/values/) instead: a name such as `"format": "percent100:2"`, not these
objects. How a format looks in each language is on the
[locale page](../concepts/locale.md#formats).

## Number formats

| Field | What it is |
| --- | --- |
| `style` | `decimal` (the default); `percent` for a value already in percent, so 99.95 shows as `99.95%` in `en-US`; or `currency` |
| `currency` | the ISO 4217 code of a `currency` amount, such as `EUR`; needed for `currency` |
| `digits` | exactly this many digits after the decimal mark, 0 to 20. Without it: up to 3, or the currency's own |
| `compact` | `true` for short forms such as 1.2K |

## Date formats

| Field | What it is |
| --- | --- |
| `show` | `date`, `time` or `datetime`. Without it: what the value holds |
| `style` | the length of the date: `short`, `medium` (the default) or `long` |
| `seconds` | `true` to show the seconds of a time |

## Exact numbers

Write a value that must stay exact, such as an amount, as text: `"1234.50"`. Pagestone computes
with such values as decimals and never turns them into floating point.

An exact value holds up to 30 digits before the point and up to 20 after it, as text or as a JSON
number. Text holds an optional minus, the digits, and the fraction after a point. A number is read
as the shortest decimal that stands for it: the number `99.95` is exactly the decimal `99.95`, and
`1e-7` is `0.0000001`. A number with more digits, such as `1e30` or `1e-21`, fails with
`block-value` at its field. A number with more than 15 significant digits may not be what you
wrote. Send such a number as text.

Shown with fewer digits than it has, a value rounds half away from zero: 0.125 shows as 0.13, and
-0.125 as -0.13.

[Line items](blocks.md#line-items) round each amount the same way before they add it up.
