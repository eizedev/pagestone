// The link targets a finished PDF may hold, and the fields a mailto: link may carry in it: a
// subject, a body and more recipients. Any other field, such as `attach`, which some mail clients
// have honoured, makes the print page drop the link's target and the check refuse the PDF. The
// sanitiser asks printedTarget() first, so that a warning tells of the dropped target. The print
// page cannot import these functions, as it runs in the page: it gets the list and keeps its own
// copy of both tests (chromium/print-page.ts).

/** The query fields a mailto: link may have, in lower case. */
export const MAILTO_FIELDS: readonly string[] = Object.freeze(["subject", "body", "cc", "bcc"]);

/**
 * Whether every field in the query of a mailto: address is one of MAILTO_FIELDS, with `&` as the
 * only separator and no encoded `?` before the query.
 */
export function onlyMailtoFields(address: string): boolean {
  const query = address.indexOf("?");
  // an encoded "?" before the query, or ";" as a separator, which some clients read as a field
  const head = query < 0 ? address : address.slice(0, query);
  if (/%3f/i.test(head) || (query >= 0 && address.includes(";", query))) return false;
  if (query < 0) return true;
  return address
    .slice(query + 1)
    .split("&")
    .every((field) => {
      if (field === "") return true;
      try {
        const name = decodeURIComponent(field.split("=", 1)[0] ?? "");
        return MAILTO_FIELDS.includes(name.toLowerCase());
      } catch {
        // a name with a broken percent escape
        return false;
      }
    });
}

/**
 * Whether the print page keeps `href` as a link's target: a fragment, or an https or mailto address
 * that is valid, and a mailto one with only the fields above. It is read as limitLinks reads it.
 */
export function printedTarget(href: string): boolean {
  // the URL parser drops tabs and line breaks anywhere, and controls and spaces at the start
  // eslint-disable-next-line no-control-regex -- the URL parser's leading characters
  const target = href.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, "");
  if (target.startsWith("#")) return true;
  if (!URL.canParse(target)) return false;
  const written = new URL(target).href;
  if (!/^(?:https:|mailto:)[\x21-\x7e]*$/.test(written)) return false;
  return !written.startsWith("mailto:") || onlyMailtoFields(written);
}
