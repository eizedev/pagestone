---
title: Make your own template
description: From an empty folder to reports in your company's look - take a finished template, put your colours and your logo in, look at it with a sample report, check it and copy it to the server.
---

# Make your own template

A [template](../concepts/templates.md#your-own-templates) is the look of your reports: colours, logo,
header, footer and layout. It is a folder with a few small files. On this page, you take a finished one and
make it yours, step by step. You need the [npm package](quick-start.md#install), and no server or
setting until the last step.

Do you have a Word template already? [From Word to a template](word-template.md) says where each of its
values goes.

## 1. Take a finished template { #start }

Run this in an empty folder:

```bash
pagestone template example
```

It writes the folder `company`, a finished company design, and names the next command. There are three
examples, which `pagestone template example --list` names too:

| Name | What it is | Take it when |
| --- | --- | --- |
| `company` | cover with a coloured panel, header with the logo, footer with a company line, coloured titles and tables | your reports should look like your company's documents |
| `colors` | the built-in layout with other colours and a logo | colours and a logo are enough |
| `customer` | `company` in another company's colours, in a few lines | you print reports for several customers |

`company`:

[![Cover of the sample report with the template `company`: the logo on white above a petrol panel with the title in white.](../images/template-company-cover.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-company-cover.webp)
[![A page of the same report: logo and line in the header, petrol titles, three key figures with a petrol edge and a bar chart.](../images/template-company-page.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-company-page.webp)

`customer`, which changes the colours, the logo and the footer of `company`:

[![Cover with the template `customer`: the same layout as `company` with another logo and a dark red panel.](../images/template-customer-cover.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-customer-cover.webp)
[![A page of the same report: the layout of `company` with dark red titles, key figures and bars.](../images/template-customer-page.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-customer-page.webp)

`colors`, the built-in layout in other colours:

[![Cover in the built-in layout: a logo above the title, on white.](../images/template-colors-cover.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-colors-cover.webp)
[![A page of the same report: the built-in layout with a chart in green, yellow and dark blue.](../images/template-colors-page.webp){ .page-preview width="200" height="283" loading="lazy" }](../images/template-colors-page.webp)

`pagestone template new acme` writes the smallest one instead, under your own name: three colours and a
placeholder for the logo.

## 2. Look at it { #preview }

```bash
pagestone template preview company
```

The first print asks whether to [install the print browser](../reference/cli.md#the-print-browser). Then
open `company-preview.pdf`. It is a sample report with a cover, text, key figures, tables, charts, a diagram
and a landscape page, so you see every part in your look. Leave your PDF viewer open: after each change,
run the command again. It replaces this one file.

To see a report of your own instead, name its request after the template, with its data as for
[`render`](#print).

## 3. Make it yours { #change }

Rename the folder first if you like: its name is the template's name. A template that builds on it, such as
`customer`, names it as `extends` in its `template.json`: change that too. Then change one file at a time.

- **`logo.svg`**: put your logo in its place. A `logo.png` or `logo.jpg` works too, but keep only one.
  Convert the text in an SVG to paths first.
- **`design.json`**: the colours, text sizes and margins. A colour is red, green and blue from 0 to 1, so
  divide each value of `#0b5a6b` by 255. Change one value first, `color.accent`: the headings, the lines of diagrams
  and the first colour of charts follow it.
  [Design token names](../reference/design-tokens.md) lists all you can set.
- **`template.json`**: the company line in the `footer`, and whether the logo stands in the
  [`header`](../concepts/templates.md#header-and-footer), at the left or at the right.
- **`layout.css`**: what the other files cannot say, such as the panel on the cover. You can leave it
  as it is, since it takes its colours from `design.json`.
- **`cover.svg`**: the picture on the cover. To print none, delete it with the line in `layout.css`
  that names it.

`layout.css` reaches only reports that print with this template. The others can reach every report, whatever layout
it names, once the template is a server's [default one](company-design.md): colours, sizes, fonts, logo, header and
footer.

Your own font needs one setting more: [your own fonts](../concepts/fonts.md#your-own-fonts).

## 4. Check it { #check }

```bash
pagestone template check company
```

It lists the mistakes it finds with their files and places, such as a font Pagestone has no file of, or says that the
template can be used. It also warns of text too small to read on paper and of names of tokens that do not exist. In
`layout.css`, it checks the pictures and the names of the tokens, not the rest of the CSS: look at the
preview for that. Check again after a correction: a mistake in `template.json` can hide those in the design.

## 5. Print your reports with it { #print }

On the command line, name the folder. Without a report of your own yet, take the example `showcase`:

```bash
pagestone example showcase
pagestone render showcase.json --data energy=showcase.csv --template ./company --output showcase.pdf
```

For a server, copy the folder into the one its setting `templates.dir` names. A request then picks it with
`"template": "company"`. [Your company design for every report](company-design.md) sets this up, and prints
every report in this look, whatever it names.

You may not put files on the server? A request can [send the content of `design.json`](../concepts/templates.md#a-look-for-one-print)
with each print. The logo, the header and the CSS need the folder.

## One look per customer { #customers }

A template can build on another one and hold only what differs:

```bash
pagestone template example customer
pagestone template preview customer
```

`customer` has a logo, a few colours and a footer of its own. Everything else comes from `company`, which must
lie beside it, here and on the server. Change `company`, and every customer's template changes with it
([extending a template](../concepts/templates.md#extending-a-template)).
