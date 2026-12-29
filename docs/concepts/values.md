---
title: Named values
description: One report for many customers and months - declare named values such as a customer, a period or a target, put them into any text or key figure, and send them with each request.
---

# Named values

A report that prints every month, or for every customer, stays the same but for a few words and
numbers. Declare those as named values. The report then holds `{{customer}}` where the customer's
name goes, and each request gives the name.

```json
{
  "schemaVersion": 1,
  "values": { "customer": "Example Ltd", "period": "December 2026", "uptime": "99.87", "target": 99.9 },
  "report": {
    "schemaVersion": 1,
    "values": [
      { "name": "customer", "type": "text", "description": "The customer's name" },
      { "name": "period", "type": "text", "description": "The month, such as December 2026" },
      { "name": "uptime", "type": "number", "number": { "style": "percent", "digits": 2 } },
      { "name": "target", "type": "number", "number": { "style": "percent", "digits": 2 } }
    ],
    "title": "SLA report for {{customer}}",
    "sections": [
      {
        "title": "{{period}}",
        "blocks": [
          {
            "type": "kpi",
            "label": "Uptime",
            "value": "{{uptime}}",
            "target": { "value": "{{target}}", "label": "Target" }
          },
          {
            "type": "text",
            "format": "markdown",
            "content": "Your services were up **{{uptime}}** of the time in {{period}}."
          }
        ]
      }
    ]
  }
}
```

The key figure and the sentence both print `99.87%`. The command line can give the values beside
the file, with [`--value` and `--values`](../reference/cli.md#named-values), so one file serves
every customer.

## Declare a value

`report.values` lists the values, at most 100.

| Field | Required | What it is |
| --- | --- | --- |
| `name` | yes | the name in the placeholder: letters, digits, `_` and `-`, starting with a letter or a digit, at most 64 characters |
| `type` | yes | `text`, `number` or `date` |
| `number` | no | only for a `number`: how it prints, as a [number format](../reference/formats.md#number-formats) |
| `date` | no | only for a `date`: how it prints, as a [date format](../reference/formats.md#date-formats) |
| `description` | no | what the value is, for whoever sends it; a render ignores it |

A report that declares no values prints `{{ name }}` as text.

## Types

| Type | The request gives | It prints |
| --- | --- | --- |
| `text` | a JSON text of at most 10,000 characters | as sent |
| `number` | a number, or an [exact decimal as text](../reference/formats.md#exact-numbers) such as `"1234.50"` | in the locale of numbers |
| `date` | a text such as `"2026-12-31"` or `"2026-12-31T14:30"` | in the locale of dates |

- A month with its year, such as `December 2026`, is a text.
- A request gives every value the report declares. There are no defaults.
- Pagestone calculates and compares nothing with a value but a key figure and its target.

## Where a value stands

Write `{{name}}`, with or without spaces inside the braces. A value can stand in every text the
report prints from its description:

- the titles of the report and its sections, headings and text blocks
- a cover's title, subtitle and details, addresses and key-value pairs
- the labels of a block, the titles of a chart and its axes, the descriptions and units of line
  items, and the alternative text of a picture
- the labels of the values and the fields in a pivot's `view`

As the `value` of a [key figure](../reference/blocks.md#key-figure) or its target, a placeholder stands
alone and names a `number`. It stays a number there: the format and the comparison with the target
work as with a number in the report.

**A block's own format wins** over the declared one. A key figure without a `number` takes the format
its value declares, else its target's, for both and the deviation. A key-value pair with a `number` or a
`date` whose `value` is one placeholder reads the value as it was sent. In a text, a value always
prints in its declared format.

No value goes into the source of a [diagram](diagrams.md), where `{{text}}` draws a shape, into a
drawing, into the [data](data.md), or into the name of a data set or a column.

## A value is data

A value prints as you sent it. Pagestone puts it into a text block after it read the Markdown or
HTML, so `**bold**` or `<b>` in a value prints as those characters. A value that looks like a
placeholder is not filled in again. To print braces in a report with values, send them in a value.

- **In code**, a placeholder is filled in as in any text.
- **In a link's address**, the value is percent-encoded: `[Ticket](https://example.com/t/{{ticket}})`
  with the ticket `12/7` leads to `https://example.com/t/12%2F7`. A number or a date stands there as it
  was sent. A value can fill a part of an address, not the whole one, and an address that is not
  valid with its value is [dropped with a warning](text.md#links). In Markdown, write the
  placeholder in an address without spaces.
- **In other attributes** of HTML, such as an `id`, nothing is filled in.
- In a line items block's label `tax` and a pivot's label `total`, `{rate}`, `{net}` and `{label}` are
  replaced after the values, also inside one.

## Limits and errors

The [limits](../reference/schemas.md#limits) of a text count what prints, so a title holds at most
500 characters with its values filled in. A text block's limits on its HTML count the same way.

A request whose values do not fit its report fails with
[`request-invalid`](../reference/problems.md#request-invalid), and nothing prints. Its `errors` name
each problem at its place:

| Code | What it means | `path` |
| --- | --- | --- |
| `value-missing` | the request does not give a declared value | `/values/customer` |
| `value-undeclared` | a text or a key figure uses a value the report does not declare | the text, such as `/report/sections/0/title` |
| `value-type` | a value is not of its declared type, or a key figure uses one that is no `number` | the value, or the key figure |
| `maxLength`, `minLength` | a text is too long, or empty where it may not be, with its values filled in | the text |

A value the report does not use prints the report with the warning
[`value-unused`](../reference/problems.md#value-unused).

No message shows a value. A message names a value only with the operator's setting
[`render.namesInProblems`](../reference/problems.md#names-in-problems); a `path` holds the name of a
value the request gives or misses.
