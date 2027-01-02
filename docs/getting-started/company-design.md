---
title: Your company design
description: Give every report of a server or the command line your own colour, font and logo, from an empty folder to the first PDF - with a template of one design file and one logo, your font files and three settings.
---

# Your company design

A few files and three settings give every report your look: a design, a logo and your font. Together they are a
[template](../concepts/templates.md), here named `company`. Nobody who sends a report has to do anything for it.

You need an installed Pagestone: the [npm package](quick-start.md#install) or the
[container image](container.md).

## 1. Write the design { #design }

Make a folder `templates` with a folder `company` in it, and put the file `design.json` into `company`. This one changes the accent
colour, the first colour of the charts and the size of the text:

```json
{
  "$schema": "https://pagestone.dev/schemas/tokens-1.json",
  "schemaVersion": 1,
  "tokens": {
    "color": {
      "$type": "color",
      "accent": { "$value": { "colorSpace": "srgb", "components": [0.69, 0.14, 0.29] } },
      "chart": {
        "1": { "$value": { "colorSpace": "srgb", "components": [0.69, 0.14, 0.29] } }
      }
    },
    "font": {
      "size": { "body": { "$type": "dimension", "$value": { "value": 10.5, "unit": "pt" } } }
    }
  }
}
```

A colour is red, green and blue from 0 to 1: divide each value of `#b0244a` by 255. Everything you
leave out keeps Pagestone's neutral look. [Design token names](../reference/design-tokens.md) lists
all you can set.

## 2. Add the logo { #logo }

Put your logo beside it as `logo.svg`, a PNG or a JPEG works too. Convert the text in an SVG to paths
first. The logo stands on every [cover](../reference/layout-blocks.md#cover) that has none of its own. A
[header or footer](../concepts/templates.md#header-and-footer) can show it on the other pages too.

## 3. Add your font { #font }

Skip this step to print in the bundled font, Inter.

Make the folder `fonts` beside `templates`, and put your font's files into it, one for regular and one for bold. TTF, OTF,
WOFF and WOFF2 work, a variable font does not. Its licence must allow you to embed it in the PDFs you hand
on.

Then name its family in `design.json`, in the group `font`, before `size`. Write it as a font menu shows
it, here `Corporate`:

```json
"family": { "body": { "$type": "fontFamily", "$value": "Corporate" } },
```

A character your font lacks, such as a check mark, prints in a bundled one
([fonts](../concepts/fonts.md#your-own-fonts)).

## 4. Set them { #settings }

=== "Command line"

    ```bash
    export PAGESTONE_TEMPLATES_DIR="$PWD/templates"
    export PAGESTONE_TEMPLATES_DEFAULT=company
    export PAGESTONE_FONTS_DIR="$PWD/fonts"
    ```

=== "Server with npm"

    Set the same variables where the server starts, or put them into its
    [configuration file](../reference/configuration.md#where-the-settings-come-from). A relative path
    counts from that file's folder:

    ```json
    {
      "templates": { "dir": "templates", "default": "company" },
      "fonts": { "dir": "fonts" },
      "storage": { "dir": "storage" }
    }
    ```

=== "Container"

    Mount the folders, not single files, so that the server sees a new version. Put `templates` and `fonts` beside
    `compose.yaml`, and add these lines to the service's `volumes` and `environment`, which the file already has:

    ```yaml
        volumes:
          - ./templates:/templates:ro
          - ./fonts:/fonts:ro
          - storage:/var/lib/pagestone/storage
        environment:
          PAGESTONE_TEMPLATES_DIR: /templates
          PAGESTONE_TEMPLATES_DEFAULT: company
          PAGESTONE_FONTS_DIR: /fonts
          PAGESTONE_STORAGE_DIR: /var/lib/pagestone/storage
    ```

    Add the volume's name, `storage:`, to the `volumes` at the end of the file, beside `jobs:`.

    The container's user 10001 must be able to read all files.

Leave the line for the fonts out when you have none: a command stops at a folder that does not exist, and
a server's log reports it at each start.

In the storage folder, the server keeps the last good state of these files for
[its next start](../concepts/folders.md#after-a-restart). Only the server writes to it.

Restart the server once, so that it reads the new settings. A container gets them only when it is made
again: run the `docker compose` line with `up --detach` you started it with, not `restart`.

## 5. Print a report { #print }

Save this as `first.json`. It names no template and no logo:

```json
{
  "schemaVersion": 1,
  "report": {
    "schemaVersion": 1,
    "title": "Our first report",
    "sections": [
      { "blocks": [{ "type": "cover", "title": "Our first report" }] },
      {
        "title": "Requests",
        "blocks": [
          {
            "type": "chart",
            "chart": "bar",
            "data": "requests",
            "category": "month",
            "series": [{ "column": "count", "label": "Requests" }]
          }
        ]
      }
    ]
  },
  "data": [
    {
      "name": "requests",
      "format": "csv",
      "content": "month,count\nJanuary,120\nFebruary,180\n",
      "types": [{ "column": "count", "type": "number" }]
    }
  ]
}
```

```bash
pagestone render first.json --output first.pdf
```

The cover shows your logo, the bars have your colour, and the text prints in your font. A server prints the same PDF from the same
request.

## When you change the design { #change }

Save the file. A running server takes it over within about 20 seconds, and the next report has the
new look ([changing files](../concepts/folders.md)). The logo and the fonts work the same way.

After a mistake in a file that was fine before, the server goes on with the last good state. Its log names
the file, the place and the reason. A new file with a mistake has no such state, and neither has any file
after a restart without the storage folder. Every report
then fails until you correct it: none leaves without your look unnoticed.

`pagestone validate first.json` checks the design before you bring it to a server: with a mistake in it,
it names what is wrong and ends with exit code 1. Run it again after a correction: one mistake can hide another.
`pagestone render first.json --template ./new/company` prints with a changed copy of the folder, without a setting.

## More { #more }

- **One customer or kind of report looks different:** make a template that
  [extends](../concepts/templates.md#extending-a-template) `company` and holds only what differs.
- **More than colours and a logo:** add CSS, pictures or a layout to the
  [template](../concepts/templates.md#your-own-templates).
- **Your name:** the [branding](../reference/branding.md) replaces Pagestone's name on the service and in
  each PDF's metadata.
- **Which look wins:** [the order of the look](../concepts/templates.md#the-order-of-the-look).
