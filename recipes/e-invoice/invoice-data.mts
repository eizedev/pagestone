// What invoice.json may hold, and the check of it. A field the script does not know, a missing one or
// an empty text stops the script: passed on without a word, it would change what is billed.

/** The seller or the buyer. */
export interface Party {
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
  /** Only an invoice has one. */
  dueDate?: string;
  deliveryDate: string;
  /** The buyer's order number, or the Leitweg-ID of a German public authority. */
  buyerReference: string;
  /** The number of the invoice a credit note corrects. Only a credit note has one. */
  correctedInvoice?: string;
  /** Free text, such as terms of payment. */
  note?: string;
  seller: Party & { vatId: string; contact: string; phone: string; iban: string };
  buyer: Party;
  lines: { name: string; quantity: string; unit: string; unitPrice: string; taxRate: string }[];
  discounts?: { reason: string; amount: string; taxRate: string }[];
}

/** The units a line may use: the code in the XML (UN/ECE Recommendation 20) and its word on the page. */
export const UNITS: Readonly<Record<string, string>> = {
  C62: "Stk.",
  HUR: "Std.",
  DAY: "Tage",
  MON: "Mon.",
};

/** A check of a text: what it must be, in words, and whether it is. */
interface Text {
  readonly is: string;
  readonly test: (text: string) => boolean;
}

/** The fields of an object, a list of one kind of entry, or a text. A name ending in ? may be missing. */
type Shape = Text | readonly [Shape] | { readonly fields: Readonly<Record<string, Shape>> };

const matching = (is: string, pattern: RegExp): Text => ({
  is,
  test: (text) => pattern.test(text),
});

const TEXT = matching("a text that is not empty, on one line", /^(?=.*\S)\P{Cc}+$/u);
const DECIMAL = matching('a decimal as text, such as "18.50"', /^\d+(\.\d+)?$/);
const COUNTRIES = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
const COUNTRY: Text = {
  is: "an ISO 3166-1 country code, such as DE, or GB for the United Kingdom",
  // an alias such as UK turns into the code it stands for, so it is not its own canonical form
  test: (text) =>
    /^[A-Z]{2}$/.test(text) &&
    COUNTRIES.of(text) !== undefined &&
    Intl.getCanonicalLocales(`und-${text}`)[0] === `und-${text}`,
};
const EMAIL = matching("an email address", /^[^\s@]+@[^\s@]+$/);
const UNIT: Text = {
  is: `a unit in UNITS: ${Object.keys(UNITS).join(", ")}`,
  test: (text) => Object.hasOwn(UNITS, text),
};
const VAT_ID = matching(
  "a VAT ID without spaces, such as DE123456789, not a tax number",
  /^[A-Z]{2}[A-Z0-9+*]{2,12}$/,
);
const DATE: Text = {
  is: "a date, such as 2027-01-11",
  test: (text) =>
    /^\d{4}-\d\d-\d\d$/.test(text) &&
    !Number.isNaN(Date.parse(text)) &&
    new Date(text).toISOString().startsWith(text),
};
const TAX_RATE: Text = {
  is: "a tax rate above 0 and up to 100, such as 19 (a rate of 0 needs a reason in the XML)",
  test: (text) => DECIMAL.test(text) && Number(text) > 0 && Number(text) <= 100,
};
const IBAN: Text = {
  is: "an IBAN without spaces and with the right check digits",
  test: (text) => {
    if (!/^[A-Z]{2}\d\d[A-Z0-9]{11,30}$/.test(text)) return false;
    // the check of ISO 13616: the first four characters last, each letter as a number from 10
    const moved = text.slice(4) + text.slice(0, 4);
    const digits = moved.replaceAll(/[A-Z]/g, (letter) => String(parseInt(letter, 36)));
    return BigInt(digits) % 97n === 1n;
  },
};

const PARTY = {
  name: TEXT,
  street: TEXT,
  postcode: TEXT,
  city: TEXT,
  country: COUNTRY,
  email: EMAIL,
};

const INVOICE = {
  kind: TEXT,
  number: TEXT,
  issueDate: DATE,
  deliveryDate: DATE,
  buyerReference: TEXT,
  "note?": TEXT,
  seller: { fields: { ...PARTY, vatId: VAT_ID, contact: TEXT, phone: TEXT, iban: IBAN } },
  buyer: { fields: PARTY },
  lines: [
    {
      fields: { name: TEXT, quantity: DECIMAL, unit: UNIT, unitPrice: DECIMAL, taxRate: TAX_RATE },
    },
  ],
  "discounts?": [{ fields: { reason: TEXT, amount: DECIMAL, taxRate: TAX_RATE } }],
} as const;

/** What only one kind has: an invoice is due, a credit note names the invoice it corrects. */
const KINDS: Readonly<Record<string, Readonly<Record<string, Shape>>>> = {
  invoice: { dueDate: DATE },
  "credit-note": { correctedInvoice: TEXT },
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What is wrong with a value, each with the name of its field. */
function problemsOf(value: unknown, shape: Shape, path: string): string[] {
  if ("test" in shape) {
    return typeof value === "string" && shape.test(value) ? [] : [`${path} must be ${shape.is}.`];
  }
  if (!("fields" in shape)) {
    if (!Array.isArray(value) || value.length === 0)
      return [`${path} must be a list with entries.`];
    return value.flatMap((entry, i) => problemsOf(entry, shape[0], `${path}[${String(i)}]`));
  }
  if (!isObject(value)) return [`${path || "The file"} must be an object.`];
  const at = (name: string) => (path === "" ? name : `${path}.${name}`);
  const names = Object.keys(shape.fields).map((name) => name.replace("?", ""));
  const unknown = Object.keys(value).filter((name) => !names.includes(name));
  const known = Object.entries(shape.fields).flatMap(([key, field]) => {
    const name = key.replace("?", "");
    if (Object.hasOwn(value, name)) return problemsOf(value[name], field, at(name));
    return key.endsWith("?") ? [] : [`${at(name)} is missing.`];
  });
  return [...unknown.map((name) => `${at(name)} is not a field of this script.`), ...known];
}

/** The invoice a file holds, or an error that names every field to correct. */
export function readInvoice(json: string): Invoice {
  const value: unknown = JSON.parse(json.replace(/^\uFEFF/, ""));
  const kind = isObject(value) && typeof value["kind"] === "string" ? value["kind"] : "";
  const own = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
  const problems =
    own === undefined
      ? [`kind must be ${Object.keys(KINDS).join(" or ")}.`]
      : problemsOf(value, { fields: { ...INVOICE, ...own } }, "");
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return value as Invoice;
}
