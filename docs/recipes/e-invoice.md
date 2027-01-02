---
title: Make an e-invoice
description: Turn one file of invoice data into a ZUGFeRD or Factur-X e-invoice with a script - Pagestone prints the page, an open source library adds the XML - and check it against the official rules.
---

# Make an e-invoice

This recipe turns the data of an invoice into an e-invoice: a PDF in your design, with the same data
inside it as XML for the buyer's software. In Germany the format is called ZUGFeRD, in France
Factur-X.

Pagestone prints the page. A script, which you run and adapt yourself, does the
rest with the open source library [@e-invoice-eu/core](https://github.com/gflohr/e-invoice-eu).
Your data stays on your computer.

## Make the sample { #make }

You need Linux, macOS or [WSL](https://learn.microsoft.com/windows/wsl/), Node.js 24.15 or later, and
Pagestone [installed](../getting-started/quick-start.md#install) with its print browser.

1. Download three files into an empty folder: the
   [script](../assets/recipes/e-invoice/e-invoice.mts){ download="e-invoice.mts" }, its
   [check of the data](../assets/recipes/e-invoice/invoice-data.mts){ download="invoice-data.mts" } and the
   [data of an invoice](../assets/recipes/e-invoice/invoice.json){ download="invoice.json" }.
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

- **An invoice needs every field of the sample**, apart from `discounts`. A missing or unknown field stops
  the script, and it names the field.
- **Amounts** are text with a decimal point, in euros and without tax. The script computes the sums
  for the XML by the same rules as the [line items](../reference/blocks.md#line-items) on the page,
  so both name the same total.
- **`unit`** is a code: `C62` for a piece, `HUR` for an hour, `DAY` or `MON`. Add others to `UNITS`
  in `invoice-data.mts`.
- **`discounts`** are amounts, each with its `reason` and the tax rate of the lines it lowers. The page shows a
  discount as a line below zero. Leave the field out when there is none.
- **`note`** is optional: a line of your own, such as terms of payment. It stands on the page and in
  the XML.
- **A credit note** has the `kind` `credit-note`, the number of the invoice it corrects in
  `correctedInvoice`, and no `dueDate`. Its amounts stay above zero. The page says that the amount
  will be credited and names no account.

The words on the page are in German and stand in `WORDS`. The layout is an ordinary
[request](../reference/schemas.md) in `pageOf`: add your [design](../concepts/templates.md#a-look-for-one-print) or
pictures there. A fact you add to the page alone is missing in the XML.

For a German public authority, put its Leitweg-ID into `buyerReference` and change `format` in the
script to `Factur-X-XRechnung`. Ask first whether it takes a PDF with XML inside. If it takes
only the XML, save the attached `xrechnung.xml` with a PDF viewer that shows attachments, such as Firefox,
and send that.

## Check the invoice { #check }

Check every invoice before you send it: the script checks the form of your data, not the rules.
[Mustang](https://github.com/ZUGFeRD/mustangproject) is open source, needs Java and checks both the
PDF and the XML. Download `Mustang-CLI-2.27.0.jar` from its
[release](https://github.com/ZUGFeRD/mustangproject/releases/tag/core-2.27.0), then run:

```bash
java -jar Mustang-CLI-2.27.0.jar --no-notices --action validate --source invoice.pdf
```

The last `summary` must say `status="valid"`. The sample passes as PDF/A-3b, under the European
standard EN 16931 and, with the other `format`, under the German XRechnung rules. So do a credit
note, an invoice whose amounts need rounding and one with 120 lines. They ran with Pagestone 0.1.1,
Node.js 26 and Java 21.

A valid file can still hold a wrong price or a wrong tax rate. The check does not replace tax advice.

## What the recipe leaves out { #limits }

The script refuses a tax rate of 0, because the XML must then give the reason, such as a small
business or reverse charge. It also stops when Pagestone warns about the page, such as about a
character it has no font for. It has no fields for these, and stops when it meets one:

- payments already made, and surcharges
- currencies other than the euro
- a tax number instead of a VAT ID, and the buyer's VAT ID
- a period of service instead of one delivery date, and a separate delivery address
- payment by direct debit or card

The library supports more than the script uses. Its
[documentation](https://gflohr.github.io/e-invoice-eu/) says what.
