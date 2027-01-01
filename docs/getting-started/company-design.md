---
title: Your company design
description: Give every report of a server or the command line your own colour, font size and logo, from an empty folder to the first PDF - with one design file, one logo file and two settings.
---

# Your company design

Two files and two settings give every report your look: a design and a logo. Nobody who sends a
report has to do anything for it. A report that brings a design or a logo of its own still prints
with its own.

You need an installed Pagestone: the [npm package](quick-start.md#install) or the
[container image](container.md).

## 1. Write the design { #design }

Make a folder, such as `company`, and put the file `design.json` into it. This one changes the accent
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
first. The logo stands on every [cover](../reference/layout-blocks.md#cover) that has none of its own.

## 3. Set both { #settings }

=== "Command line"

    ```bash
    export PAGESTONE_DESIGN_FILE="$PWD/company/design.json"
    export PAGESTONE_BRANDING_LOGO="$PWD/company/logo.svg"
    ```

=== "Server with npm"

    Set the same two variables where the server starts, or put them into its
    [configuration file](../reference/configuration.md#where-the-settings-come-from). A relative path
    counts from that file's folder:

    ```json
    { "design": { "file": "company/design.json" }, "branding": { "logo": "company/logo.svg" } }
    ```

=== "Container"

    Mount the folder, not the single files, so that the server sees a new version. Add to the service
    in `compose.yaml`:

    ```yaml
        volumes:
          - ./company:/company:ro
        environment:
          PAGESTONE_DESIGN_FILE: /company/design.json
          PAGESTONE_BRANDING_LOGO: /company/logo.svg
    ```

    The container's user 10001 must be able to read both files.

Restart the server once, so that it reads the new settings.

## 4. Print a report { #print }

Save this as `first.json`. It names no design and no logo:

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

The cover shows your logo, and the bars have your colour. A server prints the same PDF from the same
request.

## When you change the design { #change }

Save the file. A running server takes it over within about 20 seconds, and the next report has the
new look ([changing files](../concepts/folders.md)). A mistake in the file stops nothing: the server
goes on with the last good design, and its log names the file, the place and the reason.

`pagestone validate first.json` checks the design before you bring it to a server: with a mistake in it,
it names every problem and ends with exit code 1.

## More { #more }

- **A layout of your own:** write a [template](../concepts/templates.md#your-own-templates) and make
  it the [default template](../reference/templates.md#the-default-template).
- **Your name:** the [branding](../reference/branding.md) replaces Pagestone's name on the service and in
  each PDF's metadata.
- **Which design wins:** [the order of the designs](../concepts/design-tokens.md#the-order-of-the-designs).
