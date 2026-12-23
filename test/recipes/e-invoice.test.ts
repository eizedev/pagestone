// The e-invoice recipe (recipes/e-invoice/): the page and the XML in it must name the same amounts,
// since a reader pays by the page and a program books by the XML. The official rules are checked by
// hand with Mustang, as docs/recipes/e-invoice.md says: it needs Java.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { amountsOf, embed, pageOf, xmlOf } from "../../recipes/e-invoice/e-invoice.mts";
import { readInvoice, type Invoice } from "../../recipes/e-invoice/invoice-data.mts";
import { parseRequest } from "../../src/engine/schema/parse.ts";
import { read } from "../engine/docs-pages.ts";
import { documentOf } from "../engine/templates/examples.ts";

const sample = readInvoice(await read("recipes/e-invoice/invoice.json"));

/** The sample as a credit note: it is not due, and it names the invoice it corrects. */
const creditNote: Invoice = {
  ...sample,
  kind: "credit-note",
  number: "2027-0043",
  correctedInvoice: "2027-0042",
};
delete creditNote.dueDate;

const line = (quantity: string, unitPrice: string, taxRate: string) => ({
  name: "Item",
  quantity,
  unit: "C62",
  unitPrice,
  taxRate,
});

const CASES: Record<string, Invoice> = {
  sample,
  "a credit note": creditNote,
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

/** The PDF of an invoice on an empty page, and the XML in it. */
async function embedded(invoice: Invoice) {
  const blank = await PDFDocument.create();
  blank.addPage();
  const pdf = await PDFDocument.load(await embed(invoice, await blank.save()));
  const [attached] = pdf.getAttachments();
  assert.equal(attached?.name, "factur-x.xml");
  return { pdf, xml: new TextDecoder().decode(attached.data) };
}

test("the PDF carries the XML and says that it is PDF/A-3", async () => {
  const { pdf, xml } = await embedded(sample);
  assert.match(xml, /<ram:TypeCode>380</);
  assert.match(xml, /<ram:DuePayableAmount>1467\.13</);
  assert.match(xml, /<ram:ID>2027-0042</);
  assert.ok(xml.includes(sample.seller.iban));
  assert.ok(pdf.catalog.has(PDFName.of("OutputIntents")));
  const metadata = pdf.context.lookup(pdf.catalog.get(PDFName.of("Metadata")));
  assert.ok(metadata instanceof PDFRawStream);
  assert.match(
    new TextDecoder().decode(metadata.contents),
    /<dc:title>[^]*Rechnung 2027-0042[^]*<\/dc:title>/,
  );
});

test("a credit note is one in the XML too, and asks for no payment", async () => {
  const { pdf, xml } = await embedded(creditNote);
  assert.match(xml, /<ram:TypeCode>381</);
  assert.match(xml, /<ram:IssuerAssignedID>2027-0042</);
  assert.equal(pdf.getTitle(), "Rechnungskorrektur 2027-0043");
  for (const place of [xml, JSON.stringify(pageOf(creditNote))]) {
    assert.ok(!place.includes(sample.seller.iban));
    assert.ok(place.includes("gutgeschrieben"));
  }
});

test("the page names the country of a buyer abroad, and a note stands in both", () => {
  const abroad = { ...sample, note: "Skonto 2 %", buyer: { ...sample.buyer, country: "AT" } };
  assert.match(JSON.stringify(pageOf(abroad)), /"20457 Hamburg","Österreich"/);
  assert.match(JSON.stringify(pageOf(abroad)), /Skonto 2 %/);
  assert.match(JSON.stringify(xmlOf(abroad)), /Skonto 2 %/);
});

test("a file with a mistake stops the script, which names the field", () => {
  const [first] = sample.lines;
  const mistakes: [object, RegExp][] = [
    [{ kind: "Invoice" }, /^kind must be/],
    [{ kind: undefined }, /^kind must be/],
    [{ discount: [] }, /^discount is not a field/],
    [{ currency: "CHF" }, /^currency is not a field/],
    [{ dueDate: undefined }, /^dueDate is missing/],
    [{ issueDate: "2027-02-30" }, /^issueDate must be a date/],
    [{ buyerReference: "" }, /^buyerReference must be/],
    [{ number: "2027\u000b1" }, /^number must be/],
    [{ kind: "credit-note" }, /^dueDate is not a field[^]*correctedInvoice is missing/],
    [{ seller: { ...sample.seller, iban: "DE78000000001234567890" } }, /^seller\.iban must be/],
    [{ seller: { ...sample.seller, vatId: "045/123/45678" } }, /^seller\.vatId must be a VAT ID/],
    [{ buyer: { ...sample.buyer, country: "UK" } }, /^buyer\.country must be/],
    [{ lines: [] }, /^lines must be a list/],
    [{ lines: [{ ...first, unitPrice: 95 }] }, /^lines\[0\]\.unitPrice must be a decimal/],
    [{ lines: [{ ...first, taxRate: "0" }] }, /^lines\[0\]\.taxRate must be/],
    [{ lines: [{ ...first, unit: "XYZ" }] }, /^lines\[0\]\.unit must be/],
  ];
  for (const [change, message] of mistakes) {
    assert.throws(() => readInvoice(JSON.stringify({ ...sample, ...change })), { message });
  }
  const small = { ...sample, lines: [line("1", "10.00", "19")] };
  assert.throws(() => amountsOf(small), /larger than the lines/);
});

// After an update of the library, run Mustang as the page says before you change the version there:
// no test here checks the XML against the official rules.
test("the page names the library version the tests run with", async () => {
  const { devDependencies } = JSON.parse(await read("package.json")) as {
    devDependencies: Record<string, string>;
  };
  const page = await read("docs/recipes/e-invoice.md");
  const version = devDependencies["@e-invoice-eu/core"];
  assert.ok(page.includes(`npm install @e-invoice-eu/core@${String(version)}\n`));
});
