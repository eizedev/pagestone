---
title: Your company design for every report
description: Give every report of a server or the command line your company's look - put your template into a folder, set two settings, and print a first report.
---

# Your company design for every report

With a [template](../concepts/templates.md) of yours as the default one, every report has your colours, your
logo and your font. Nobody who sends a report has to do anything for it. This page is for whoever runs
Pagestone: the [npm package](quick-start.md#install) or the [container image](container.md).

## 1. Put the template in place { #template }

Make a folder `templates`, and put your template's folder into it, here `company`. You have none yet? Take the
finished one and [make it yours](own-template.md#change):

```bash
pagestone template example --dir templates
```

Without the npm package, copy the folder
[`company`](https://github.com/eizedev/pagestone/tree/main/examples/templates/company) from the repository.

## 2. Set it { #settings }

=== "Command line"

    ```bash
    export PAGESTONE_TEMPLATES_DIR="$PWD/templates"
    export PAGESTONE_TEMPLATES_DEFAULT=company
    ```

=== "Server with npm"

    Set the same variables where the server starts, or put them into its
    [configuration file](../reference/configuration.md#where-the-settings-come-from). A relative path
    counts from that file's folder:

    ```json
    {
      "templates": { "dir": "templates", "default": "company" },
      "storage": { "dir": "storage" }
    }
    ```

=== "Container"

    Mount the folders, not single files, so that the server sees a new version. Put `templates` beside
    `compose.yaml`, and add these lines to the service's `volumes` and `environment`, which the file already has:

    ```yaml
        volumes:
          - ./templates:/templates:ro
          - storage:/var/lib/pagestone/storage
        environment:
          PAGESTONE_TEMPLATES_DIR: /templates
          PAGESTONE_TEMPLATES_DEFAULT: company
          PAGESTONE_STORAGE_DIR: /var/lib/pagestone/storage
    ```

    Add the volume's name, `storage:`, to the `volumes` at the end of the file, beside `jobs:`.

    The container's user 10001 must be able to read all files.

Does the template name a font of your own? Make the folder `fonts` beside `templates`, put the
[font's files](../concepts/fonts.md#your-own-fonts) into it, and set it in the same place:
`PAGESTONE_FONTS_DIR="$PWD/fonts"` on the command line, or `"fonts": { "dir": "fonts" }` in the configuration file.
A container needs the volume `./fonts:/fonts:ro` and `PAGESTONE_FONTS_DIR: /fonts`. Make the folder before you set
it: a command stops at one that does not exist.

In the storage folder, the server keeps the last good state of these files for
[its next start](../concepts/folders.md#after-a-restart). Only the server writes to it.

Restart the server once, so that it reads the new settings. A container gets them only when it is made
again: run the `docker compose` line with `up --detach` you started it with, not `restart`.

## 3. Print a report { #print }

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

The cover shows your logo, the bars have your colour. A server prints the same PDF from the same request.

## When you change the template { #change }

Save the files. A running server takes it over within about 20 seconds, and the next report has the
new look ([changing files](../concepts/folders.md)). Font files work the same way.

After a mistake in a file that was fine before, the server goes on with the last good state. Its log names
the file, the place and the reason. A new file with a mistake has no such state, and neither has any file
after a restart without the storage folder. Every report
then fails until you correct it: none leaves without your look unnoticed. A
[broken logo](../reference/templates.md#a-broken-logo) stops only the reports that show it.

[Check a changed copy](own-template.md#check) before you bring it to a server.

## More { #more }

- **One customer looks different:** a template can [build on yours](own-template.md#customers).
- **One print looks different:** a request can [send a design of its own](../concepts/templates.md#a-look-for-one-print),
  over your template.
- **Your name:** the [branding](../reference/branding.md) replaces Pagestone's name on the service and in
  each PDF's metadata.
- **Which look wins:** [the order of the look](../concepts/templates.md#the-order-of-the-look).
