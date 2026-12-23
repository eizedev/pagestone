// The e-invoice recipe (recipes/e-invoice/): the page and the XML in it must name the same amounts,
// since a reader pays by the page and a program books by the XML. The official rules are checked by
// hand with Mustang, as docs/recipes/e-invoice.md says: it needs Java.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import {
  amountsOf,
  embed,
  pageOf,
  xmlOf,
  type Invoice,
} from "../../recipes/e-invoice/e-invoice.mts";
import { parseRequest } from "../../src/engine/schema/parse.ts";
import { read } from "../engine/docs-pages.ts";
import { documentOf } from "../engine/templates/examples.ts";

const sample = JSON.parse(await read("recipes/e-invoice/invoice.json")) as Invoice;

const line = (quantity: string, unitPrice: string, taxRate: string) => ({
  name: "Item",
  quantity,
  unit: "C62",
  unitPrice,
  taxRate,
});

const CASES: Record<string, Invoice> = {
  sample,
  "a credit note": {
    ...sample,
    kind: "credit-note",
    number: "2027-0043",
    correctedInvoice: "2027-0042",
  },
  // half cents, a price below a cent, and one rate written in two ways
  rounding: {
    ...sample,
    lines: [
      line("3", "0.335", "19"),
      line("7", "0.0125", "7"),
      line("1.333", "19.995", "19.0"),
      line("0.5", "0.01", "7.0"),
    ],
    discounts: [{ reason: "Discount", amount: "0.33", taxRate: "19" }],
  },
};

const german = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const shown = (amount: bigint) => german.format(Number(amount) / 100).replaceAll("\u00a0", " ");

/** The amounts of the rows of one kind on the printed page, such as "net". */
async function printed(invoice: Invoice) {
  const parsed = parseRequest(new TextEncoder().encode(JSON.stringify(pageOf(invoice))));
  assert.ok("request" in parsed, JSON.stringify(parsed));
  const html = (await documentOf(parsed.request)).replaceAll(/\u00a0|&nbsp;/g, " ");
  return (kind: string) =>
    [...html.matchAll(new RegExp(`<tr class="ps-lineitems-${kind}">.*?</tr>`, "gs"))].map(
      ([row]) => /([^>]*)<\/td><\/tr>$/.exec(row)?.[1],
    );
}

for (const [name, invoice] of Object.entries(CASES)) {
  test(`the page and the XML name the same amounts: ${name}`, async () => {
    const amounts = amountsOf(invoice);
    const rows = await printed(invoice);
    const taxes = amounts.taxes.toSorted((a, b) => Number(a.rate) - Number(b.rate));
    assert.deepEqual(rows("net"), [shown(amounts.net)]);
    assert.deepEqual(
      rows("tax"),
      taxes.map(({ tax }) => shown(tax)),
    );
    assert.deepEqual(rows("total"), [shown(amounts.total)]);
  });
}

test("the sample's XML has the amounts worked out by hand", () => {
  // 40 x 18.50 = 740.00 at 7%; 6.5 x 95.00 - 50.00 = 567.50 at 19%
  const totals = xmlOf(sample)["ubl:Invoice"]["cac:LegalMonetaryTotal"];
  assert.equal(totals["cbc:LineExtensionAmount"], "1357.50");
  assert.equal(totals["cbc:AllowanceTotalAmount"], "50.00");
  assert.equal(totals["cbc:TaxExclusiveAmount"], "1307.50");
  assert.equal(totals["cbc:PayableAmount"], "1467.13");
});

test("the PDF carries the XML and says that it is PDF/A-3", async () => {
  const blank = await PDFDocument.create();
  blank.addPage();
  const pdf = await PDFDocument.load(await embed(sample, await blank.save()));
  const [attached] = pdf.getAttachments();
  assert.equal(attached?.name, "factur-x.xml");
  const xml = new TextDecoder().decode(attached.data);
  assert.match(xml, /<ram:DuePayableAmount>1467\.13</);
  assert.match(xml, /<ram:ID>2027-0042</);
  assert.ok(pdf.catalog.has(PDFName.of("OutputIntents")));
});

test("what the recipe does not cover stops it", () => {
  const lines = (one: ReturnType<typeof line>) => ({ ...sample, lines: [one], discounts: [] });
  assert.throws(() => amountsOf(lines(line("1", "10.00", "0"))), /tax rate of 0/);
  assert.throws(() => amountsOf(lines(line("1", "10,00", "19"))), /not a decimal/);
  assert.throws(() => amountsOf({ ...sample, lines: [line("1", "10.00", "19")] }), /larger than/);
  assert.throws(() => pageOf(lines({ ...line("1", "10.00", "19"), unit: "XYZ" })), /Add the unit/);
});

test("the page names the library version the tests run with", async () => {
  const { devDependencies } = JSON.parse(await read("package.json")) as {
    devDependencies: Record<string, string>;
  };
  const page = await read("docs/recipes/e-invoice.md");
  const version = devDependencies["@e-invoice-eu/core"];
  assert.ok(page.includes(`npm install @e-invoice-eu/core@${String(version)}\n`));
});
