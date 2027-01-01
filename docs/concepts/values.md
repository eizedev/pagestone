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
every customer. A [report on the server](reports.md) goes further: a request names it, and sends only its
values and data.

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
- Pagestone calculates nothing with a value. It compares only a key figure with its target.

## Where a value stands

Write `{{name}}`, with or without spaces inside the braces; a line break beside the name counts as a
space. A value can stand in every text the report prints from its description:

- the titles of the report and its sections, headings and text blocks
- a cover's title, subtitle and details, addresses and key-value pairs
- the labels of a block, such as those of columns, series and totals
- the titles of a chart and its axes
- the descriptions and units of line items, and the alternative text of a picture
- the labels of the values and the fields in a pivot's `view`

As the `value` of a [key figure](../reference/blocks.md#key-figure), or of its target or a
[chart's](line-bar-charts.md#target), a placeholder stands alone and names a `number`. It stays a number there: the format and the comparison with the target
work as with a number in the report.

**A block's own format wins** over the declared one. A key figure without a `number` takes the format
its value declares, else its target's, for both and the deviation. A chart without one takes its target's. A key-value pair with a `number` or a
`date` whose `value` is one placeholder needs a value of that type and reads it as it was sent. In a text, a value always
prints in its declared format.

**A typing mistake is found.** A name the report does not declare fails. Braces with something else
in them, such as `{{ customer name }}` or `{{customer.name}}`, print as typed, with the warning
[`value-placeholder-invalid`](../reference/problems.md#value-placeholder-invalid) at the text. They can
be meant, so the report prints. With [`failOn`](../reference/problems.md#failing-on-warnings) set to `warning`
it does not.

No value goes into the source of a [diagram](diagrams.md), where `{{text}}` draws a shape, into a
drawing, into the [data](data.md), or into the name of a data set or a column.

## Pick one of several texts

A text block can hold several finished texts, of which a value picks the one that prints. Its `content`
is then an object: `value` names a declared value of the type `text`, and `texts` holds each text under
what the request may give for it.

```json
{
  "type": "text",
  "format": "markdown",
  "content": {
    "value": "status",
    "texts": {
      "met": "We met the target of {{target}} in {{period}}.",
      "missed": "We **missed** the target of {{target}} in {{period}}. We are sorry."
    }
  }
}
```

With `"status": "missed"` the second sentence prints. The name has to match exactly, capitals
included. A value without a text fails with `text-choice-missing`; the report never prints an empty
paragraph instead. For a status that needs no sentence, give it an empty text. A block holds at most
50 texts. Every one of them is checked for placeholders, not only the one that prints, and a value
that any of them uses counts as used. What else a text holds, such as a link that has to be dropped,
shows only when it prints: check the report once with each status.

**Pagestone does not check the status.** It compares no numbers to pick a text. A caller that sends
`met` for a month below the target prints a sentence that contradicts the key figure beside it. Work
the status out from the same numbers you send.

## A value is data

A text prints with the characters you sent, a number and a date in their format. A line break or
several spaces in a value print as one space, except in a code block. For an address of several
lines, declare a value for each line.

Pagestone reads the Markdown or HTML of a text block before it puts the values in, so `**bold**` or
`<b>` in a value prints as those characters. A value that looks like a placeholder is not filled in
again. So a report with values prints `{{name}}` itself only from a value: declare one, such as
`sample`, and send `"{{name}}"` for it.

- **In code**, a placeholder is filled in as in any text.
- **In a link's address**, the value is percent-encoded: `[Ticket](https://example.com/t/{{ticket}})`
  with the ticket `12/7` leads to `https://example.com/t/12%2F7`. A number or a date stands there as it
  was sent. In Markdown, write the placeholder in an address without spaces.
- **Where a link leads stays with the report.** A value fills a part of a path, a query or a
  fragment, or a mail address. The address is [dropped with a warning](text.md#links) when a value
  would name its host or the domain of a mail address, add a recipient, or add, remove or empty a step
  of its path. A value `..` does that, and an empty value. An address of more than 8,192
  characters with its values goes too. The warning says that a value is the cause.
- **In other attributes** of HTML, such as an `id`, nothing is filled in.
- In a line items block's label `tax` and a pivot's label `total`, `{rate}`, `{net}` and `{label}` are
  replaced after the values, also inside one.

## Limits and errors

The [limits](../reference/schemas.md#limits) of a text count what prints, so a title holds at most
500 characters with its values filled in. A text block's limits on its HTML count the same
way. A link address that was dropped because of a value counts there as one that prints.

A request whose values do not fit its report fails with
[`request-invalid`](../reference/problems.md#request-invalid), and nothing prints. Its `errors` name
each problem at its place:

| Code | What it means | `path` |
| --- | --- | --- |
| `value-missing` | the request does not give a declared value | `/values/customer` |
| `value-undeclared` | a text, a key figure or a target uses a value the report does not declare | the text, such as `/report/sections/0/title` |
| `value-type` | a value is not of its declared type, a key figure, a target or a pair with a format uses one of another type, or a text is picked by one that is no `text` | the value, or the place that uses it |
| `text-choice-missing` | a text block has no text for what the value gives | the `content` of the block |
| `maxLength`, `minLength` | a text is too long, or empty where it may not be, with its values filled in | the text |

A value the report does not use prints the report with the warning
[`value-unused`](../reference/problems.md#value-unused). Both warnings also come from a check without a
print, `/v1/validate` or `pagestone validate`.

No message shows a value. A message names a value only with the operator's setting
[`render.namesInProblems`](../reference/problems.md#names-in-problems); a `path` holds the name of a
value the request gives or misses.
