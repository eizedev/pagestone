// The address of a link with named values. A value stands in it percent-encoded, as the request
// gave it. Where the link leads stays with the report: a value names no host, adds or removes no
// step of a path, and adds no recipient to a mail. No encoding ensures that alone, as with `..`, so
// the address is read twice, with its values and with a harmless word for each, and compared.
import { printedTarget } from "../pdf/mailto.ts";
import type { FilledValues } from "../values/fill.ts";
import { replacePlaceholders } from "../values/placeholders.ts";

/** Stands for each value in the address a filled one is compared with. */
const HARMLESS = "some-value";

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

/** Whether `filled` leads where `harmless`, the same address without its values, leads. */
function sameWay(filled: URL, harmless: URL): boolean {
  if (harmless.protocol !== "mailto:") {
    const steps = ({ pathname }: URL) => pathname.split("/").length;
    // a last step `.` or an empty one leaves the address of the folder above
    const open = ({ pathname }: URL) => pathname.endsWith("/");
    return (
      filled.host === harmless.host &&
      !harmless.host.includes(HARMLESS) &&
      steps(filled) === steps(harmless) &&
      open(filled) === open(harmless)
    );
  }
  const recipients = recipientsOf(filled);
  const written = recipientsOf(harmless);
  return (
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

/**
 * `address` with its values, or undefined when it is then none a finished PDF may hold or leads
 * elsewhere. An address without a placeholder of theirs comes back as it is.
 */
export function filledAddress(address: string, values: FilledValues, most: number) {
  const mail = /^\s*mailto:/i.test(address);
  const filled = replacePlaceholders(
    address,
    (name) => {
      const found = values.get(name);
      if (found === undefined) return undefined;
      const encoded = encodeURIComponent(String(found.given));
      return mail ? encoded.replaceAll("%40", "@") : encoded;
    },
    most,
  );
  if (filled === address) return address;
  const harmless = replacePlaceholders(
    address,
    (name) => (values.has(name) ? HARMLESS : undefined),
    most,
  );
  if (!printedTarget(filled)) return undefined;
  // a fragment leads into the document itself
  if (filled.startsWith("#")) return harmless.startsWith("#") ? filled : undefined;
  if (!URL.canParse(harmless)) return undefined;
  return sameWay(new URL(filled), new URL(harmless)) ? filled : undefined;
}
