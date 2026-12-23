---
title: Make an e-invoice
description: Turn one file of invoice data into a ZUGFeRD or Factur-X e-invoice with a script - Pagestone prints the page, an open source library adds the XML - and check it against the official rules.
---

# Make an e-invoice

This recipe turns the data of an invoice into an e-invoice: a PDF in your design, with the same data
inside it as XML for the buyer's software. In Germany the format is called ZUGFeRD, in France
Factur-X.

Pagestone prints the page. A script of about 300 lines, which you run and adapt yourself, does the
rest with the open source library [@e-invoice-eu/core](https://github.com/gflohr/e-invoice-eu).
Nothing leaves your computer.

## Make the sample { #make }

You need Node.js 24.15 or later and Pagestone [installed](../getting-started/quick-start.md#install)
with its print browser.

1. Download the [script](../assets/recipes/e-invoice/e-invoice.mts) and the
   [invoice data](../assets/recipes/e-invoice/invoice.json) into an empty folder.
2. Install the library there:

    ```bash
    npm install @e-invoice-eu/core@3.4.4
    ```

3. Make the invoice:

    ```bash
    node e-invoice.mts invoice.json invoice.pdf
    ```

`invoice.pdf` opens like any PDF. The XML is attached to it as `factur-x.xml`.

## Use your own data { #data }

Put your data into `invoice.json`. All names and numbers in the sample are invented.

```json
--8<-- "recipes/e-invoice/invoice.json"
```

- **Amounts** are text with a decimal point, in euros and without tax. The script computes the sums
  for the XML by the same rules as the [line items](../reference/blocks.md#line-items) on the page,
  so both name the same total.
- **`unit`** is a code: `C62` for a piece, `HUR` for an hour, `DAY` or `MON`. Add others to `UNITS`
  in the script.
- **`discounts`** are amounts, each with the tax rate of the lines it lowers. The page shows a
  discount as a line below zero. Leave the field out when there is none.
- **A credit note** has the `kind` `credit-note` and the number of the invoice it corrects in
  `correctedInvoice`. Its amounts stay above zero.

The words on the page are in German and stand in `WORDS`. The layout is an ordinary
[request](../reference/schemas.md) in `pageOf`: add your [design](../concepts/design-tokens.md) or
more text there. What you add to the page alone is missing in the XML, so keep facts such as payment
terms in both.

For a German public authority, put its Leitweg-ID into `buyerReference` and change `format` in the
script to `Factur-X-XRechnung`. Ask first whether it takes a PDF with XML inside, or only the XML.

## Check the invoice { #check }

Check your first invoices, and every change to the script, before you send one.
[Mustang](https://github.com/ZUGFeRD/mustangproject) is open source, needs Java and checks both the
PDF and the XML. Download `Mustang-CLI-2.27.0.jar` from its
[release](https://github.com/ZUGFeRD/mustangproject/releases/tag/core-2.27.0), then run:

```bash
java -jar Mustang-CLI-2.27.0.jar --no-notices --action validate --source invoice.pdf
```

The last `summary` must say `status="valid"`. The sample passes as PDF/A-3b, under the European
standard EN 16931 and, with the other `format`, under the German XRechnung rules. So do a credit
note, an invoice whose amounts need rounding and one with 120 lines.

A valid file can still hold a wrong price or a wrong tax rate. The check does not replace tax advice.

## What the recipe leaves out { #limits }

The script stops at a tax rate of 0, because the XML must then give the reason, such as a small
business or reverse charge. It has no fields for:

- payments already made, and surcharges
- currencies other than the euro
- a tax number instead of a VAT ID
- payment by direct debit or card

The library supports more than the script uses. Its
[documentation](https://gflohr.github.io/e-invoice-eu/) says what.
