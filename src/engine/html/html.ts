// The one way blocks build HTML: the `markup` tag escapes every value it is given, unless the value is
// already Html. Html is made only here, by the tag and by `trustedHtml` for markup that passed the
// sanitiser, so a caller's text cannot reach a fragment unescaped by forgetting a call.
// The escaping makes a value safe as text and as the value of an attribute in double quotes, the
// only way the templates write attributes. It does not make a value safe where it means more than
// text: an address in `href` or `src`, CSS in `style` or `<style>`, an event attribute. Such a
// value needs a check of its own before it is placed, as a number in a width does.

const brand: unique symbol = Symbol("Html");

/**
 * The start of every id the engine gives an element of the print page, such as a chart's. A
 * caller's text may not use it (text/sanitise.ts), so a reference inside a chart cannot resolve to
 * an element of the caller's.
 */
export const ENGINE_ID_PREFIX = "ps-";

/** A piece of HTML built from escaped values. Its `text` is ready to place in a document. */
export interface Html {
  readonly [brand]: true;
  readonly text: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Text with every character that means something in HTML written as a reference.
 * @internal for counting its bytes (blocks/limits.ts) and for its tests; `markup` escapes by itself
 */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);
}

function make(text: string): Html {
  return Object.freeze({ [brand]: true as const, text });
}

function isHtml(value: unknown): value is Html {
  return typeof value === "object" && value !== null && brand in value;
}

/** A value a template places: text and numbers are escaped, Html is placed as it is. */
type Value = string | number | Html | readonly Html[];

/** The text of a value; anything that is not Html is escaped, whatever its type claims. */
function placed(value: unknown): string {
  if (isHtml(value)) return value.text;
  if (Array.isArray(value)) return value.map(placed).join("");
  return escapeHtml(String(value));
}

/** HTML from a template: `markup\`<td>${cell}</td>\`` escapes `cell` unless it is Html. */
export function markup(strings: TemplateStringsArray, ...values: readonly Value[]): Html {
  let text = strings[0] ?? "";
  values.forEach((value, index) => {
    text += placed(value) + (strings[index + 1] ?? "");
  });
  return make(text);
}

/**
 * Markup that is safe because it passed the sanitiser of text blocks (text/sanitise.ts). Nothing
 * else may come through here.
 */
export function trustedHtml(sanitised: string): Html {
  return make(sanitised);
}
