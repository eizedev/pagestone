// Puts named values into a text block after it was parsed and sanitised, so a value is never read as
// Markdown or HTML: it prints as typed. In text, code included, a value stands escaped, as it
// prints. In a link's address it stands percent-encoded, and an address it would break or lead
// elsewhere is dropped (filled-address.ts). No other attribute takes a value: none of them prints.
import { escapeHtml } from "../html/html.ts";
import type { FilledValues } from "../values/fill.ts";
import { replacePlaceholders } from "../values/placeholders.ts";
import { filledAddress } from "./filled-address.ts";
import { TextLimitError, utf8Bytes } from "./limits.ts";

/** Where the tag at `start` of sanitised HTML ends: its attributes all stand in double quotes. */
function tagEnd(html: string, start: number): number {
  let quoted = false;
  for (let at = start; at < html.length; at += 1) {
    const character = html.charAt(at);
    if (character === '"') quoted = !quoted;
    else if (character === ">" && !quoted) return at + 1;
  }
  return html.length;
}

/** The tags and the texts of sanitised HTML, in their order; a tag starts with `<`, no text does. */
function* partsOf(html: string): Generator<string> {
  for (let at = 0; at < html.length;) {
    const next = html.indexOf("<", at);
    const end = next === at ? tagEnd(html, at) : next === -1 ? html.length : next;
    yield html.slice(at, end);
    at = end;
  }
}

const HREF = / href="([^"]*)"/;
/** Braces as an address holds them once Markdown wrote it. */
const ENCODED_PLACEHOLDER = /%7B%7B((?:%20|[A-Za-z0-9_-])*)%7D%7D/gi;

const REFERENCES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&nbsp;": "\u00a0",
};
const unescaped = (value: string) =>
  value.replace(/&(?:amp|lt|gt|quot|nbsp);/g, (reference) => REFERENCES[reference] ?? reference);

/** Sanitised HTML with its values, and the link addresses that went because a value broke them. */
export interface FilledHtml {
  readonly html: string;
  readonly links: number;
  /** The bytes of the HTML, and the characters of every address that was made for it and dropped. */
  readonly bytes: number;
}

/**
 * `clean` with `values` filled in. Throws a TextLimitError once it is over `outputBytes`, where an
 * address that was made and dropped counts as one that prints.
 */
export function fillHtml(clean: string, values: FilledValues, outputBytes: number): FilledHtml {
  const most = outputBytes;
  let links = 0;
  let bytes = 0;
  const inTag = (tag: string) =>
    // the first `href` in a tag that is one: no other attribute's value holds an unescaped quote
    tag.replace(HREF, (whole, address: string) => {
      const written = address.replace(
        ENCODED_PLACEHOLDER,
        (_, name: string) => `{{${name.replaceAll("%20", " ")}}}`,
      );
      const filled = filledAddress(unescaped(written), values);
      if (filled === undefined) return whole;
      if (filled.address !== undefined) return ` href="${escapeHtml(filled.address)}"`;
      links += 1;
      bytes += filled.read;
      return "";
    });
  const inText = (text: string) =>
    replacePlaceholders(
      text,
      (name) => {
        const found = values.get(name);
        return found && escapeHtml(found.shown);
      },
      most,
    );
  const parts = Array.from(partsOf(clean), (part) => {
    const filled = part.startsWith("<") ? inTag(part) : inText(part);
    bytes += utf8Bytes(filled);
    if (bytes > outputBytes) throw new TextLimitError("text-output-too-large", outputBytes, bytes);
    return filled;
  });
  return { html: parts.join(""), links, bytes };
}
