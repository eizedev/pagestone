---
title: From Word to a template
description: Bring your company's Word design to Pagestone - where to find its colours, font, margins, logo, header and footer in Word, and in which file of a template each of them goes.
---

# From Word to a template

Your company has a Word template, and reports should look like it. Pagestone reads no Word files, so you carry
the values over by hand: a handful of colours, a font, the margins, the logo and two lines of text. Each
of them has one place in a [template](../concepts/templates.md#your-own-templates).

An AI model can [write the first draft](#ai) for you.

## What you need { #need }

- The [npm package](quick-start.md#install).
- Your Word template, open in Word. The names of menus below are those of Word for Windows and may differ
  in yours.
- The logo as a file, best as an SVG. Your design or marketing team has it. The picture in the Word file
  is often too coarse for print.

## 1. Note the values { #values }

| What | Where Word shows it | Where it goes |
| --- | --- | --- |
| main colour | select a heading, then **Font Colour > More Colours > Custom**: red, green and blue | `design.json`: `color.accent`; the headings (`color.text.heading`), the lines of diagrams (`color.diagram.border`) and the first colour of charts take it from there |
| more colours | the same for other coloured parts | `design.json`: `color.chart.2` and on |
| text colour | the same for a line of text | `design.json`: `color.text.default` |
| font | select a line of text, then the font box on **Home** | `design.json`: `font.family.body` |
| text size | the size box beside it | `design.json`: `font.size.body`, and `h1`, `h2`, `h3` for headings |
| margins | **Layout > Margins > Custom Margins** | `design.json`: `page.margin` |
| paper | **Layout > Size** | `design.json`: `page.width` and `page.height`, when it is not A4 |
| logo | the file you got | `logo.svg`, `logo.png` or `logo.jpg` |
| header and footer | double-click the top or the foot of a page | `template.json`: `header` and `footer` |

## 2. Make the template { #make }

In an empty folder:

```bash
pagestone template new acme
```

This writes the folder `acme` with `design.json` and a placeholder logo. Put your logo in its place, under
the name `logo.svg`; with a `logo.png` or `logo.jpg`, delete the placeholder.

Does your Word template have a cover with a coloured panel and coloured tables? Then start from
`pagestone template example` instead, and change the files of its folder `company` in the same way.

## 3. Enter colours, font and margins { #design }

Replace `acme/design.json` with this, then put your own values in:

```json
{
  "$schema": "https://pagestone.dev/schemas/tokens-1.json",
  "schemaVersion": 1,
  "tokens": {
    "color": {
      "$type": "color",
      "accent": { "$value": { "colorSpace": "srgb", "components": [0.122, 0.306, 0.475] } },
      "text": {
        "default": { "$value": { "colorSpace": "srgb", "components": [0.149, 0.149, 0.149] } },
        "heading": { "$value": "{color.accent}" }
      },
      "chart": {
        "2": { "$value": { "colorSpace": "srgb", "components": [0.957, 0.694, 0.514] } }
      },
      "diagram": {
        "border": { "$value": "{color.accent}" }
      }
    },
    "font": {
      "family": { "body": { "$type": "fontFamily", "$value": ["Inter", "DejaVu Sans"] } },
      "size": {
        "$type": "dimension",
        "body": { "$value": { "value": 11, "unit": "pt" } },
        "h1": { "$value": { "value": 20, "unit": "pt" } },
        "h2": { "$value": { "value": 16, "unit": "pt" } },
        "h3": { "$value": { "value": 13, "unit": "pt" } }
      }
    },
    "page": {
      "margin": {
        "$type": "dimension",
        "top": { "$value": { "value": 30, "unit": "mm" } },
        "bottom": { "$value": { "value": 25, "unit": "mm" } },
        "inside": { "$value": { "value": 25, "unit": "mm" } },
        "outside": { "$value": { "value": 20, "unit": "mm" } }
      }
    }
  }
}
```

- **Colours**: Word shows red, green and blue from 0 to 255. Divide each by 255. So 31, 78, 121 becomes
  0.122, 0.306, 0.475. The main colour stands once, as `accent`: `"{color.accent}"` points to it, and the first colour
  of charts follows it by itself. Are your headings in another colour? Give `text.heading` a colour like the others.
- **Margins**: `inside` is the left one and `outside` the right one. Word shows centimetres or inches, so
  2.5 cm is 25 `mm`. The header and the footer stand inside the top and the bottom margin.
- **Font**: this design keeps Inter, which Pagestone brings. `DejaVu Sans` behind it, also from Pagestone, prints
  symbols Inter lacks, such as ≥ and the check mark. Without it, they come from a font of the machine that prints. For your
  company's own font, see the next step.

What you leave out keeps Pagestone's neutral look.
[Design token names](../reference/design-tokens.md) lists everything you can set.

## 4. Add your font { #font }

Skip this step to print in Inter.

A PDF carries its fonts with it, so Pagestone needs the font's files: one for regular and one for bold. Ask
whoever looks after your fonts whether the licence allows you to embed them in PDFs. This holds
for the fonts that come with Word too.

Put the files into a folder, such as `fonts`, and tell Pagestone where it is:

=== "Linux, macOS"

    ```bash
    export PAGESTONE_FONTS_DIR="$PWD/fonts"
    ```

=== "Windows"

    ```powershell
    $env:PAGESTONE_FONTS_DIR = "$PWD\fonts"
    ```

Then replace the line `"family"` in `design.json`. Write the name as Word's font box shows it. Characters
your font lacks print in the fonts Pagestone brings, without naming them:

```json
"family": { "body": { "$type": "fontFamily", "$value": ["Corporate"] } },
```

[Your own fonts](../concepts/fonts.md#your-own-fonts) says which files work.

## 5. Add the header and the footer { #lines }

Save this as `acme/template.json`, with your own text:

```json
{
  "description": "Reports in the company design of Acme",
  "header": { "logo": "left", "text": "Internal" },
  "footer": { "text": "Acme Ltd, 1 Example Street, Exampletown" }
}
```

With `"left"`, the logo stands at the top left, with the `text` of the header, here `Internal`, beside it. The report's
title stands at the top right. With `true`, they change sides, and `false` prints no logo. Leave the `text` out when
you have none.

The text of the `footer` stands at the foot on the left, and the page number on the right. Each text is one line.
Word's fields, such as a date or a file name, have no counterpart here: the report's title and the page number print by
themselves.

## 6. Compare and adjust { #compare }

```bash
pagestone template preview acme
```

Open `acme-preview.pdf` beside a document from Word. Change a value, run the command again and compare. The
two will look alike, not the same: Word and Pagestone break lines and space paragraphs differently.

What no value can say, such as headings in capitals or a line under the title, is a CSS rule in
`layout.css`. The [example `company`](own-template.md#start) has such rules to copy from. They reach only reports that
print with this template, while its colours, fonts, logo, header and footer can reach
[every report](company-design.md), whatever layout it names.

## 7. Check and use it { #use }

```bash
pagestone template check acme
```

When it says that the template can be used, [print your reports with it](own-template.md#print), or
[give it and your font to a server](company-design.md).

## Let an AI model write the first draft { #ai }

An AI model that reads files can do steps 3 and 5 for you. What you give it goes to that model's provider. So use a
page without confidential content, and ask first if your company has rules for this.

Write a finished template, which shows the model the format:

```bash
pagestone template example --dir example
```

Give the model these files:

- your Word page, saved as a PDF, or the [values you noted](#values). Noted values are exact; a model only
  estimates colours and sizes from a page
- `design.json`, `template.json` and `layout.css` from the folder `example/company`

Then send it this prompt, with your own name for `acme`:

```text
Write a Pagestone template named "acme" that looks like the attached Word page or the noted values.
The attached design.json, template.json and layout.css are a finished template of another company:
they show the format.

- Write design.json and template.json. Write layout.css only for what these two cannot say.
- Use only names of design tokens from https://pagestone.dev/reference/design-tokens/.
  If you cannot open that page, use only the names in the attached design.json.
- A colour is red, green and blue from 0 to 1: divide each value from 0 to 255 by 255.
- Write the main colour once, as color.accent. Set color.text.heading and color.diagram.border
  to "{color.accent}", and leave color.chart.1 out: it follows color.accent.
- Set font.family.body to ["Inter", "DejaVu Sans"]: the second prints symbols the first lacks.
  Tell me which font the Word page uses.
- Do not guess: list every value you could not read or only estimated.
```

Save its files in the folder `acme` of [step 2](#make), with your own logo. Then let Pagestone say whether the draft
holds: [`template check`](#use) names the mistakes in the files, and [`template preview`](#compare) shows the result to
compare with Word. Correct the values the model estimated.
