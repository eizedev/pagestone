---
title: Pagestone in a chain
description: Pagestone as the last step of a chain - from a document someone else sent, read by an AI client or an extraction tool, to your own PDF over MCP or REST - with one worked example and what Pagestone leaves to the other steps.
---

# Pagestone in a chain

Pagestone makes the document at the end of a chain. Something else gets the data first: from a
database, a monitoring system, or a document someone else sent. This page follows one example from
start to end, a supplier's invoice that arrives as a PDF and leaves as your own summary of it.

![Pagestone in a chain: a document from someone else, such as a PDF, arrives; an AI client, or an OCR or extraction tool, reads it; a script or the AI client shapes the data into JSON, with its own data; Pagestone prints the PDF in your design, by REST or MCP.](../images/chain-light.svg#only-light){ .layout-wide }
![Pagestone in a chain: a document from someone else, such as a PDF, arrives; an AI client, or an OCR or extraction tool, reads it; a script or the AI client shapes the data into JSON, with its own data; Pagestone prints the PDF in your design, by REST or MCP.](../images/chain-dark.svg#only-dark){ .layout-wide }
![Pagestone in a chain: a document from someone else, such as a PDF, arrives; an AI client, or an OCR or extraction tool, reads it; a script or the AI client shapes the data into JSON, with its own data; Pagestone prints the PDF in your design, by REST or MCP.](../images/chain-narrow-light.svg#only-light){ .layout-narrow }
![Pagestone in a chain: a document from someone else, such as a PDF, arrives; an AI client, or an OCR or extraction tool, reads it; a script or the AI client shapes the data into JSON, with its own data; Pagestone prints the PDF in your design, by REST or MCP.](../images/chain-narrow-dark.svg#only-dark){ .layout-narrow }

## What each step does { #steps }

1. **A document arrives** from somewhere else, here a supplier's invoice as a PDF.
2. **Something reads it** and pulls out the data: an AI client that reads PDFs, or an OCR or
   extraction tool, such as the OCR engine Tesseract or a document-extraction service.
3. **A script or the AI client shapes the data** into a render request, and adds data of its own,
   such as the purchase order and the cost centre from your own records.
4. **Pagestone prints the PDF** in the operator's design, over [MCP](../reference/mcp.md) or
   [REST](../reference/rest-api.md).

Pagestone does the last step only. It reads no PDF and does no OCR: it takes data that is ready to
show and uses other tools' standards rather than rebuilding them
([principles 4 and 5](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)). It
does not run the chain either: it is no workflow tool, so the AI client, a script or a scheduler
calls each step. The tools above are examples, not recommendations; any tool that gives you the
data works.

## The request { #request }

The data read from the invoice becomes the data set `lines`. The purchase order and the cost centre
come from your own records. Each line's amount is worked out before the request is sent, since
Pagestone shows the data it gets; the table only adds up its rows for the total.

```json
{
  "schemaVersion": 1,
  "locale": { "tag": "en-GB", "timeZone": "Europe/London" },
  "data": [
    {
      "name": "lines",
      "format": "csv",
      "types": [
        { "column": "quantity", "type": "number" },
        { "column": "unit_price", "type": "number" },
        { "column": "amount", "type": "number" }
      ],
      "content": "item,quantity,unit_price,amount\nNetwork switch 24 ports,2,389,778\nPatch cable 2 m,40,4.25,170\nRack shelf,4,62.5,250\nInstallation hours,12,95,1140\n"
    }
  ],
  "report": {
    "schemaVersion": 1,
    "title": "Invoice 2026-1187 from Example Supplies Ltd",
    "sections": [
      {
        "blocks": [
          {
            "type": "text",
            "format": "markdown",
            "content": "Read from the supplier's PDF. Purchase order **PO-4471**, cost centre **IT-210**."
          },
          {
            "type": "table",
            "data": "lines",
            "columns": [
              { "column": "item", "label": "Item" },
              { "column": "quantity", "label": "Quantity" },
              { "column": "unit_price", "label": "Unit price", "number": { "style": "currency", "currency": "GBP" } },
              { "column": "amount", "label": "Amount", "number": { "style": "currency", "currency": "GBP" } }
            ],
            "total": { "label": "Total", "columns": ["amount"] }
          }
        ]
      }
    ]
  }
}
```

It prints as written, such as with `pagestone render invoice-check.json -o invoice-check.pdf`. The
page holds the text and a table of the four lines, with their amounts in pounds and their total,
£2,338.00. The page on [data](data.md) explains the data set, and the
[table](../reference/blocks.md#table) block its columns and its total.

## With an AI client { #mcp }

An AI client that reads PDFs needs no other tool. Add Pagestone's MCP server to the client, as the
[quick start](../getting-started/quick-start.md#mcp) shows, give it the invoice and ask, for example:

```text
Read the attached invoice. Make a one-page PDF with Pagestone: a table of its lines with item,
quantity, unit price and amount in pounds, and a total of the amounts. Add our purchase order
PO-4471 and cost centre IT-210.
```

The client reads the invoice itself, asks Pagestone's tools for the schema it needs, and sends a
request like the one above to `render_report`. The request it writes is its own, so it may differ
from this one in wording and layout. Check its warnings and the PDF before you send it on.

## Without AI { #rest }

A script calls an extraction tool, maps what it read to the request and sends it to the REST API.
Say the tool writes the invoice's number, supplier and lines as JSON, here `extracted.json`; each
tool has its own format:

```json
{
  "number": "2026-1187",
  "supplier": "Example Supplies Ltd",
  "lines": [
    { "description": "Network switch 24 ports", "quantity": 2, "unit_price": 389 },
    { "description": "Patch cable 2 m", "quantity": 40, "unit_price": 4.25 },
    { "description": "Rack shelf", "quantity": 4, "unit_price": 62.5 },
    { "description": "Installation hours", "quantity": 12, "unit_price": 95 }
  ]
}
```

The script turns the lines into the CSV of the data set, with the amounts worked out, and puts the
number and supplier into the title of the request above, saved as `invoice-check.json`. It sends
the request without its inline `content`, and the CSV as the part `lines`
([sending a request](../reference/rest-api.md#sending-a-request)):

```bash
jq -r '["item", "quantity", "unit_price", "amount"],
  (.lines[] | [.description, .quantity, .unit_price, .quantity * .unit_price]) | @csv' \
  extracted.json > lines.csv
jq --slurpfile read extracted.json \
  'del(.data[0].content) | .report.title = "Invoice \($read[0].number) from \($read[0].supplier)"' \
  invoice-check.json > request.json
curl --fail-with-body --form 'request=<request.json' --form 'lines=@lines.csv' \
  http://127.0.0.1:8080/v1/render --output invoice-check.pdf
```

The PDF is the same as the one the command line prints from the request above. A large report goes
to `/v1/jobs` instead, which a script polls or which calls a
[webhook](../reference/webhooks.md) when it is done ([jobs](../reference/rest-api.md#jobs)).
