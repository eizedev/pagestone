---
title: Diagrams
description: How Pagestone draws Mermaid diagrams for a report - the block, what a diagram can and cannot do, the page that draws it, its limits and its errors.
---

# Diagrams

A diagram block holds the source of a [Mermaid](https://mermaid.js.org/) diagram: a flowchart, a
sequence, a state or class diagram, a Gantt chart and the like. Pagestone draws it and places it in
the report as an image. Mermaid's browser build comes inside the Pagestone package, so drawing
needs no network and no Mermaid package.

```json
{
  "type": "diagram",
  "format": "mermaid",
  "content": "flowchart LR\n  accTitle: Order flow\n  Order --> Invoice --> Payment"
}
```

`format` is `mermaid`. Kroki's formats, such as PlantUML and Graphviz, come later
([#51](https://github.com/eizedev/pagestone/issues/51)). The diagram block stands in a section or
in a column, as the [blocks page](../reference/blocks.md#diagram) shows.

A diagram can also show JSON or YAML data as linked boxes: write `json` or `yaml` as the first line
of `content`, and the data below it.

The image's alternative text is the diagram's `accTitle`, written in the source as above. Without
one, the image has an empty alternative text. Six kinds do not know `accTitle`: `mindmap`,
`block-beta`, `sankey-beta`, `venn-beta` and `eventmodeling` refuse the line, and `ishikawa-beta`
prints it.

## What a diagram can and cannot do

A diagram takes the report's design, and its source has limits:

- Labels are text. Markdown in backticks and simple tags such as `<b>`, `<i>`, `<sub>` and `<br>`
  format a label. Other HTML, such as `<img>` or `<script>`, is printed as written, and a script
  never runs.
- A `%%{init: ...}%%` directive or front matter cannot change the security level, the theme, a
  colour, font family or text size that comes from [the design](#the-design), the layout engine or the
  limits. Those settings are dropped. Others still apply, such as the curve of a flowchart's lines
  or the size of a quadrant chart's labels.
- Mermaid's build has no ELK layout. A diagram that asks for it, with `flowchart-elk` or
  `layout: elk`, prints with Mermaid's usual layout, without a warning.
- A diagram prints without its links, since it is an image in the PDF: the text of a link in a label
  stays, and so does the element a `click` is on. The block warns once with
  [`diagram-content-dropped`](../reference/problems.md#diagram-content-dropped). That also covers a
  `click` that calls a script, the menu links of a sequence diagram's participant, the link of a C4
  element, boundary or relation, and the ticket link of a `kanban` card.
- Mermaid reads a Markdown link only where it reads Markdown. In most kinds that is a label in
  backticks inside its quotes: ``A["`[Orders](https://example.com)`"]``. A few, such as `kanban` and
  `erDiagram`, read it in any label. Where Mermaid does not read it, the link prints as written,
  address included and without a warning. An `<a>` tag can print as written too, such as in the id of
  a commit. Look at the PDF where an address must not show.
- Mermaid drops some links without saying so, such as one to a relative address in the title of a
  `quadrantChart`. Pagestone finds them by comparing the source with the printed text. That can miss
  a link in an unusual spelling, or warn about one whose text does not print.
- A flowchart can hold a whole diagram of another kind, with `mermaid name["Title"] { … }`. The same
  rules and limits hold inside it.
- An animated line of a flowchart prints as a still one.
- Formulas (`$$`) and icon names such as `fa:fa-user` print as text: the fonts and icons they need
  are not part of Pagestone. The icons of an architecture diagram are.
- An image or a style from an address fails the block. A Markdown image in a label prints as written.
  Nothing is fetched.
- The same source gives the same image, except in a Gantt chart that uses today's date.
- A Gantt chart's dates are wall clock: they are drawn in UTC, whatever the machine's time zone, so
  a chart over a change to summer time shows each hour as written. A Gantt chart draws no line at
  today's date unless it asks for one with `todayMarker`, which then changes from day to day. A task
  whose start or end Mermaid cannot work out from its dates or other tasks starts or ends today, and
  changes too. Today is the date in UTC.

## The design

A diagram is drawn in the template's [design tokens](design-tokens.md), laid over the default design
as the page's are, so it matches the tables and charts beside it:

| Part of the diagram | Token |
| --- | --- |
| the page behind it | `color.surface.page` |
| the fill of a node, such as a box, and the background of an edge label | `color.surface.subtle` |
| labels | `color.text.default` |
| lines, arrows and the borders of nodes | `color.diagram.border`, by default `color.line.strong` |
| the slices of a `pie`, the bars and lines of an `xychart-beta` | the chart series, `color.chart.1` and on |
| the font and its size | `font.family.body`, `font.size.body` |

The series colours change where a reader could not see them well:

- A slice is a shade of its colour closer to the page's, lighter on a white page, so its percentage
  reads in the text colour. Where that colour would not read on every slice, all percentages take a
  stronger one. After the design's last colour, the colours come again, closer to the page's still. In
  that second round, a slice that would look like an earlier one or the page, as on some dark pages,
  takes another shade or colour of the design if one stands apart. The thirteenth slice looks like
  the first. In a design with fewer than six chart colours, slices look alike sooner.
- An `xychart-beta` starts with the colours that have at least 3:1 contrast against the page. Its
  second colour is the one that differs most from the first, so a line stands out from the bars
  behind it. The other colours follow, mixed with the text colour until they have that contrast.

Mermaid draws every part of a diagram in the body font, except a few marks it fixes itself, such as
the step numbers of a sequence diagram (`autonumber`). A `style` or `classDef` statement in the
diagram can still give a node another font, as it can give it another colour. Some kinds of diagram
keep Mermaid's own sizes for their text, such as Gantt, quadrant and C4 diagrams. Parts the table does not name,
such as the notes of a sequence diagram, keep Mermaid's own colours.

A diagram refuses the same values as a chart: a colour with alpha, a list of font names over 200
characters, and a length beyond 1000 `px` ([charts](charts.md#design)). Such a value fails the
request with `diagram-design` at the token, where a chart fails with `chart-design`. A check fails it
as well, without drawing. The series colours are the exception: one with alpha shows as it looks on
the page, and a token that is no colour is left out. A design with no usable series colour gets the
default ones.

The diagram is measured and drawn in the body font, Inter or the
[operator's own](fonts.md#your-own-fonts), and the image carries that font with it, so its text fits its
boxes in the PDF too. A symbol in a label such as `→` or `≥` prints in a font of the machine
([diagrams and drawings](fonts.md#diagrams-and-drawings)).

## How it is drawn

Mermaid needs JavaScript, which the [print page](printing.md) never runs. So each diagram is drawn
on a page of its own, in a fresh browser context of the same Chromium, and only its finished SVG
reaches the report.

| Layer | What it stops |
| --- | --- |
| The diagram's text is an argument of the drawing call, never script | the text running as code |
| A content security policy that runs only the bundled Mermaid script, by its hash, without `eval` | any other script, also one that Mermaid would put into the page |
| Mermaid draws after the call from Pagestone has returned | `eval` during drawing: Chromium allows it within that call |
| Every request but `data:` is aborted, as on the print page | requests to any address, a file or the network |
| WebRTC sends no UDP: Chromium starts with a switch for it, and Pagestone refuses a browser without it | the one way out the policy does not cover |
| A time limit, after which the context is closed with what runs in it | a diagram that never finishes |
| The [SVG check](svg.md) takes the SVG in Node.js, after bounding its nesting and size. It takes the image's size only from its `viewBox`, and refuses comments and declarations, scripts, HTML, links, animation, event handlers, addresses other than `#` and escapes in CSS. It also refuses a drawing that would cost Chromium too much to print | markup that Mermaid let through, or a page that was taken over |
| The SVG goes into the report as an `<img>` with a `data:` address, never inline | scripts and styles of the SVG reaching the report |

Mermaid runs with its strictest security level. Each layer catches something the others miss. The
tests in `test/engine/pdf/` and `test/engine/diagram/` attack each of them.

## Limits

A block over a limit fails the render, and nothing of the block is printed. The limits are the
operator's [settings](../reference/configuration.md#the-limits-of-a-render).

| Limit | Setting | Default | Why |
| --- | --- | --- | --- |
| Source | `limits.diagram.sourceBytes` | 50 KiB | a flowchart with a few hundred nodes is well under it |
| Edges | `limits.diagram.edges` | 500 | no diagram that fits a page needs more. The connections of other kinds count too: messages, transitions, relationships and links. The branches of a mind map or a git graph do not |
| SVG | `limits.diagram.outputBytes` | 2 MiB | the image goes into the document the print page loads |
| Time | `limits.diagram.timeMs` | 10 seconds | Mermaid lays out in the browser; a diagram that takes longer is stopped |

Mermaid has limits of its own, which no setting raises, such as 10,000 nodes and 100 levels of
nesting. Past one, the block fails with `diagram-content`.

A report draws at most 20 diagrams, counted before the first is drawn: that is part of its
[print budget](limits.md), the setting `limits.budget.diagrams`. The bytes of each drawn SVG count
against the budget's `totalSvgBytes` before the SVG check reads them, with those of the SVG blocks.

The [capacity measurement](../reference/operations.md#capacity) drew flowcharts of chained steps:

- Each diagram took about 0.6 seconds on 1 CPU and 0.4 seconds on 2 CPUs. So the 20 diagrams of
  the budget take about 12 seconds of a render's 60 on 1 CPU.
- More edges cost little memory, but the SVG check of a large diagram holds the server's thread.
  On 1 CPU, a flowchart of 500 edges took 1.7 seconds and held the thread up to 0.5 seconds. One of
  2,000 edges took 4 seconds and held it 2.1 seconds.
- The SVG check refuses an image larger than 50,000 pixels on a side, and bounds its elements and
  drawing cost ([SVG check](svg.md#bounds)). A chain of 500 edges passed it, and one of 1,000 did
  not: its image was taller than that. Such a diagram fails with `diagram-content`, whatever
  `limits.diagram.edges` allows. The ceiling of 2,000 edges was measured with the SVG check's
  bounds lifted, so it bounds the time a diagram holds the thread. A diagram that wide or tall
  can still fail the check first.

An operator who raises the edges may need to raise the time and the source too, each up to its
[ceiling](../reference/configuration.md#ceilings).

A report draws its diagrams one after the other, before its blocks render, within the time limit of
the whole render. Each diagram is one job of the shared browser, like a print; across renders, the
server's slots ([capacity](../reference/operations.md#capacity)) bound how many draw at once.
Chromium bounds the memory of each page, and a page that runs out crashes and fails its block.

## Errors

A diagram that cannot be drawn fails with a `DiagramError`. It names the block's place in the
report as a JSON Pointer, such as `/sections/0/blocks/2`, and a code. Its message never quotes the
diagram's text, so it can go into a log.

Its code starts with `diagram-`; the
[problems](../reference/problems.md#blocks-charts-text-and-diagrams) page lists each with what it
means and what to do. A design token a diagram cannot use fails as a `DiagramDesignError`, with
the token's path, such as `/tokens/color/line/strong` ([the design](#the-design)).
