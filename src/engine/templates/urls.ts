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

/** Each `url()` of the stylesheet `css` that names none of `pictures`, with its line. */
export function unknownUrls(
  css: string,
  pictures: Readonly<Record<string, unknown>>,
): { readonly name: string; readonly line: number }[] {
  // a comment keeps its line breaks, so the lines stay
  const code = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) => comment.replace(/[^\n]/g, " "));
  return [...code.matchAll(URL_OF)].flatMap((match) => {
    const name = nameIn(match[1] ?? "");
    // Liquid in it is known only when it renders; `#` and `data:` load nothing
    if (/^(?:#|data:)/i.test(name) || /[{}]/.test(name) || Object.hasOwn(pictures, name)) return [];
    return [{ name, line: code.slice(0, match.index).split("\n").length }];
  });
}
