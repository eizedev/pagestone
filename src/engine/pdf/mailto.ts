// The fields a mailto: link may carry in a finished PDF: a subject, a body and more recipients.
// Any other field, such as `attach`, which some mail clients have honoured, makes the print page
// drop the link's target and the check refuse the PDF. The print page cannot import this function,
// as it runs in the page: it gets the list and keeps its own copy of the test.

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
