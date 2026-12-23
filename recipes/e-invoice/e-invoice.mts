// Makes an e-invoice (ZUGFeRD, in France Factur-X) from one file with the data of an invoice:
// Pagestone prints the page, and @e-invoice-eu/core writes the same data as XML and embeds it in
// the PDF. The page docs/recipes/e-invoice.md says how to use it and what it leaves out.
//
// invoice-data.mts says what the file may hold.
//
//   node e-invoice.mts invoice.json invoice.pdf
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InvoiceService, type Invoice as InvoiceXml } from "@e-invoice-eu/core";
import { readInvoice, UNITS, type Invoice, type Party } from "./invoice-data.mts";

/** The words on the page. */
const WORDS = {
  invoice: "Rechnung",
  "credit-note": "Rechnungskorrektur",
  number: "Nummer",
  issueDate: "Datum",
  dueDate: "Zahlbar bis",
  deliveryDate: "Lieferdatum",
  buyerReference: "Ihre Referenz",
  correctedInvoice: "Zu Rechnung",
  credited: "Der Betrag wird Ihnen gutgeschrieben.",
  items: {
    description: "Bezeichnung",
    quantity: "Menge",
    unitPrice: "Einzelpreis",
    taxRate: "USt.",
    amount: "Betrag",
    net: "Netto",
    tax: "USt. {rate}",
    total: "Gesamt",
  },
};

/** `a` times `b` in cents, divided by `divisor`; half a cent rounds away from zero, as Pagestone does. */
function cents(a: string, b: string, divisor = 1n): bigint {
  const [x, y] = [a, b].map((text) => {
    const [whole = "", fraction = ""] = text.split(".");
    return { units: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length) };
  }) as [{ units: bigint; scale: bigint }, { units: bigint; scale: bigint }];
  const below = x.scale * y.scale * divisor;
  return (x.units * y.units * 100n * 2n + below) / (below * 2n);
}

