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
4. **Pagestone prints the PDF** in the look of the operator's template, over [MCP](../reference/mcp.md) or
   [REST](../reference/rest-api.md).

Pagestone does the last step only. It reads no PDF and does no OCR: it takes data that is ready to
show and uses other tools' standards rather than rebuilding them
([principles 4 and 5](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)). It
does not run the chain either: it is no workflow tool, so the AI client, a script or a scheduler
calls each step. The tools above are examples, not recommendations; any tool that gives you the
data works.

## The request { #request }

The lines read from the invoice become the items of a
[line items](../reference/blocks.md#line-items) block, each with its quantity, unit price and VAT
rate. The purchase order and the cost centre come from your own records. The block works out
each line's amount, the net total, the VAT and the total itself, in exact decimals rounded to the
currency's digits, so the amounts add up.

```json
{
  "schemaVersion": 1,
  "locale": { "tag": "en-GB", "timeZone": "Europe/London" },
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
            "type": "lineitems",
            "currency": "GBP",
            "labels": {
              "description": "Item",
              "quantity": "Quantity",
              "unitPrice": "Unit price",
              "taxRate": "VAT",
              "amount": "Amount",
              "net": "Net",
              "tax": "VAT {rate}",
              "total": "Total"
            },
            "items": [
              { "description": "Network switch 24 ports", "quantity": 2, "unitPrice": 389, "taxRate": 20 },
              { "description": "Patch cable 2 m", "quantity": 40, "unitPrice": 4.25, "taxRate": 20 },
              { "description": "Rack shelf", "quantity": 4, "unitPrice": 62.5, "taxRate": 20 },
              { "description": "Installation hours", "quantity": 12, "unitPrice": 95, "taxRate": 20 }
            ]
          }
        ]
      }
    ]
  }
}
```

It prints as written, for example with `pagestone render invoice-check.json -o invoice-check.pdf`.
The page holds the text and the four lines with their amounts in pounds, then the net total, VAT at
20% and the total, £2,805.60.

## With an AI client { #mcp }

An AI client that reads PDFs needs no other tool. Add Pagestone's MCP server to the client, as
the [quick start](../getting-started/quick-start.md#mcp) shows. Give it the invoice and ask, for
example:

```text
Read the attached invoice. Make a one-page PDF with Pagestone: its lines with item, quantity, unit
price and VAT rate in pounds, with the net total, the VAT and the total. Add our purchase order
PO-4471 and cost centre IT-210.
```

The client reads the invoice itself, asks Pagestone's tools for the schema it needs, and sends a
request like the one above to `render_report`. The request it writes is its own, so it may differ
from this one in wording and layout. It gets a link to the PDF: a file in the server's output folder
over stdio, a download link over HTTP ([the PDF](../reference/mcp.md#the-pdf)). Check its warnings
and the PDF before you send it on.

## Without AI { #rest }

A script calls an extraction tool, maps what it read to the request and sends it to the REST API.
Say the tool writes the invoice's number, supplier and lines as JSON, here `extracted.json`; each
tool has its own format:

```json
{
  "number": "2026-1187",
  "supplier": "Example Supplies Ltd",
  "lines": [
    { "description": "Network switch 24 ports", "quantity": 2, "unit_price": 389, "vat": 20 },
    { "description": "Patch cable 2 m", "quantity": 40, "unit_price": 4.25, "vat": 20 },
    { "description": "Rack shelf", "quantity": 4, "unit_price": 62.5, "vat": 20 },
    { "description": "Installation hours", "quantity": 12, "unit_price": 95, "vat": 20 }
  ]
}
```

The script puts the number and supplier into the title of the request above, saved as
`invoice-check.json`, and the lines into its items. It works out no amount: the block does. Then it
sends the request:

```bash
jq --slurpfile read extracted.json '
  .report.title = "Invoice \($read[0].number) from \($read[0].supplier)"
  | .report.sections[0].blocks[1].items = [$read[0].lines[]
      | {description, quantity, unitPrice: .unit_price, taxRate: .vat}]' \
  invoice-check.json > request.json
curl --fail-with-body --json @request.json http://127.0.0.1:8080/v1/render --output invoice-check.pdf
```

The PDF is the same as the one the command line prints from the request above, apart from the
creation date in its metadata. A large report goes to `/v1/jobs` instead, which a script polls or
which calls a [webhook](../reference/webhooks.md) when it is done
([jobs](../reference/rest-api.md#jobs)).

The [e-invoice recipe](../recipes/e-invoice.md) shows a step after Pagestone: a script adds the
invoice's data to the printed PDF as XML.
