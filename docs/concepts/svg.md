---
title: SVG check
description: The one check of every SVG a report holds - charts, Mermaid diagrams and the SVG block - with what it refuses, the bounds of the parser, the drawing cost of filters, masks and references, and how the sources differ.
---

# SVG check

A report holds SVG from three sources: the [charts](charts.md) ECharts draws, the
[diagrams](diagrams.md) Mermaid draws, and the drawings a caller sends in an
[SVG block](../reference/blocks.md#svg-drawing) or as the logo of a
[cover](../reference/layout-blocks.md#cover). The [operator's logo](../reference/branding.md#the-settings)
counts as such a drawing too. None of them is trusted as it comes. One check in
Node.js takes each of them before Chromium sees it, with the same limits and the same cost model,
and a profile for each source.

| Source | Goes into the page | What the check does with what a drawing does not need |
| --- | --- | --- |
| Chart | inline | drops every element and attribute outside a short list, and every value outside its form |
| Diagram | as an image | refuses it, comments included: Mermaid writes none |
| SVG block, logo | as an image | removes what drawing programs write beside the drawing, refuses the rest |

A diagram and a drawing go into the PDF as an image with a `data:` address. An image runs no
script, loads nothing and keeps its styles to itself, so what the check misses stays harmless.
The check refuses what a drawing in a report never needs, and drawings that cost Chromium too much
to print.

## What the check refuses

A diagram or a drawing is refused, and the render fails, if it holds:

- an element outside SVG, such as HTML in a `foreignObject`, or an SVG element a drawing does not
  need: a script, a link (`a`), an image, animation, or a font of SVG's own
- an event handler such as `onload`, or an `href` to anything but an element of the drawing
- CSS that loads something, such as `@import`, `url()` to an address, `image-set()` or `src()`,
  and escapes in CSS, which could spell any of them
- a dash array with a function such as `var()` or `calc()`: its entries could come from
  anywhere, and the cost could not count them
- an element inside a `style` element: a browser skips it and reads only the text around it
- `attr()` or `if()` in a `style` element or in an attribute, such as
  `filter: attr(data-f type(*))`: they take filters, mask images or shadows from where the cost
  does not read them
- a text shadow other than `none` in a `style` element or attribute: it is drawn for each text
  that inherits it. A filter with `feDropShadow` does the same, and the cost weighs it
- a box shadow from a custom property anywhere, such as `box-shadow: var(--s)`: it could hold any
  number of shadows
- a path or shape in CSS, such as `d: path(...)` or `clip-path: polygon(...)`: write paths as
  attributes, and clip with a `clipPath`
- a DOCTYPE that defines anything, such as entities, a processing instruction, or XML that is not
  well-formed
- a reference the check cannot read for sure, such as a quoted `url()` to an id with a space
- a `style` attribute with a `{`, `}`, `@` or `/*` that also references, inherits or defines a
  custom property: a comment or a rule could hide a declaration from the check. A font name with
  an `@` alone passes.
- a custom property that holds a filter function, a gradient, a `url()` or `var()`, in a `style`
  attribute or a `<style>` element: whatever takes it is counted as taking one
- a filter or mask that inherits, such as `filter: inherit` or `all: inherit`
- CSS the check cannot read: a `<style>` element with a bracket, string, comment or `url(` that
  never closes, or a `style` attribute with a comment or string that never closes, such as
  `font-family: Bob's Sans`
- a marker property other than `none` on an element that draws no line, such as a group, whose
  paths would inherit it past the count below
- a marker whose content references, filters, masks or clips

A reference to an element the drawing does not have draws nothing, and passes.

## A chart's profile

Pagestone builds the ECharts options itself, from the checked chart and the design tokens. The SVG
ECharts returns then passes the chart's profile of the check, with an allowlist:
shapes, text, gradients and clip paths, with each attribute checked for its form. A `style`
attribute keeps only font declarations. Anything else is dropped, such as links, images, scripts,
style elements, event handlers and foreign content. What stays keeps within the bounds and the
drawing cost every SVG of a report keeps within. Every id in the SVG starts with an id the template
gives, so two charts on one page never share one, and the same chart always gives the same SVG.

The SVG is meant for the HTML of the print page, placed inline as a template places it. It is not a
standalone SVG file.

The print page is the other layer: it runs without JavaScript and loads nothing but `data:` URLs
([network requests](../network-requests.md)). ECharts makes no request of its own.

## Bounds

| Bound | Value | Why |
| --- | --- | --- |
| Nesting | 64 levels | the time to parse grows with the square of the nesting. Mermaid nests about 6 deep |
| Elements | 50,000 | a flowchart of 500 edges has about 3,000; the largest chart about 19,000 |
| Attributes of one element | 64 | the time to parse grows with their square. Mermaid writes under 20 |
| Attributes in all | 100,000 | their costs add up |
| Width or height of the image | 50,000 CSS pixels | far beyond any page; a template scales a drawing down to fit |
| Area of the image | 100 million square CSS pixels | as above |
| References in a row | 8 | drawing programs use two or three |
| Drawing cost | 50,000 | [below](#drawing-cost) |

The nesting and the element and attribute counts are checked on the text before anything parses
it. A chart's are checked on what stays of it, since ECharts writes attributes the chart's list
drops. A chart within its [own limits](charts.md#limits) stays far within these.

A diagram's image takes its size only from its `viewBox`. A drawing without a `viewBox` takes it
from its `width` and `height`, in `px`, `pt`, `pc`, `in`, `cm`, `mm` or without a unit. A size
in percent is refused: an image has nothing it could be a percentage of. A logo's size is scaled up to
fill the frame the design gives it, since its `viewBox` may be in any unit.

## Drawing cost

The drawing cost is what an SVG costs Chromium to print, in units of one plain element drawn once.
A `use`, a mask, a clip path, a marker, a pattern or a filter image draws its target again
wherever it is referenced, so a few kilobytes of nested references could stand for millions of
elements. The check counts each element once for each time it is drawn, through every reference.
What Chromium draws as a picture of its own counts more, each time it applies:

| What is drawn | Cost |
| --- | --- |
| an element | 1 |
| the numbers of an element's attributes, such as its path or a dash array, and its text | 1 more for each 500 numbers or characters |
| a gradient | 1, and 1 more for each 8 stops or part of them |
| a filter primitive or CSS filter function, such as `feGaussianBlur` or `drop-shadow()` | 10 |
| a filter primitive Chromium computes pixel by pixel: convolution, morphology, turbulence, displacement and lighting | 10,000 |
| a mask, or a mask image in CSS | 10 |
| a fill or stroke with a pattern | 100 |
| a blend mode, such as `mix-blend-mode: multiply` | 10 |
| a shadow or an image on the root's box, such as `box-shadow` or a gradient in `background` | 500 |
| the dashes of a dashed stroke | 1 for each 20 dashes, and 1 more for each 500 entries of its dash array |

Chromium keeps the pixels of a filtered element while it prints and writes them into the PDF. For
a small one, that took about ten times what a plain element takes. A filter's time grows with the
area it covers instead, about 0.2 seconds for one as large as an A4 page. The check cannot know
the area before printing, so the [time limit of a render](index.md#the-time-limit-of-a-render)
bounds it, while Chromium's memory stayed level in the measurements. A primitive Chromium
computes pixel by pixel took from 1 to over 6 seconds for a page, and a turbulence added up to
30 MB to the PDF.

A dash array draws its dashes along the whole stroke, so its few bytes can stand for millions of
dashes: fifty dashed paths drew 19 million, 106 MB of PDF in 11 seconds. The check counts the
dashes as the length of the stroke over the period of its dash array, and one more for each
subpath, where the dashes start again. A million dashes cost what one drawing may. Chromium also
reads the whole dash array for each stroke it dashes: 5,000 strokes took 3.3 seconds more with a
list of 100,000 entries than with one of 64. So the entries count as the numbers of an element do.
The dash
array may come from the element, a group it is in, a `use` that draws it, or a `<style>` rule;
the densest and the longest count. A dash array on a `use` counts for every element of the drawing, so a dashed
`use` in a drawing with text is refused: give the dash array to the elements it draws instead. The length comes from the shape's attributes, and a curve counts its control
points, so never less than its own length. A dashed stroke whose length the check cannot know is
refused: text, a dash array or a shape in a unit such as `%` or `em`, and a shape whose size CSS
could set. So is a dashed stroke with a `vector-effect` such as `non-scaling-stroke`: it is dashed
at its size on the page, which a transform can make any size.

A blend mode makes Chromium draw the element as a picture of its own: a small blended element
wrote about 90 times the PDF of a plain one. Two things are not weighed, as they cost nothing
more in the measurements: `opacity`, which cost what a plain element costs, and the size of a
pattern's tiles, since the PDF repeats a tile itself.

The root `svg` element is the one element of a drawing with a CSS box. Its `style` attribute is
dropped with its size, but a `<style>` rule can still paint its box. A blurred shadow the size of
the page took 27 ms and wrote 55 KB of PDF, and a radial gradient 6.5 ms and 30 KB. So each layer
of a shadow or an image in `background`, `border-image` or `-webkit-mask-box-image` on the root
counts 500. A plain background colour costs
nothing.

The check reads `<style>` rules too. A rule whose selector it can match, such as `.node rect`,
`#id` or `[data-look="neo"] rect`, counts for the elements it matches. Any other rule counts for
every element: one with a comment or a selector the check cannot parse, a nested rule and a rule in `@keyframes`. So do the rules past a matching budget of 1 million element visits; a rule of classes only, such as `.st0`, takes only the elements it matches. Where
an attribute and a style, or an `href` and an `xlink:href`, both name a reference, each counts. A
fill or stroke counts for every element that could inherit it, and a `use` paints each element of
its target with its own. A marker in `marker-mid`,
`marker` or a style is drawn at every point of its path and counts for each; at the start or end
it counts once.

One drawing may cost at most 50,000, and the drawings of all SVG blocks and logos of a report together at most
`drawingCost` of the [print budget](limits.md#the-print-budget). At 50,000, a drawing of plain
elements, or of 5,000 small filtered ones, took Chromium about 0.2 GB to print on a laptop, which
is where the weights come from. In a container, 8 drawings of about 49,000 each took about 1.5 GiB
in all, which sets the [ceiling](../reference/configuration.md#ceilings) of `drawingCost`. A
flowchart of 500 edges costs about 3,000, most other diagrams under 200. The bytes of all SVG blocks and logos and of every drawn diagram count against `totalSvgBytes`,
since the check's time grows with them. A diagram's or a chart's cost is checked against the limit
of one drawing, but not added to `drawingCost`: the budget's `diagrams` setting and a chart's [own
limits](charts.md#limits) bound them.

## Fonts

An image sees none of the report's fonts, so Pagestone embeds its bundled body font, Inter, in a
diagram or a drawing, in the subsets its text uses: text that names `font-family: Inter` prints
in it. Text in another font prints in a font of the machine; convert it to paths where the font
matters.

An image carries only Inter, not the symbol font the report's text gets
([fonts](templates.md#fonts)). So a symbol in a diagram's or a drawing's text, such as `→`, `✓` or
`≥`, and a Greek, Cyrillic or Hebrew letter, prints in a font of the machine. Where a symbol in a
drawing must look the same everywhere, convert that text to paths. The symbol font, about 950 KB, is
too large to embed in every image; [#201](https://github.com/eizedev/pagestone/issues/201) is about
embedding only the glyphs an image uses. A chart is not an image: it takes the fonts of the page
([charts](charts.md#fonts)).
