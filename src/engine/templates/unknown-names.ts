// The names a template's look gives that nothing knows: a token of its design that the default design does
// not have and nothing takes a value from, such as `color.acccent`, and a token's CSS property in its
// layout.css that no design has. Such a template prints, but without what the name was meant for.
import type { TokenDocument } from "../schema/types.ts";
import { cssName } from "../tokens/css.ts";
import { resolveTokens } from "../tokens/dtcg.ts";
import { tokens as defaults } from "../tokens/generated/default.ts";
import { defaultPathOf, defaultText } from "../tokens/defaults.ts";
import type { Template } from "./catalogue.ts";
import type { Look } from "./look.ts";
import { placesOf, withoutComments, type Places } from "./urls.ts";

/** The properties of a token's form that the engine itself sets (section-page.ts, document.ts). */
const SET_BY_ENGINE: ReadonlySet<string> = new Set([
  "--ps-page-room",
  "--ps-heading-set",
  "--ps-quiet-cell",
]);

/** A token's property in a `var()` that names nothing to print in its place. */
const USED = /\bvar\(\s*(--ps-[\w-]+)\s*\)/g;
/** A token's property in any `var()`. */
const READ = /\bvar\(\s*(--ps-[\w-]+)/g;
/** A custom property a stylesheet sets itself. */
const SET = /(?<![\w-])(--ps-[\w-]+)\s*:/g;

/** A chart takes as many series colours as a design numbers. */
const isSeries = (name: string) =>
  name.startsWith("color.chart.") && /^[1-9]\d*$/.test(name.slice("color.chart.".length));

const textsOf = ({ files, styles = {} }: Template) => [
  ...Object.values(files),
  ...Object.values(styles),
];

const found = (texts: readonly string[], pattern: RegExp): ReadonlySet<string> =>
  new Set(texts.flatMap((text) => [...text.matchAll(pattern)].map(([, name = ""]) => name)));

/**
 * The tokens of `design`, one of those `template` prints in, that change nothing: the default design has
 * none of that name, no token takes its value from it, and no file of the template reads it.
 */
export function unusedTokens(
  design: TokenDocument,
  template: Template,
): readonly (readonly string[])[] {
  const read = found(textsOf(template), READ);
  const aliased = new Set<string>();
  for (let at: Template | undefined = template; at !== undefined; at = at.base) {
    // each design as it was written: the whole look leaves out an alias that another value replaces
    for (const { aliasOf } of resolveTokens(at.look?.design?.tokens ?? {})) {
      if (aliasOf !== undefined) aliased.add(aliasOf.join("."));
    }
  }
  return resolveTokens(design.tokens)
    .map(({ path }) => path)
    .filter((path) => {
      const name = path.join(".");
      if (defaultText(path) !== undefined || isSeries(name)) return false;
      return !aliased.has(name) && !read.has(cssName(path));
    });
}

/** The name of the default design's token that is one slip away from `name`, if one is. */
export function closeTo(name: string): string | undefined {
  const names = (tree: object, above = ""): string[] =>
    Object.entries(tree).flatMap(([key, node]: [string, unknown]) =>
      typeof node === "object" && node !== null
        ? names(node, `${above}${key}.`)
        : [`${above}${key}`],
    );
  return names(defaults).find((each) => isOneSlip(each, name));
}

/** Whether one letter more, less or other, or two in the other order, makes `a` of `b`. */
function isOneSlip(a: string, b: string): boolean {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const [x, y] = [a.slice(start), b.slice(start)];
  const swapped = x.slice(2) === y.slice(2) && x[0] === y[1] && x[1] === y[0];
  return swapped || x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}

/** The properties of tokens that `css`, the layout.css of `template`, reads and neither it nor a design has. */
export function unknownProperties(
  css: string,
  template: Template,
  under: Look | undefined,
): Places {
  const own = found(textsOf(template), SET);
  const designs = [template.look?.design, under?.design];
  const given = new Set(
    designs.flatMap((design) =>
      resolveTokens(design?.tokens ?? {}).map(({ path }) => cssName(path)),
    ),
  );
  return placesOf(
    withoutComments(css),
    USED,
    (name) =>
      defaultPathOf(name) === undefined &&
      !given.has(name) &&
      !own.has(name) &&
      !SET_BY_ENGINE.has(name),
  );
}
