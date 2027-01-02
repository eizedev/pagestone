---
title: Reports on the server
description: Keep the description of a report on the server and let callers send only its name, its values and its data - from a draft request to a description, the folder and its rules, the list of reports, and how to rename a value or a column.
---

# Reports on the server

A request usually holds the whole report. For a report that prints every month from the same
description, the operator can keep that description on the server. A caller then sends the report's
name, its [values](values.md) and its [data](data.md), and every print looks the same. People can also
[upload reports of their own](uploaded-reports.md), if the operator lets them
([uploads or a folder](uploads-setup.md#uploads-or-a-folder)):

```json
{
  "schemaVersion": 1,
  "report": "monthly-sla",
  "values": { "customer": "Example Ltd", "status": "met" },
  "data": [{ "name": "sla", "format": "csv", "content": "service,uptime\nWeb,99.95\nMail,99.98\n" }]
}
```

It prints what the whole request would print. The name works wherever a request goes: a render, a
check, a [job](../reference/rest-api.md#jobs) with its webhook, the [MCP tools](../reference/mcp.md)
and the [command line](../reference/cli.md#a-report-by-its-name).

## From a draft to a description

Write the report as a whole request first, and check it until it prints as it should. Then make its
description, a file named after the report, here `monthly-sla.json`:

1. Copy the request.
2. Remove `values` and `failOn`, and the `content` of each data set.
3. Add `description`: what the report shows, for whoever picks it from the [list](#the-list).
4. Say what the data must have: the `types` of its columns, `required` for those that may not be
   empty, and `minRows` ([data](data.md#data-sets-in-a-request)).

```json
{
  "$schema": "https://pagestone.dev/schemas/description-1.json",
  "schemaVersion": 1,
  "description": "Availability per service for one month.",
  "report": {
    "schemaVersion": 1,
    "title": "SLA report for {{customer}}",
    "values": [
      { "name": "customer", "type": "text", "description": "The customer's name" },
      { "name": "status", "type": "text", "description": "Whether the target was met" }
    ],
    "sections": [
      {
        "blocks": [
          {
            "type": "text",
            "format": "markdown",
            "content": {
              "value": "status",
              "texts": { "met": "We met the target.", "missed": "We **missed** the target." }
            }
          },
          { "type": "table", "data": "sla" }
        ]
      }
    ]
  },
  "template": "report",
  "locale": { "tag": "en-GB" },
  "data": [
    {
      "name": "sla",
      "format": "csv",
      "minRows": 1,
      "types": [
        { "column": "service", "type": "text", "required": true },
        { "column": "uptime", "type": "number", "required": true }
      ]
    }
  ]
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `schemaVersion` | yes | `1` |
| `description` | yes | what the report shows, in the list of reports |
| `report` | yes | the [report](../reference/schemas.md#the-report), with the [named values](values.md) each request gives |
| `template` | no | the name of a [template](templates.md); a report on the server never holds the content of one |
| `locale` | no | as in a [request](../reference/schemas.md#the-render-request) |
| `data` | no | the data sets, each as in a request but without `content` |

Try it before it goes to the server. Put the file into a folder, here `reports`, and name the folder
in a variable:

```bash
export PAGESTONE_REPORTS_DIR=reports
pagestone reports
pagestone render --report monthly-sla --value customer="Example Ltd" --value status=met \
  --data sla=sla.csv --output sla.pdf
```

Print it once with each word a value may have. The check of the file does not see what a text that is
not picked would drop, such as a link ([one of several texts](values.md#pick-one-of-several-texts)).

## The folder

The setting `reports.dir`, or the variable `PAGESTONE_REPORTS_DIR`, names the folder with the
descriptions ([configuration](../reference/configuration.md#the-reports)). Its rules:

- Each file is one report, and its name without `.json` is the report's name. It starts with a
  lower-case letter or a digit, then holds only those, `-`, `_` and dots, at most 64 characters. The
  name `versions` is reserved.
- A folder in it is an area, and its name comes first: `monitoring/sla-report.json` is the report
  `monitoring/sla-report`. An area's name follows the same rule. A folder in an area is left out.
- Only `.json` files count. Any other file and a name that starts with a dot are left out.
- A link may lead to a file elsewhere in the folder. So a Kubernetes ConfigMap works as a volume: its
  files are links into a folder whose name starts with a dot. A link that leads out of the folder is
  never read.
- The server loads the first 256 files by name from this folder. A file has at most 16 MiB, and all of them together at
  most 64 MiB, which the server keeps in memory. What is over a limit is not loaded.
- A running server [takes changes over](folders.md) within about 20 seconds. A command of the command
  line reads the folder when it starts.

The server checks each file as far as it can without values and data:

- its JSON and its fields
- the name of its template and its locale
- the data sets its blocks name, and its placeholders
- that blocks which pick a text by the same value share a word for it

A description that uses `{{customer}}` and has no `values` has a problem too, though a whole request
prints such braces as text. If they are to print as they are, give the report an empty list,
`"values": []`.

A column that only a block names shows once data comes: declare it in `types` with `required`.

### A broken report

A file with a problem, or over a limit, is a broken report. It stops only itself: the server starts,
and every other report and request prints. The operator and the caller learn of it:

- The [log](../reference/operations.md#events) has an `error` line for each problem, with the event
  `report_broken`, the file and the place in it. Files beyond the first 256 share one line.
- A request that names the report fails with
  [`report-broken`](../reference/problems.md#report-broken), with the same problems and places. The
  [list](#the-list) leaves the report out. A report that was fine before still prints as it
  was ([a broken file](folders.md#a-broken-file)).
- `pagestone reports` names each problem after the list and ends with exit code 1. So check a file
  before you bring it to the server. It names [broken templates](../reference/templates.md#a-broken-template)
  too:

```text
pagestone: 1 report is broken and cannot be used. (report-broken)
  reports.dir, monthly-sla.json at /report/title: Uses a value the report does not declare. Value "custmer". Declare the value in the report's `values`, or correct the name here.
```

A report whose template is broken is not broken itself: it is in the list, and a request for it fails
with [`template-broken`](../reference/problems.md#template-broken) until the template is repaired.

Only a folder that is missing or cannot be read is a wrong setting, which stops the start.

### In a container

Mount the folder read-only and name its place in the container. With the
[Compose file](../getting-started/container.md#what-the-compose-file-sets), for a folder `descriptions`
beside that file:

```yaml
    volumes:
      - ./descriptions:/descriptions:ro
    environment:
      PAGESTONE_REPORTS_DIR: /descriptions
```

The variable `PAGESTONE_REPORTS` of the Compose file is not for descriptions: it names the folder with
the requests and data that the command line reads.

## Rendering a report by its name

With a name as its `report`, a request gives:

- `values`: every value the report declares.
- `data`: the content of each data set. An entry names the data set, its `format` and how it is
  written: `delimiter`, `decimal` and `header`. Where it leaves one out, the description's holds. In
  another `format` than the description's, only its `decimal` does. A data set whose content comes as
  an upload or with `--data` needs no entry.
- `template`: another [template](templates.md) than the report's, when this print has to look different, such as
  for one customer: a name, or a design sent [for this print](templates.md#a-look-for-one-print), over the report's template. The report itself stays as it is.
- `failOn`: only stricter, as in every request.

Everything else is the report's. A `locale`, and the `types` or `minRows` of a
data set, fail with [`report-field-fixed`](../reference/problems.md#report-field-fixed). The checks of
the description always hold, whatever a request says about its data.

What does not fit fails as `request-invalid` with an error for each problem:

| Code | What it means |
| --- | --- |
| [`report-unknown`](../reference/problems.md#report-unknown) | the server has no report of this name |
| [`report-broken`](../reference/problems.md#report-broken) | the report has a problem the operator has to correct ([a broken report](#a-broken-report)) |
| [`report-field-fixed`](../reference/problems.md#report-field-fixed) | the request sends something the report decides |
| [`report-data-unknown`](../reference/problems.md#report-data-unknown) | the request sends a data set the report does not have |
| `value-missing`, `value-type`, `text-choice-missing` | a value is missing or does not fit ([named values](values.md#limits-and-errors)) |

Data that lacks a column of the description's `types` fails with `data-option`. The message names the
column, and `path` points at the data set.

A `path` that starts with `/report/` points into the report on the server. The messages name the
report's own values, data sets and columns, also without
[`render.namesInProblems`](../reference/problems.md#names-in-problems): they are the operator's. Any
other column of the data stays unnamed.

## The list

A caller finds out what the server has, and what each report takes, with `GET /v1/reports`, the MCP
tool `list_reports` or `pagestone reports`:

```json
{
  "reports": [
    {
      "name": "monthly-sla",
      "description": "Availability per service for one month.",
      "values": [
        { "name": "customer", "type": "text", "description": "The customer's name" },
        { "name": "status", "type": "text", "description": "Whether the target was met", "oneOf": ["met", "missed"] }
      ],
      "data": [
        {
          "name": "sla",
          "format": "csv",
          "minRows": 1,
          "columns": [
            { "column": "service", "type": "text", "required": true },
            { "column": "uptime", "type": "number", "required": true }
          ]
        }
      ]
    }
  ]
}
```

- `oneOf` stands with a value that picks a text: the words it may be. Where several blocks pick by one
  value, it holds the words all of them have.
- `columns` holds the columns the description declares in `types`. A column that only a block names is
  not in it, so declare each column a report relies on.
- Without reports, the list is empty.

Everyone who may render sees every report of `reports.dir` and may print it: these have no rights per
report. So put nothing into such a description that not every caller may read.

On a server that takes [uploaded reports](uploaded-reports.md), the list also holds those the caller may print.
Each has its `version`, `updatedAt`, whether it is `shared`, and whether it is `mine`. Who manages
reports also sees the `owner` of each. `broken`, with the reason, marks one that does not print; only its owner
and who manages reports see it. Two more fields can stand beside `reports`: `private`, for who manages reports, with the name and owner of others'
private ones and `broken` where one does not print, and `"incomplete": true` when uploaded reports could not be read. `?area=sales` on REST gives
the reports of one area only.

## Renaming a value or a column

A name in a description is what callers send, so a changed name breaks them. Bring it in beside the
old one:

1. Copy the file to a new name, such as `monthly-sla-2.json`, and rename the value or the column in
   the copy.
2. Put the copy into the folder. Soon both reports are in the list.
3. Move the callers to the new name, one after the other. The
   [log](../reference/operations.md#lines) names the report of each request, so it shows who still
   uses the old one.
4. Delete the old file.

A new required value or column breaks callers in the same way. A changed text, block or design does
not: change the file.
