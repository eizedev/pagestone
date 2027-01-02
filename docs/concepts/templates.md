---
title: Templates
description: Which templates Pagestone brings, how an operator makes their own from a design, a logo and a few lines of CSS, how one template extends another, which colours win, and the limits a template renders within.
---

# Templates

A template is the look of a report: the layout, the colours and fonts, the logo, and what stands at the top
and the foot of each page. The report itself holds only what it says. This page is for whoever chooses a
template or makes one.

## Choosing a template

A request picks a template by its name in the field `template`
([render request](../reference/schemas.md#the-render-request)). Without one, it gets the
[default template](../reference/templates.md#the-default-template).
A name the operator does not offer fails the render with `template-unknown`, whose message lists
the names on offer; so do `pagestone templates`, `GET /v1/templates` and the MCP tool `list_templates`, with
a line on each. A request for a [report on the server](reports.md) may name one too, which then takes the place of
the report's own. For other colours, fonts or measures in one print, a request
[sends them itself](#a-look-for-one-print).

Pagestone brings five, each with an example request on the
[templates page](../reference/templates.md). An operator offers their own beside them
([your own templates](#your-own-templates)).

| Name | What it prints |
| --- | --- |
| `report` | the report's title, then each section with its title and its blocks |
| `report-landscape` | the same on landscape pages, for wide tables and pivots |
| `sla` | a service level report: the labels of key figures in capitals, each section title over a line |
| `invoice` | an invoice or a letter: a quiet title, the total of the lines set off |
| `documentation` | each section's title numbered, as a chapter |

## A look for one print

A caller needs no folder on the server to change the look. In place of a name, `template` takes the content of a template,
for this print alone:

```json
{
  "template": {
    "extends": "company",
    "design": {
      "schemaVersion": 1,
      "tokens": {
        "color": {
          "accent": {
            "$type": "color",
            "$value": { "colorSpace": "srgb", "components": [0.6, 0.1, 0.2] }
          }
        }
      }
    }
  }
}
```

Both fields are optional:

- `design` is the document of a [`design.json`](design-tokens.md#where-a-design-stands), with the tokens that differ:
  colours, fonts, sizes, spacing and margins. A finished file goes in as it is.
- `extends` is the name of the template it builds on, one of those on offer. Without it, the design changes the template
  that would print anyway: that of the [report on the server](reports.md) the request names, or else the operator's
  default template. Its layout, header and logo stay.

It works over REST, MCP and the command line alike, and only for the request it comes with. A direct print keeps
nothing of it, and a [job](../reference/rest-api.md#jobs) keeps it with the request until it starts to render
([what stays on the server](index.md#what-stays-on-the-server)).

A mistake in the design fails the request with its place, such as `/template/design/tokens/color/accent/$value`, and what
to do. A colour a chart or a diagram cannot use, such as one with alpha, fails only a report that
[draws one](charts.md#design). A font has to be one Pagestone brings or [one of the operator's](fonts.md). A token name that does not exist
prints with the warning [`design-token-unknown`](../reference/problems.md#design-token-unknown).

To keep the look as a template, put the design into a folder as `design.json`, and write the template it builds on as
`extends` into its `template.json`: [without that](#extending-a-template), a folder builds on `report`. Run
[`template check`](../reference/cli.md) on the folder before you use it. A folder is always refused for a
colour, a font list or a length that a chart or a diagram cannot use, also when your report printed with it.

A layout, CSS, a logo, a header or a picture cannot come this way yet
([#44](https://github.com/eizedev/pagestone/issues/44)): they belong in [a template's folder](#your-own-templates). Only a
[cover](../reference/layout-blocks.md#cover) brings a logo of its own.

## The page

The built-in templates print each page alike:

- The report's title stands at the top of each page, and the page number of all pages at the foot,
  as `3 / 12`: a number without words reads the same in every language. The first page shows the
  title as its headline, so its header stays empty. A title longer than 80 characters is cut
  short there and ends in an ellipsis.
- A [cover](../reference/layout-blocks.md#cover) has a page of its own, without header and page
  number. It still counts as a page.
- A table repeats its headings at the top of each page it goes on to.
- `report-landscape` turns the design's page, so a page that is already wide turns tall. There a
  pivot prints up to 18 columns of values instead of 12: 1.5 times as many, on a page 1.5 times as
  wide. The limit follows the template, not the page's size.
- A [section](../reference/schemas.md#landscape-sections) can turn its pages. Its limit of
  columns goes with the page: 1.5 times as many in landscape as upright.

A [design](design-tokens.md) can give a page of any size and margins. The header and the
page number stand in the top and bottom margins, so margins of less than about 10 mm leave them no
room.

## Your own templates

A template is the whole look of a report: its colours and fonts, the logo, what stands at the top and the
foot of each page, and the layout. Yours is a folder, and every file in it is optional:

```text
company/
  design.json     colours, fonts, sizes, the page
  logo.svg        the logo, or logo.png or logo.jpg
  template.json   what it extends, its header and footer
  layout.css      CSS rules after all others
  layout.liquid   a layout of its own
  stamp.svg       a picture the CSS or the layout places
```

The [reference](../reference/templates.md#your-own-templates) has the rules: each file and field, the
limits, and what happens to a [broken template](../reference/templates.md#a-broken-template). This section says
what each part is for and how to start.

A folder with only a `design.json` and a logo is a complete template. It prints as `report` does, in your
colours, with your logo on each cover that has none of its own:

- `design.json` holds [design tokens](design-tokens.md#the-format): only those that differ from
  Pagestone's own. As the [default template](#the-order-of-the-look), it gives its colours to every other layout
  too: `color.text.heading` to the headings, `color.chart.1` and on to the charts, `color.diagram.border` to the diagrams.
- `layout.css` changes what no token does, such as `h2 { text-transform: uppercase; }`. It stays with its own layout:
  an invoice in the look of your default template does not get it. So set a colour as a token where one fits.
- `layout.liquid` is for [a layout of your own](template-layout.md), which few templates need.

The setting `templates.dir`, or the variable `PAGESTONE_TEMPLATES_DIR`, names the folder that holds your
templates ([configuration](../reference/configuration.md#the-templates)). A request picks one by its
folder's name, on the command line, over REST and over MCP alike. A running server
[takes changes over](folders.md). In the
[container image](../getting-started/container.md#what-the-compose-file-sets), mount the folder
read-only, such as `/srv/pagestone/templates:/templates:ro`, with
`PAGESTONE_TEMPLATES_DIR: /templates`; the container's user 10001 must be able to read its files.

Whoever may write to the folder changes every report that picks its templates, so it belongs to the operator
alone. A layout is trusted as the operator's own code: the worker bounds its time, memory and output, but
does not defend against its author.

### Try a folder

On the command line, `--template` takes the folder itself, before it is on any server and without a setting:

```bash
pagestone render request.json --template ./company --output report.pdf
```

A template it extends is looked for beside the folder first, then in `templates.dir`, then among the
built-in ones. Outside `templates.dir`, each of these folders is read alone: [a link](../reference/templates.md#the-rules-of-the-folder)
may not lead out of it.

`--template` also takes a name, and wins over the request's. A folder of that name in the current folder comes
first, if it holds a file of a template. Otherwise, it is the template on offer under that name. The command says
which one it used.

### Extending a template

`extends` in `template.json` names the template yours builds on, one of your own or a built-in one. Without
it, that is `report`. So a template for one customer holds only what differs:

```json
{
  "extends": "company",
  "description": "Reports for Example Ltd",
  "footer": { "text": "Prepared for Example Ltd" }
}
```

Yours wins value by value, and a change to `company` reaches every template that extends it
([the rules](../reference/templates.md#extends)).

### Header and footer

`header` and `footer` add your logo and a line of text, such as the company's address, to every page but a cover.
They need no CSS, and as part of the look they also print with every other layout:

```json
{
  "header": { "logo": "left" },
  "footer": { "text": "Example Ltd, 1 Example Street, Exampletown" }
}
```

With `"left"`, the logo stands at the top left and the report's title at the right. With `true`, it is the other
way round ([where each part stands](../reference/templates.md#header-and-footer)).

### Pictures

A PNG, JPEG or SVG file in the folder is a picture of the template. `layout.css` places it by its name:

```css
.ps-section-title {
  background: url("stamp.svg") no-repeat right / 12mm;
}
```

The picture prints from inside the document, so a template needs no network
([which pictures](../reference/templates.md#pictures)).

## The order of the look

Each colour, font and size comes from the strongest place that sets it. From the weakest to the strongest:

1. Pagestone's default design.
2. The [default template](../reference/templates.md#the-default-template) the operator set, with those it
   extends.
3. The template the request names, with those it extends. A design [the request sends](#a-look-for-one-print) lies
   over the template it extends.
4. For the logo only: the one a [cover](../reference/layout-blocks.md#cover) has itself.

So with `company` as the default, `invoice` prints in the company's colours, with its logo, header and footer.
Only the look follows this order. The layout, which is the Liquid, the CSS and the way the page lies, comes from the
template the request names and those it extends.

## Writing a template

The built-in layouts cover most reports. How to write another one is on
[a layout of your own](template-layout.md).

## Fonts

A template prints in the fonts of the design, the bundled ones or the operator's own, where its CSS asks for
them with `font-family: var(--ps-font-family-body)`. Their files are in the `stylesheet` it places, and the
print page loads nothing else. So name an own font in the [design](fonts.md#your-own-fonts). A family that
only the template's CSS names is not embedded: unless the machine has it installed, the text prints in another
font, without a warning. The [fonts](fonts.md) page says which there are, how to add one, and what happens
to a character none of them has.

## Limits

A template renders in a worker of its own. The worker ends at the first limit it meets, and the
render fails with the limit's code. The limits are fixed in this version: no setting changes them,
and every template, built-in or the operator's own, renders within them.

| Limit | Value | Code |
| --- | --- | --- |
| characters of template source parsed | 1,000,000 | `template-limit` |
| time LiquidJS renders, checked between the parts of a template | 5 s | `template-limit` |
| what filters and loops allocate, in characters and items | 50,000,000 | `template-limit` |
| the worker's heap | 512 MiB | `template-memory` |
| the template's render, from starting the worker | 10 s | `template-timeout` |
| the HTML, in UTF-8 bytes, counted while it renders | 64 MiB | `template-output` |

The largest report measured, 500 sections of 1,000 text blocks, rendered in about a second. The
heap stays at least six times the output limit, so a large page never comes close to the heap
limit. Each render gets a fresh worker, which sees no environment variable and none of an earlier
render. Each running render can take up to its heap; the server's slots bound them together
([capacity](../reference/operations.md#capacity)).

A worker is a thread of the Node.js process, not a process of its own. The limits end a template
that runs away, but an error that ends Node.js itself, rather than the worker, ends the whole
service. So Pagestone renders only the operator's templates for now, with LiquidJS pinned to a
checked release. A template from a caller needs a separate process;
[#44](https://github.com/eizedev/pagestone/issues/44) decides how.

## Errors

A render that fails ends with one of the codes above, or another code of the
[templates](../reference/problems.md#templates) section of the problems page, which says what each
means and what to do.

The message is Pagestone's own text with the template file, line and column. It holds no value from
the data and no path of the machine.
