---
title: Upgrading from 0.4 to 0.5
description: What to change in your setup when you go from Pagestone 0.4 to 0.5 - what prints differently, and templates of your own on the newer LiquidJS.
---

# Upgrading from 0.4 to 0.5 { #from-0-4 }

This page holds the changes of 0.5. The [upgrading page](upgrading.md) has those of later releases, and the way
back after an update.

Requests and reports of 0.4 go on working. Without the new settings, two things print differently:

- **A [key figure](reference/blocks.md#key-figure) with a target:** the target, a check or a cross, and the
  deviation stand below the value. The green and the red of the default design are darker, and the deviation
  prints in them. A design with a dark page that sets no `color.status.ok` and `color.status.critical` needs
  both now, in light values, or the deviation is hard to read.
- **Bars with [`labels`](concepts/line-bar-charts.md#values):** when a value has no room, the others now
  print, with the warning `chart-values-skipped`. A render that fails on warnings (`failOn`) fails for such a
  chart.

A broken `branding.logo` no longer stops the start. `render` and
`validate` fail only for a report with a cover that has no logo of its own. Whoever relied on the start to
find a broken logo now watches the server's log for the event `logo_broken`.

## Take 0.5 { #take-0-5 }

From 0.4, go straight to the newest version: the steps of [Take 0.6](upgrading.md#take-0-6), with `0.4` where they say
`0.5`. Then read the section below and those [from 0.5 to 0.6](upgrading.md#from-0-5).

## Some Liquid filters and loops print something else { #template-filters }

Templates run on a newer LiquidJS, which follows Ruby Liquid more closely. The built-in templates print
as before. A template of your own gets no error, but it prints something else when it does one of these:

| The template | Before | Now |
| --- | --- | --- |
| calculates with a text that starts with a number, such as `3px` or `3,5` | 0 | 3 |
| calculates with a text such as `1e3` | 1000 | 1 |
| calculates with a text such as `.5` | 0.5 | 0 |
| uses `replace` with an empty search text, such as `-` into `ab` | `a-b` | `-a-b-` |
| has several loops with `offset:continue` | a later loop can start at the same place again | each goes on where the one before ended |
| uses `uniq` or `compact` with a property | the property is ignored | it counts |
| uses `round` with a fraction of digits, such as 2.7 | does not round to 2 digits | rounds to 2 digits |
| keeps entries with `where_exp` by a bare value, such as `"item.total"` | only `true` keeps an entry | every value but `false` and `nil` keeps it, also 0 and an empty text |
| drops entries with `reject_exp` by a bare value | an entry with `nil` is dropped | it is kept |
| looks for an entry with `find_exp`, `find_index_exp` or `has_exp` by a bare value that is 0 or an empty text | not found | found |
| counts a text with emojis with `size`, as a filter or as `.size` | an emoji counts as 2 or more | most count as 1 |
| formats a time with `date` in a fixed time zone, on a server whose own zone has clock changes | some hours around the change print an hour off | other hours do, and for some zones more of them |

Who is affected: people with templates of their own in `templates.dir`. Numbers such as `12` and `1.5` in a
text count as before.

What to do: print a report with each of your templates before the update and again after it, and compare
them. If one differs, search the template for the filters above, for `.size`, for `offset:continue` and for
filters that calculate, such as `plus` and `times`:

- **Numbers:** send them as JSON numbers, or in a text as `0.5` and `1000`.
- **Bare values:** write the comparison, such as `"item.active == true"`. Comparisons work as before.
- **Times:** run Pagestone with the environment variable `TZ=UTC`, on the server and the command line.
  Then `date` prints a time right in every time zone you name. This also changes what `date` prints
  without a time zone, and how it reads a time without an offset. So name the zone in the template, and
  send times with `Z` or an offset, such as `2026-07-01T12:00:00Z`.
