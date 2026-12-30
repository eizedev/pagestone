// The address of a link with named values. A value stands in it percent-encoded, as the request
// gave it. Where the link leads stays with the report: a value names no host, adds or removes no
// step of a path, and adds no recipient to a mail. A placeholder in the host is told from the
// address as it is written. No encoding ensures the rest alone, as with `..`, so the address is read
// twice, with its values and with a harmless word for each, and compared. A filled address has a
// limit of its own, checked before anything reads it.
import { printedTarget } from "../pdf/mailto.ts";
import type { FilledValue, FilledValues } from "../values/fill.ts";
import { placeholderNames, replacePlaceholders } from "../values/placeholders.ts";

/** The most characters of an address with its values: more than browsers and mail programs take. */
const FILLED_ADDRESS = 8192;

/** Stands for each value in the address a filled one is compared with. */
const HARMLESS = "some-value";

/** The start of an `https` address, up to the end of its host, as the URL parser parts it. */
const TO_HOST = /^https:[/\\]*[^/\\?#]*/i;

/** Stands for that start where an address is compared: both forms share it, and it needs no reading. */
const ANY_HOST = "https://host.example";

/** The recipients of a mail, from its path and its fields `cc` and `bcc`, as a mail program may part them. */
function recipientsOf({ pathname, search }: URL): string[] {
  const copies = search.split(/[?&]/).filter((field) =>
    // printedTarget made sure that every name decodes
    /^b?cc$/i.test(decodeURIComponent(field.split("=", 1)[0] ?? "")),
  );
  return [pathname, ...copies.map((field) => field.replace(/^.*?=/, ""))].flatMap((list) =>
    list.replace(/%40/gi, "@").split(/,|;|%2c|%3b/i),
  );
}

/** The steps of a path, as whether each is empty: `.` or an empty value leaves an empty one. */
const emptySteps = ({ pathname }: URL): string =>
  pathname
    .split("/")
    .map((step) => (step === "" ? "-" : "x"))
    .join("");

/** Whether `filled` goes to the recipients of `harmless`, the same mail address without its values. */
function sameRecipients(filled: URL, harmless: URL): boolean {
  const recipients = recipientsOf(filled);
  const written = recipientsOf(harmless);
  return (
    filled.host === harmless.host &&
    recipients.length === written.length &&
    written.every((one, index) => {
      // a value may be a whole mail address, but not change the domain the report writes
      const [, domain] = one.split("@");
      const [, ...rest] = (recipients[index] ?? "").split("@");
      if (domain === undefined) return true;
      return !domain.includes(HARMLESS) && rest.length === 1 && rest[0] === domain;
    })
  );
}

/** Each value as an address holds it, made once: a long one can stand in very many links. */
const ENCODED = new WeakMap<object, string>();

function encoded(value: FilledValue): string {
  let text = ENCODED.get(value);
  if (text === undefined) {
    text = encodeURIComponent(String(value.given));
    ENCODED.set(value, text);
  }
  return text;
}

/** An address with its values. */
export interface FilledAddress {
  /** The address, or undefined when it is none a PDF may hold, too long, or leads elsewhere. */
  readonly address: string | undefined;
  /** How many characters were made and read for it, also of one that is dropped. */
  readonly read: number;
}

/** `address`, one the sanitiser kept, with its values; undefined when it holds none of them. */
export function filledAddress(address: string, values: FilledValues): FilledAddress | undefined {
  if (!placeholderNames(address).some((name) => values.has(name))) return undefined;
  // the URL parser drops tabs and line breaks anywhere, and controls and spaces at the start
  // eslint-disable-next-line no-control-regex -- the URL parser's leading characters
  const source = address.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, "");
  const start = TO_HOST.exec(source)?.[0] ?? "";
  if (placeholderNames(start).some((name) => values.has(name))) {
    return { address: undefined, read: 0 };
  }
  const mail = /^mailto:/i.test(source);
  const fill = (valueOf: (value: FilledValue) => string) =>
    replacePlaceholders(
      source,
      (name) => {
        const value = values.get(name);
        return value && valueOf(value);
      },
      FILLED_ADDRESS,
    );
  const filled = fill((value) => (mail ? encoded(value).replaceAll("%40", "@") : encoded(value)));
  if (filled.length > FILLED_ADDRESS) return { address: undefined, read: FILLED_ADDRESS };
  const read = filled.length;
  // a fragment leads into the document itself
  if (source.startsWith("#")) return { address: filled, read };
  const harmless = fill(() => HARMLESS);
  const same = mail
    ? printedTarget(filled) &&
      URL.canParse(harmless) &&
      sameRecipients(new URL(filled), new URL(harmless))
    : emptySteps(new URL(ANY_HOST + filled.slice(start.length))) ===
      emptySteps(new URL(ANY_HOST + harmless.slice(start.length)));
  return { address: same ? filled : undefined, read };
}
