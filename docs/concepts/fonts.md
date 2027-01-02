---
title: Fonts
description: Which fonts come with Pagestone, how an operator adds the company's own as TTF, OTF, WOFF or WOFF2 files, what prints where a font lacks a weight or a character, and which fonts diagrams and drawings take.
---

# Fonts

Every PDF carries the fonts it prints in, so it looks the same on every machine. Pagestone
[brings fonts](#the-bundled-fonts), and the operator can [add their own](#your-own-fonts). A design picks
one by its family, in a [`fontFamily` token](design-tokens.md#the-format) such as `font.family.body`.

## Your own fonts

The setting `fonts.dir`, or the variable `PAGESTONE_FONTS_DIR`, names a folder with font files. Put one
file for each weight into it, as TTF, OTF, WOFF or WOFF2:

```text
fonts/
  Corporate-Regular.ttf
  Corporate-Bold.ttf
```

Then name the family in the `design.json` of the [default
template](../reference/templates.md#the-default-template), so that every report prints in it:

```json
{
  "schemaVersion": 1,
  "tokens": {
    "font": { "family": { "body": { "$type": "fontFamily", "$value": ["Corporate"] } } }
  }
}
```

What your font lacks prints in the [bundled fonts](#a-character-the-font-lacks), which you need not name. The design of any other
[template](templates.md#fonts) may name your font too. A
family that only the CSS of a template names prints in another font. Text, tables, charts and diagrams print in the font and are
measured in it, so a wide font gets the room it needs. Each PDF embeds the characters it prints.

**The licence must allow it.** You embed the font in every PDF you hand on. Many licences for an office or
for a website do not cover that. Ask for the right to embed the font in documents that a server makes.

### What counts as a font

- **The name in the file counts, not the file's name.** It is the family a font menu shows. Capital and
  small letters make no difference. The weight and whether it is italic come from the file too.
- **Static fonts only.** A variable font, which holds all weights in one file, is refused, and so is a
  collection (TTC). Most families also come as one file for each weight.
- **One file for each weight and style.** When two files have the same, the first prints, and the log names
  the other.
- **Other files are left alone**, such as the licence. So are folders in the folder.

TTF, WOFF and WOFF2 go into the PDF as fonts. An OTF font with PostScript outlines goes into it as drawings
of its characters (Type 3). It prints the same and its text can be searched, but some programs show it
less sharply on a screen. Where you have the choice, take the TTF.

### A weight the family lacks

Reports print in regular and bold. Without a bold file, bold text prints in the regular one, thickened.
Without a regular file, all text prints in the bold one. The server's log says so once, with the event
`font_note`. Italic text prints in the italic file, or in a slanted form of the upright one.

### A character the font lacks

It prints in a [bundled font](#the-bundled-fonts): a Polish letter in Inter, a check mark in DejaVu Sans. You
need not name these in the design. They stand behind your font, before any other family of the list.

### A file that cannot be used

It stops neither the server nor the other fonts. The message names the file and the reason: in the server's
log, and in what `pagestone render` and `pagestone validate` write to standard error.

- **It was fine before:** its last good state prints on.
- **It is new:** a template that needs it is [broken](../reference/templates.md#a-broken-template) until the font is
  there.

A running server takes over a font that is added or replaced
([changing files](folders.md)). A file that is deleted while a template still needs its family
prints on, as part of the template's last good state.

### A folder that cannot be read

A server starts also when the folder is missing or cannot be read, such as a volume that is not mounted.
The log names `fonts.dir` and the reason, with the event
[`font_broken`](../reference/operations.md#events). When the folder is back, the server takes it over
without a restart.

- **With [`storage.dir`](folders.md#after-a-restart):** the fonts the server kept there print.
- **Without it:** the fonts are missing. A template that needs one is
  [broken](../reference/templates.md#a-broken-template) until the folder is back, and if it is the default template,
  every print fails. With other templates, reports print.

For a command of the command line, such a folder is a wrong setting, with exit code 2.

### The limits

| What | At most |
| --- | --- |
| font files in the folder | 64 |
| one file | 8 MiB |
| all files together | 24 MiB |
| a file that diagrams and SVG drawings print in | 1 MiB |
| the copies of these files in all diagrams and drawings of one report | 8 MiB |

These are fixed. Each document Chromium prints holds all files of the families it prints a character in, so
keep only the weights you need. A smaller file also makes each render faster: WOFF2 is the smallest.

A request brings no font files, but the design it [sends](templates.md#a-look-for-one-print) may name the operator's fonts.

## The bundled fonts

Pagestone brings Inter for text and JetBrains Mono for code, each in its regular and bold faces.
Each comes in its Latin and Latin Extended subsets, which cover the languages of Western, Central
and Northern Europe. No italic face is bundled, so italic text prints in a slanted form of the
regular face. They are installed with Pagestone from the
[Fontsource](https://fontsource.org/) packages, under the SIL Open Font License, and the
stylesheet embeds them as `data:` addresses: the print page loads nothing else.

Arrows, check marks, shapes and maths operators such as `≥` are not in these subsets, nor are the
letters of other scripts. They print in DejaVu Sans, regular and bold, which the default design
names after Inter and after JetBrains Mono. It has Greek, Cyrillic, Armenian, Georgian and Hebrew
letters, about 165 Arabic characters, and about 1,900 symbols such as arrows and shapes. In code,
these characters break the column grid: DejaVu Sans is not a monospace font. Its
[licence](https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE) allows commercial use,
changes and redistribution. A document gets the symbol font, about 950 KB of HTML, only when it
prints a character Inter has no glyph for. That character may be in the report's text or in the
template's files, written as itself or as a reference such as `&rarr;` or `\2192` in CSS.

## A font without a file

A `fontFamily` token prints in the first family of its list that the document embeds or the machine
has. A document embeds `Inter`, `JetBrains Mono` and, of the operator's fonts its design names, those it
prints a character in; `DejaVu Sans` only for a character they lack. Any other family, a generic one
such as `sans-serif` included, comes from the machine where it has one. So a design whose list starts with another
family, `DejaVu Sans` included, would print differently from machine to machine. It makes its template
[broken](../reference/templates.md#a-broken-template), and the message names the font and those you can use. A request that
[sends such a design](templates.md#a-look-for-one-print) is refused with the same message.

Only the first family of a list has to be there. In a list without a font of the operator, such as `["Inter"]`, name
`DejaVu Sans` after the others to keep the symbols.

## Characters no font has

No bundled font has Chinese, Japanese, Korean, Thai or Devanagari letters. DejaVu Sans has only a
few emoji, and lacks some symbols such as `ⓘ` or `⏱`. Add [a font](#your-own-fonts) that has them, and name
it in the design, also after another one.

Without it, such a character prints in a font of the machine where it has one. The
[container image](../getting-started/container.md) brings no other font. There it prints as a
missing-glyph sign. So the report prints differently from machine to machine. A render or a check of it
warns with [`text-glyph-missing`](../reference/problems.md#text-glyph-missing), which says how many such
characters it prints, never which.

## Diagrams and drawings

A diagram and an [SVG drawing](svg.md) are images, and an image sees none of the report's fonts. So each
carries a copy of those its text uses:

- **Inter**, in the subsets it needs. That adds about 85 KB of HTML per image for Latin text, and about
  210 KB when its text also uses Latin Extended.
- **The operator's font** of the body text, up to 1 MiB for each weight. A diagram takes it by itself, a
  drawing where its text names it, such as `font-family: Corporate`. With a larger file, diagrams are
  measured and printed in Inter instead, and the log says so at the start.

All copies in one report may have 8 MiB together. Pagestone adds them up before it draws the first: the
regular and the bold file of each family the drawings print in, once for each diagram and for each
SVG that names it. When a family is too large, all diagrams and drawings of the report print without it, in
another font of the design that fits or in Inter, unless the machine has the font installed. Text, tables and charts keep the font, and the
request gets the warning [`report-fonts-too-large`](../reference/problems.md#report-fonts-too-large).

Smaller files leave room for more drawings. An example, for a font with 3,000 characters:

| Files, regular and bold | Size together | Diagrams in one report |
| --- | --- | --- |
| TTF, 1 MiB each | 2 MiB | 4 |
| WOFF2 | 630 KB | 13 |
| WOFF2 with only Latin letters | 150 KB | 56 |

A symbol such as `→`, `✓` or `≥`, and a Greek, Cyrillic or Hebrew letter, prints in a font of the machine
there, unless the operator's font has it. The symbol font is too large to embed in every image.
[#201](https://github.com/eizedev/pagestone/issues/201) is about embedding only the glyphs an image uses.
Where a symbol in a drawing must look the same everywhere, convert that text to paths. Text in any other
font prints in a font of the machine too.

A [chart](charts.md#fonts) is no image: it takes the fonts of the page.
