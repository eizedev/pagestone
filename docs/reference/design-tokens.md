---
title: Design token names
description: Every design token of Pagestone's default design with its CSS custom property, its type and its default value, and how the token names are built.
---

# Design token names

This page lists every token of the default design, with the CSS custom property a template reads,
its type and its default value. [Design tokens](../concepts/design-tokens.md) explains the format,
the groups and how a design and a template use the tokens. Token names are public interface: a
release may add one, and renaming or removing one is a break
([versioning](../versioning.md#what-is-public-interface)).

## How the names are built

- A name is a path of groups, from the general to the specific, such as `color.text.muted`. In CSS
  it is `--ps-` and the path joined with hyphens: `--ps-color-text-muted`.
- A group holds the variants of one thing, each a token of its own, such as `color.line.default`
  and `color.line.strong`. A token cannot also be a group, so a variant is never a suffix of
  another token's name, such as `border.width-strong`.
- Where one variant is the usual one, it is named `default`.
- The status colours are named as the [levels](problems.md) of a problem: `ok`, `warning` and
  `critical`.
- A font size is named by what it prints, not by its place on a scale: `body`, `h1` to `h3`,
  `small`, `chart`, `code`, `kpi` and `cover`. A design can make the cover's title smaller than a
  heading without a name that says otherwise.
- `space` is one scale, numbered from `1`, the smallest, to `6`.
- The chart series are numbered in the order a chart uses them. `color.chart.negative` is the one
  colour of the group with a role, for the values of a heatmap below 0.
- A hyphen joins the words of one name, such as `on-accent` and `line-height`.

## Every token

<!-- The table below is written by npm run tokens. Do not edit it by hand. -->

| Token                      | CSS property                    | Type         | Default                                      |
| -------------------------- | ------------------------------- | ------------ | -------------------------------------------- |
| `color.accent`             | `--ps-color-accent`             | `color`      | `#2563eb`                                    |
| `color.text.default`       | `--ps-color-text-default`       | `color`      | `#111827`                                    |
| `color.text.muted`         | `--ps-color-text-muted`         | `color`      | `#6b7280`                                    |
| `color.text.on-accent`     | `--ps-color-text-on-accent`     | `color`      | `#ffffff`                                    |
| `color.surface.page`       | `--ps-color-surface-page`       | `color`      | `#ffffff`                                    |
| `color.surface.subtle`     | `--ps-color-surface-subtle`     | `color`      | `#f6f7f9`                                    |
| `color.line.default`       | `--ps-color-line-default`       | `color`      | `#e5e7eb`                                    |
| `color.line.strong`        | `--ps-color-line-strong`        | `color`      | `#8b929e`                                    |
| `color.status.ok`          | `--ps-color-status-ok`          | `color`      | `#16a34a`                                    |
| `color.status.warning`     | `--ps-color-status-warning`     | `color`      | `#d97706`                                    |
| `color.status.critical`    | `--ps-color-status-critical`    | `color`      | `#dc2626`                                    |
| `color.chart.1`            | `--ps-color-chart-1`            | `color`      | the value of `color.accent`                  |
| `color.chart.2`            | `--ps-color-chart-2`            | `color`      | `#facc15`                                    |
| `color.chart.3`            | `--ps-color-chart-3`            | `color`      | `#1e3a8a`                                    |
| `color.chart.4`            | `--ps-color-chart-4`            | `color`      | `#a78bfa`                                    |
| `color.chart.5`            | `--ps-color-chart-5`            | `color`      | `#ec4899`                                    |
| `color.chart.6`            | `--ps-color-chart-6`            | `color`      | `#2dd4bf`                                    |
| `color.chart.7`            | `--ps-color-chart-7`            | `color`      | `#115e59`                                    |
| `color.chart.8`            | `--ps-color-chart-8`            | `color`      | `#fb923c`                                    |
| `color.chart.negative`     | `--ps-color-chart-negative`     | `color`      | `#ea580c`                                    |
| `font.family.body`         | `--ps-font-family-body`         | `fontFamily` | `"Inter", "DejaVu Sans", sans-serif`         |
| `font.family.mono`         | `--ps-font-family-mono`         | `fontFamily` | `"JetBrains Mono", "DejaVu Sans", monospace` |
| `font.size.small`          | `--ps-font-size-small`          | `dimension`  | `7.5pt`                                      |
| `font.size.chart`          | `--ps-font-size-chart`          | `dimension`  | `7.5pt`                                      |
| `font.size.code`           | `--ps-font-size-code`           | `dimension`  | `8pt`                                        |
| `font.size.body`           | `--ps-font-size-body`           | `dimension`  | `9.5pt`                                      |
| `font.size.h3`             | `--ps-font-size-h3`             | `dimension`  | `10.5pt`                                     |
| `font.size.h2`             | `--ps-font-size-h2`             | `dimension`  | `13pt`                                       |
| `font.size.kpi`            | `--ps-font-size-kpi`            | `dimension`  | `17pt`                                       |
| `font.size.h1`             | `--ps-font-size-h1`             | `dimension`  | `20pt`                                       |
| `font.size.cover`          | `--ps-font-size-cover`          | `dimension`  | `28pt`                                       |
| `font.weight.regular`      | `--ps-font-weight-regular`      | `fontWeight` | `400`                                        |
| `font.weight.bold`         | `--ps-font-weight-bold`         | `fontWeight` | `700`                                        |
| `font.line-height.body`    | `--ps-font-line-height-body`    | `number`     | `1.45`                                       |
| `font.line-height.heading` | `--ps-font-line-height-heading` | `number`     | `1.2`                                        |
| `space.1`                  | `--ps-space-1`                  | `dimension`  | `1.5pt`                                      |
| `space.2`                  | `--ps-space-2`                  | `dimension`  | `2pt`                                        |
| `space.3`                  | `--ps-space-3`                  | `dimension`  | `4pt`                                        |
| `space.4`                  | `--ps-space-4`                  | `dimension`  | `8pt`                                        |
| `space.5`                  | `--ps-space-5`                  | `dimension`  | `14pt`                                       |
| `space.6`                  | `--ps-space-6`                  | `dimension`  | `28pt`                                       |
| `border.width.default`     | `--ps-border-width-default`     | `dimension`  | `0.5pt`                                      |
| `border.width.strong`      | `--ps-border-width-strong`      | `dimension`  | `2pt`                                        |
| `border.radius`            | `--ps-border-radius`            | `dimension`  | `3pt`                                        |
| `page.width`               | `--ps-page-width`               | `dimension`  | `210mm`                                      |
| `page.height`              | `--ps-page-height`              | `dimension`  | `297mm`                                      |
| `page.margin.top`          | `--ps-page-margin-top`          | `dimension`  | `22mm`                                       |
| `page.margin.bottom`       | `--ps-page-margin-bottom`       | `dimension`  | `20mm`                                       |
| `page.margin.inside`       | `--ps-page-margin-inside`       | `dimension`  | `20mm`                                       |
| `page.margin.outside`      | `--ps-page-margin-outside`      | `dimension`  | `20mm`                                       |
| `logo.width`               | `--ps-logo-width`               | `dimension`  | `60mm`                                       |
| `logo.height`              | `--ps-logo-height`              | `dimension`  | `18mm`                                       |

<!-- End of the written table. -->