/** Cents as a decimal in euros, such as 1250n as "12.50". */
function euros(amount: bigint): string {
  const digits = String(amount).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

const sum = (amounts: bigint[]) => amounts.reduce((total, amount) => total + amount, 0n);

/** The amounts of an invoice, as EN 16931 computes them: the tax once per rate, over its lines. */
export function amountsOf(invoice: Invoice) {
  const lines = invoice.lines.map((line) => ({
    ...line,
    amount: cents(line.quantity, line.unitPrice),
  }));
  const discounts = (invoice.discounts ?? []).map((discount) => ({
    ...discount,
    taxRate: String(Number(discount.taxRate)),
    amount: cents(discount.amount, "1"),
  }));
  const rates = [
    ...new Set([...lines, ...discounts].map(({ taxRate }) => String(Number(taxRate)))),
  ];
  const taxes = rates.map((rate) => {
    const ofRate = (entries: { taxRate: string; amount: bigint }[]) =>
      sum(
        entries
          .filter(({ taxRate }) => String(Number(taxRate)) === rate)
          .map(({ amount }) => amount),
      );
    const net = ofRate(lines) - ofRate(discounts);
    if (net < 0n) throw new Error(`The discounts at ${rate}% are larger than the lines.`);
    return { rate, net, tax: cents(euros(net), rate, 100n) };
  });
  const net = sum(taxes.map((entry) => entry.net));
  const tax = sum(taxes.map((entry) => entry.tax));
  return { lines, discounts, taxes, net, tax, total: net + tax };
}

/** The facts beside the address: number, dates and references. */
function factsOf(invoice: Invoice) {
  const date = (label: string, value: string) => ({ label, value, date: { style: "medium" } });
  return [
    { label: WORDS.number, value: invoice.number },
    date(WORDS.issueDate, invoice.issueDate),
    date(WORDS.deliveryDate, invoice.deliveryDate),
    ...(invoice.dueDate === undefined ? [] : [date(WORDS.dueDate, invoice.dueDate)]),
    { label: WORDS.buyerReference, value: invoice.buyerReference },
    ...(invoice.correctedInvoice === undefined
      ? []
      : [{ label: WORDS.correctedInvoice, value: invoice.correctedInvoice }]),
  ];
}

/** The lines on the page. A discount is a line below zero, so the page's net total is the XML's. */
function itemsOf(invoice: Invoice) {
  const lines = invoice.lines.map(({ name, unit, ...line }) => {
    return { description: name, unit: UNITS[unit], ...line };
  });
  const discounts = (invoice.discounts ?? []).map(({ reason, amount, taxRate }) => {
    return { description: reason, quantity: "-1", unitPrice: amount, taxRate };
  });
  return [...lines, ...discounts];
}

/** The names of the countries on the page, for a buyer in another country than the seller. */
const COUNTRIES = new Intl.DisplayNames("de", { type: "region" });

const titleOf = (invoice: Invoice) => `${WORDS[invoice.kind]} ${invoice.number}`;

/** The request Pagestone prints. It computes the amounts on the page itself, by the same rules. */
export function pageOf(invoice: Invoice) {
  const { seller, buyer } = invoice;
  const address = {
    type: "address",
    label: `${seller.name}, ${seller.street}, ${seller.postcode} ${seller.city}`,
    lines: [
      buyer.name,
      buyer.street,
      `${buyer.postcode} ${buyer.city}`,
      ...(buyer.country === seller.country ? [] : [COUNTRIES.of(buyer.country) ?? buyer.country]),
    ],
  };
  const payment = {
    type: "address",
    lines: [
      ...(invoice.note === undefined ? [] : [invoice.note]),
      // a credit note asks for no payment
      invoice.kind === "invoice" ? `IBAN ${seller.iban}` : WORDS.credited,
      `USt-IdNr. ${seller.vatId}`,
      `${seller.contact}, ${seller.phone}, ${seller.email}`,
    ],
  };
  const columns = [
    { width: 7, blocks: [address] },
    { width: 5, blocks: [{ type: "keyvalue", items: factsOf(invoice) }] },
  ];
  const items = itemsOf(invoice);
  const blocks = [
    { type: "columns", columns },
    { type: "lineitems", currency: "EUR", labels: WORDS.items, items },
    payment,
  ];
  return {
    schemaVersion: 1,
    template: "invoice",
    locale: { tag: "de-DE", timeZone: "Europe/Berlin" },
    report: {
      schemaVersion: 1,
      title: titleOf(invoice),
      sections: [{ blocks }],
    },
  };
}

const VAT = { "cac:TaxScheme": { "cbc:ID": "VAT" } };

/** An amount in the XML, with its currency. */
const money = (name: string, amount: string) => ({ [name]: amount, [`${name}@currencyID`]: "EUR" });

/** A tax rate in the XML. S is the standard category: any rate above 0. */
const rateOf = (percent: string) => ({ "cbc:ID": "S", "cbc:Percent": percent, ...VAT });

/** The seller or the buyer in the XML. EM says that the address for e-invoices is an email. */
function partyOf(party: Party) {
  return {
    "cbc:EndpointID": party.email,
    "cbc:EndpointID@schemeID": "EM",
    "cac:PostalAddress": {
      "cbc:StreetName": party.street,
      "cbc:CityName": party.city,
      "cbc:PostalZone": party.postcode,
      "cac:Country": { "cbc:IdentificationCode": party.country },
    },
    "cac:PartyLegalEntity": { "cbc:RegistrationName": party.name },
  };
}

/** The seller, with the VAT ID and the contact. */
function sellerOf({ seller }: Invoice) {
  return {
    ...partyOf(seller),
    "cac:PartyTaxScheme": [{ "cbc:CompanyID": seller.vatId, ...VAT }],
    "cac:Contact": {
      "cbc:Name": seller.contact,
      "cbc:Telephone": seller.phone,
      "cbc:ElectronicMail": seller.email,
    },
  };
}

/** Every amount in the XML: the discounts, the tax of each rate, the totals and the lines. */
function moneyOf(invoice: Invoice) {
  const { lines, discounts, taxes, net, tax, total } = amountsOf(invoice);
  const lineTotal = sum(lines.map(({ amount }) => amount));
  const allowances = discounts.map(({ reason, amount, taxRate }) => ({
    "cbc:ChargeIndicator": "false",
    "cbc:AllowanceChargeReason": reason,
    ...money("cbc:Amount", euros(amount)),
    "cac:TaxCategory": rateOf(taxRate),
  }));
  const subtotals = taxes.map((entry) => ({
    ...money("cbc:TaxableAmount", euros(entry.net)),
    ...money("cbc:TaxAmount", euros(entry.tax)),
    "cac:TaxCategory": rateOf(entry.rate),
  }));
  return {
    ...(allowances.length > 0 && { "cac:AllowanceCharge": allowances }),
    "cac:TaxTotal": [{ ...money("cbc:TaxAmount", euros(tax)), "cac:TaxSubtotal": subtotals }],
    "cac:LegalMonetaryTotal": {
      ...money("cbc:LineExtensionAmount", euros(lineTotal)),
      ...money("cbc:TaxExclusiveAmount", euros(net)),
      ...money("cbc:TaxInclusiveAmount", euros(total)),
      ...(allowances.length > 0 && money("cbc:AllowanceTotalAmount", euros(lineTotal - net))),
      ...money("cbc:PayableAmount", euros(total)),
    },
    "cac:InvoiceLine": lines.map((line, index) => ({
      "cbc:ID": String(index + 1),
      "cbc:InvoicedQuantity": line.quantity,
      "cbc:InvoicedQuantity@unitCode": line.unit,
      ...money("cbc:LineExtensionAmount", euros(line.amount)),
      "cac:Item": { "cbc:Name": line.name, "cac:ClassifiedTaxCategory": rateOf(line.taxRate) },
      "cac:Price": money("cbc:PriceAmount", line.unitPrice),
    })),
  };
}

/** How the amount is paid. 58 is a SEPA credit transfer; 1 names no way, for a credit note. */
function paymentOf({ kind, dueDate, seller }: Invoice) {
  if (kind === "credit-note") {
    return {
      "cac:PaymentMeans": [{ "cbc:PaymentMeansCode": "1" }],
      "cac:PaymentTerms": { "cbc:Note": WORDS.credited },
    };
  }
  const account = { "cbc:ID": seller.iban };
  return {
    "cbc:DueDate": dueDate,
    "cac:PaymentMeans": [{ "cbc:PaymentMeansCode": "58", "cac:PayeeFinancialAccount": account }],
  };
}

/** The same data in the names the library takes: those of UBL, one of the two XML formats. */
export function xmlOf(invoice: Invoice): InvoiceXml {
  const corrected = { "cac:InvoiceDocumentReference": { "cbc:ID": invoice.correctedInvoice } };
  const xml = {
    "cbc:ID": invoice.number,
    "cbc:IssueDate": invoice.issueDate,
    "cbc:InvoiceTypeCode": invoice.kind === "invoice" ? "380" : "381",
    ...(invoice.note !== undefined && { "cbc:Note": invoice.note }),
    "cbc:DocumentCurrencyCode": "EUR",
    "cbc:BuyerReference": invoice.buyerReference,
    ...(invoice.correctedInvoice !== undefined && { "cac:BillingReference": [corrected] }),
    "cac:AccountingSupplierParty": { "cac:Party": sellerOf(invoice) },
    "cac:AccountingCustomerParty": { "cac:Party": partyOf(invoice.buyer) },
    "cac:Delivery": { "cbc:ActualDeliveryDate": invoice.deliveryDate },
    ...paymentOf(invoice),
    ...moneyOf(invoice),
  };
  // the library checks this against its schema when it writes the XML
  return { "ubl:Invoice": xml } as unknown as InvoiceXml;
}

/** The printed page with the invoice's data embedded as XML, as PDF/A-3. */
export async function embed(invoice: Invoice, page: Uint8Array): Promise<Uint8Array> {
  const service = new InvoiceService(console);
  const pdf = await service.generate(xmlOf(invoice), {
    // "Factur-X-XRechnung" adds the rules of German public authorities
    format: "Factur-X-EN16931",
    lang: "de",
    // the library takes the subject as the title in the XMP metadata
    customMetadata: { title: titleOf(invoice), subject: titleOf(invoice) },
    pdf: { buffer: page, filename: `${invoice.number}.pdf`, mimetype: "application/pdf" },
  });
  if (typeof pdf === "string") throw new Error("The library returned XML instead of a PDF.");
  return pdf;
}

/** The invoice's page, printed by the installed command `pagestone`. */
function print(invoice: Invoice): Uint8Array {
  const folder = mkdtempSync(join(tmpdir(), "e-invoice-"));
  const output = join(folder, "page.pdf");
  // a warning stops it: a character no font has, for example, would make the PDF invalid
  const options = ["--output", output, "--fail-on", "warning"];
  try {
    writeFileSync(join(folder, "page.json"), JSON.stringify(pageOf(invoice)));
    execFileSync("pagestone", ["render", join(folder, "page.json"), ...options], {
      stdio: "inherit",
    });
    return readFileSync(output);
  } catch (error) {
    const missing = error instanceof Error && "code" in error && error.code === "ENOENT";
    const reason = missing
      ? "The command pagestone was not found. Install Pagestone first."
      : "Pagestone did not print the page. It says why above; page.json is what pageOf makes.";
    throw new Error(reason, { cause: error });
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function main([input, output]: string[]) {
  if (input === undefined || output?.endsWith(".pdf") !== true) {
    throw new Error("Usage: node e-invoice.mts <invoice.json> <invoice.pdf>");
  }
  const invoice = readInvoice(readFileSync(input, "utf8"));
  writeFileSync(output, await embed(invoice, print(invoice)));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    // the message is for the reader of the command line, the stack is not
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
