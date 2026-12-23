// Makes an e-invoice (ZUGFeRD, in France Factur-X) from one file with the data of an invoice:
// Pagestone prints the page, and @e-invoice-eu/core writes the same data as XML and embeds it in
// the PDF. The page docs/recipes/e-invoice.md says how to use it and what it leaves out.
//
//   node e-invoice.mts invoice.json invoice.pdf
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Invoice as InvoiceXml } from "@e-invoice-eu/core";

// the library's ES module calls require(), which Node.js refuses there, so its CommonJS build is loaded
const { InvoiceService } = createRequire(import.meta.url)(
  "@e-invoice-eu/core",
) as typeof import("@e-invoice-eu/core");

interface Party {
  name: string;
  street: string;
  postcode: string;
  city: string;
  /** The ISO 3166-1 code, such as DE. */
  country: string;
  email: string;
}

/** The data of an invoice or a credit note in euros. Amounts are decimals as text, without tax. */
export interface Invoice {
  kind: "invoice" | "credit-note";
  number: string;
  issueDate: string;
  dueDate: string;
  deliveryDate: string;
  /** The buyer's order number, or the Leitweg-ID of a German public authority. */
  buyerReference: string;
  /** The number of the invoice a credit note corrects. */
  correctedInvoice?: string;
  seller: Party & { vatId: string; contact: string; phone: string; iban: string };
  buyer: Party;
  lines: { name: string; quantity: string; unit: string; unitPrice: string; taxRate: string }[];
  discounts?: { reason: string; amount: string; taxRate: string }[];
}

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

/** The units a line may use: the code in the XML (UN/ECE Recommendation 20) and its word on the page. */
const UNITS: Readonly<Record<string, string>> = {
  C62: "Stk.",
  HUR: "Std.",
  DAY: "Tage",
  MON: "Mon.",
};

/** `a` times `b` in cents, divided by `divisor`; half a cent rounds away from zero, as Pagestone does. */
function cents(a: string, b: string, divisor = 1n): bigint {
  const [x, y] = [a, b].map((text) => {
    if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`"${text}" is not a decimal such as "18.50".`);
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
    if (Number(rate) === 0)
      throw new Error("A tax rate of 0 needs a reason in the XML. See the page.");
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
    date(WORDS.dueDate, invoice.dueDate),
    { label: WORDS.buyerReference, value: invoice.buyerReference },
    ...(invoice.correctedInvoice === undefined
      ? []
      : [{ label: WORDS.correctedInvoice, value: invoice.correctedInvoice }]),
  ];
}

/** The lines on the page. A discount is a line below zero, so the page's net total is the XML's. */
function itemsOf(invoice: Invoice) {
  const lines = invoice.lines.map(({ name, quantity, unit, unitPrice, taxRate }) => {
    const word = UNITS[unit];
    if (word === undefined) throw new Error(`Add the unit ${unit} to UNITS.`);
    return { description: name, quantity, unit: word, unitPrice, taxRate };
  });
  const discounts = (invoice.discounts ?? []).map(({ reason, amount, taxRate }) => {
    return { description: reason, quantity: "-1", unitPrice: amount, taxRate };
  });
  return [...lines, ...discounts];
}

/** The request Pagestone prints. It computes the amounts on the page itself, by the same rules. */
export function pageOf(invoice: Invoice) {
  const { seller, buyer } = invoice;
  const address = {
    type: "address",
    label: `${seller.name}, ${seller.street}, ${seller.postcode} ${seller.city}`,
    lines: [buyer.name, buyer.street, `${buyer.postcode} ${buyer.city}`],
  };
  const payment = {
    type: "address",
    lines: [
      `IBAN ${seller.iban}`,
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
      title: `${WORDS[invoice.kind]} ${invoice.number}`,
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

/** The same data in the names the library takes: those of UBL, one of the two XML formats. */
export function xmlOf(invoice: Invoice): InvoiceXml {
  const corrected = { "cac:InvoiceDocumentReference": { "cbc:ID": invoice.correctedInvoice } };
  const account = { "cbc:ID": invoice.seller.iban };
  const xml = {
    "cbc:ID": invoice.number,
    "cbc:IssueDate": invoice.issueDate,
    "cbc:DueDate": invoice.dueDate,
    "cbc:InvoiceTypeCode": invoice.kind === "invoice" ? "380" : "381",
    "cbc:DocumentCurrencyCode": "EUR",
    "cbc:BuyerReference": invoice.buyerReference,
    ...(invoice.correctedInvoice !== undefined && { "cac:BillingReference": [corrected] }),
    "cac:AccountingSupplierParty": { "cac:Party": sellerOf(invoice) },
    "cac:AccountingCustomerParty": { "cac:Party": partyOf(invoice.buyer) },
    "cac:Delivery": { "cbc:ActualDeliveryDate": invoice.deliveryDate },
    // 58 is a SEPA credit transfer
    "cac:PaymentMeans": [{ "cbc:PaymentMeansCode": "58", "cac:PayeeFinancialAccount": account }],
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
    pdf: { buffer: page, filename: `${invoice.number}.pdf`, mimetype: "application/pdf" },
  });
  if (typeof pdf === "string") throw new Error("The library returned XML instead of a PDF.");
  return pdf;
}

/** The invoice's page, printed by the installed command `pagestone`. */
function print(invoice: Invoice): Uint8Array {
  const folder = mkdtempSync(join(tmpdir(), "e-invoice-"));
  try {
    writeFileSync(join(folder, "page.json"), JSON.stringify(pageOf(invoice)));
    execFileSync("pagestone", ["render", "page.json", "--output", "page.pdf"], {
      cwd: folder,
      stdio: "inherit",
    });
    return readFileSync(join(folder, "page.pdf"));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

if (import.meta.main) {
  const [input, output] = process.argv.slice(2);
  if (input === undefined || output === undefined) {
    throw new Error("Usage: node e-invoice.mts <invoice.json> <invoice.pdf>");
  }
  const invoice = JSON.parse(readFileSync(input, "utf8")) as Invoice;
  writeFileSync(output, await embed(invoice, print(invoice)));
}
