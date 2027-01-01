---
title: Line and bar charts
description: What a line or a bar chart prints - its value axis and where it starts and ends, the titles of its axes, the values of its bars and points, and a target to measure them against.
---

# Line and bar charts

One category per row of the data set, and one series per value column.
Nothing is summed: a [pivot](../reference/blocks.md#pivot) does that. An empty value is a gap: no
bar, a break in the line. A chart with more than one series has a legend. The
[charts](charts.md) page has every field and what all chart types share.

## The value axis

Where the value axis starts and ends:

| Chart | Value axis | Why |
| --- | --- | --- |
| Bars, and a line with `area` | from zero | their length or area shows the value |
| A plain line | from the lowest to the highest value | a change between values close together shows, such as availability between 99.7 and 100 % |
| A plain line whose number format shows two labels of the axis as the same text, or when it has one value or all values equal and no target beside them | from zero | the labels could not tell the values apart, so 0.3 and 0.1 + 0.2 draw a flat line; more `digits` in `number` let the axis span them |
| Any of them whose values are all 0, unless `max` is above 0 or `min` is below 0 | 0 to 1, with these two labels alone; with a `max` of 0 or less, -1 to 0 | a month without incidents reads as counts, not as fractions |
| Any of them with `valueAxis.min`, `valueAxis.max` or both | from `min` where it is set, to `max` where it is set; the other end as above | the report sets the span, such as 99 to 100 % for an availability target; a value or a target beyond either extends the axis to it and is never cut off |

Bars and areas keep zero on their axis: a `min` above 0 or a `max` below 0 fails with `chart-value`
at that field. A plain line's value axis often does not start at 0. Such an axis has no base line:
a break mark at its foot, two zigzags across the start of the lowest grid line, shows that this
line is not zero.

An end set with `min` or `max` has its label. A step label less than half a step from it gives
way, so 49 stands below 60 rather than beside 50. Beside horizontal bars, a step label that would
touch it gives way too. In a very narrow chart with very long numbers, the end you set or the
outermost step can still have no label.

### Axis titles

`valueAxis.title` and `categoryAxis.title` name what an axis counts and its unit, such as
Downtime (min). Each title prints in one line in the chart's label colour, shortened with an
ellipsis where it is wider than the plot. The title of the axis that runs up the chart is not
turned: it stands above the axis and starts at it, higher where the label of a value (`labels`)
would reach it. The title of the axis across stands centred below its labels. Beside horizontal
bars the categories run up the chart, so their title stands above them. Each title takes its room
from the plot; the chart keeps its size. Where two points of a line are only just a
line of text apart, the smaller plot can leave their labels no room, and the chart then prints none.

```json
{
  "type": "chart",
  "chart": "line",
  "data": "availability",
  "category": "month",
  "series": [{ "column": "availability", "label": "Availability" }],
  "number": { "style": "percent", "digits": 2 },
  "target": { "value": 99.9, "label": "Target" },
  "valueAxis": { "title": "Availability", "min": 99, "max": 100 },
  "categoryAxis": { "title": "Month" }
}
```

## Values

`labels` prints each value at its bar or point; in stacked bars it stands inside its part.

- **Bars:** a value without room is left out, such as the 2 of a stacked bar of 98 and 2, and the others
  print. The render warns with
  [`chart-values-skipped`](../reference/problems.md#chart-values-skipped) and says how many are
  missing. Beside horizontal bars the bars get shorter, so that each value prints whole; the
  plot keeps at least a quarter of the chart's width.
- **Lines:** where one value would touch another, the chart prints none. The cells of a
  [heatmap](charts.md#heatmap) follow the same rule.

## Target

`target` draws one value that the others are measured against, such as an agreed availability or a
budget. Its fields have the names of a [key figure's](../reference/blocks.md#key-figure) target: `value`,
which a [named value](values.md) can give, and `label`, the word before it. The chart above
sets one.

It prints as a thin dashed line in the text colour. It is no series: it has no points and no entry in
the legend, and no series has its width and dash, so it stands apart in black and white print too. The
value axis always reaches it, also where all values lie on one side of it. A chart without a single value
prints no value axis and no target.

The label and the value, such as Target 99.90%, stand at the line's end, right of the plot or above
horizontal bars. No line, bar or value reaches that place. A long label is shortened to a quarter of
the chart's width, the value never. So keep its `digits` few: a value of 20 characters or more leaves a
narrow chart, as in a column, little room for its plot. Where the line crosses a value
(`labels`), the value keeps a clear edge around it.

A target that changes over time is a series of its own.
