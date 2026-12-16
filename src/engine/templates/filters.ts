// The filters Pagestone adds to Liquid for its templates. Liquid escapes every output for HTML, which
// is the wrong escaping inside a <style> element: there the browser reads CSS, not HTML.

/** A character CSS reads as itself inside a string, and HTML escaping leaves as it is. */
const PLAIN = /^[A-Za-z0-9 ]$/u;

/**
 * Text for the inside of a CSS string, such as `content: "{{ title | css_escape }}"` in a page's
 * header. Every character but a letter, a digit and a space becomes a CSS escape: a backslash, its
 * code point in hex and a space that ends the escape. So no quote, backslash, line break, `<` or
 * `}` reaches the stylesheet, and the result has nothing HTML escaping would change.
 */
function cssEscape(value: unknown): string {
  // text and numbers print as Liquid writes them; nothing, and anything else, prints as empty
  // text, as Liquid's own escape filter prints nothing
  const text = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  let escaped = "";
  for (const character of text) {
    escaped += PLAIN.test(character)
      ? character
      : `\\${(character.codePointAt(0) ?? 0).toString(16)} `;
  }
  return escaped;
}

/** The filters by their name in a template. */
export const TEMPLATE_FILTERS = Object.freeze({ css_escape: cssEscape });
