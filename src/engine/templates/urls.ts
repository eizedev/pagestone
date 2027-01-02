// The pictures a stylesheet of a template names in `url()`. The worker replaces each by its mark
// (pictures.ts), and the folder's check finds those that do not exist. Loaded in the worker: it imports
// nothing.

/** A `url()` of a stylesheet, with what stands in it. */
const URL_OF = /\burl\(([^()]*)\)/gi;

/** The name in a `url()`, without its quotes. */
const nameIn = (content: string) => {
  const name = content.trim();
  const quote = name.charAt(0);
  const quoted = name.length > 1 && /["']/.test(quote) && name.endsWith(quote);
  return quoted ? name.slice(1, -1).trim() : name;
};

/** `css` with the mark of each picture a `url()` names in its place. */
export const markUrls = (css: string, marks: Readonly<Record<string, string>>): string =>
  css.replace(URL_OF, (whole, content: string) => {
    const name = nameIn(content);
    const mark = Object.hasOwn(marks, name) ? marks[name] : undefined;
    return mark === undefined ? whole : `url("${mark}")`;
  });

/** The most places of a stylesheet one look at it gives: enough to correct it by. */
const MOST_PLACES = 20;

/** A name a stylesheet holds, and its line. */
interface NamedAt {
  readonly name: string;
  readonly line: number;
}

/** The first names a stylesheet holds, and whether there are more. */
export interface Places {
  readonly places: readonly NamedAt[];
  readonly more: boolean;
}

/** The stylesheet `css` with its comments blank; they keep their line breaks, so the lines stay. */
export const withoutComments = (css: string): string =>
  css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) => comment.replace(/[^\n]/g, " "));

/**
 * The first names that `pattern`, with one group and the flag g, finds in `code` and `isMeant` takes,
 * each with its line. The lines are counted from one name to the next, so a long stylesheet stays quick.
 */
export function placesOf(
  code: string,
  pattern: RegExp,
  isMeant: (name: string) => boolean,
): Places {
  const places: NamedAt[] = [];
  let line = 1;
  let at = 0;
  for (const { index, 1: content = "" } of code.matchAll(pattern)) {
    const name = nameIn(content);
    if (!isMeant(name)) continue;
    if (places.length === MOST_PLACES) return { places, more: true };
    for (; at < index; at += 1) if (code[at] === "\n") line += 1;
    places.push({ name, line });
  }
  return { places, more: false };
}

/** The first `url()`s of the stylesheet `css` that name no picture that `isKnown`, each with its line. */
export const unknownUrls = (css: string, isKnown: (name: string) => boolean): Places =>
  placesOf(
    withoutComments(css),
    URL_OF,
    // Liquid in it is known only when it renders; `#` and `data:` load nothing
    (name) => !/^(?:#|data:)/i.test(name) && !/[{}]/.test(name) && !isKnown(name),
  );
