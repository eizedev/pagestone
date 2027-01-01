// The operator's fonts one document prints in: those of fonts.dir its design names, and which of
// them its body text takes. What measures a text (metrics.ts) and what embeds a font (embed.ts) asks
// here, so both always take the font that prints. The document renders inside `printingIn`, which
// holds them for everything it calls, also across waits and beside other documents: ECharts measures
// through one function for the whole process and could not be handed them. Outside a document, and
// in one whose design names none of the operator's fonts, only the bundled fonts count.
import { AsyncLocalStorage } from "node:async_hooks";
import type { TokenDocument } from "../schema/types.ts";
import { cssName } from "../tokens/css.ts";
import { resolveTokens } from "../tokens/dtcg.ts";
import { FACES, SYMBOL_FACES } from "./faces.ts";
import { drawnFonts, OWN_PROPERTIES, type Drawing } from "./carried.ts";
import type { OperatorFont } from "./font-file.ts";
import type { OperatorFonts } from "./folder.ts";

/** The two weights a text is measured in: 600 and above prints in the bold face. */
export type FaceWeight = "regular" | "bold";

interface FontList {
  readonly property: string;
  readonly names: readonly string[];
}

export interface FontsInUse {
  /** Every weight and style of the families the design names. */
  readonly named: readonly OperatorFont[];
  /** The font lists of the design, each with its CSS property. */
  readonly lists: readonly FontList[];
  /**
   * The body text's fonts in the order of the design's list, each with the file that prints in this
   * weight; undefined stands for the bundled body font.
   */
  readonly body: Readonly<Record<FaceWeight, readonly (OperatorFont | undefined)[]>>;
  /** The body text's fonts the document's drawings carry (drawnFonts). */
  readonly drawn: ReadonlySet<OperatorFont>;
  /** The families that fit one drawing but not all of this document's together. */
  readonly leftOut: readonly string[];
}

const inUse = new AsyncLocalStorage<FontsInUse>();

/** The operator's fonts of the document that renders now, or undefined where it has none. */
export const fontsInUse = (): FontsInUse | undefined => inUse.getStore();

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The families of the operator's fonts, in lower case: CSS compares them without regard to case. */
export const familiesOf = (fonts: OperatorFonts): ReadonlySet<string> =>
  new Set(Object.values(fonts).map(({ family }) => family.toLowerCase()));

/** How far a weight is from the one CSS looks for, in the order it takes them (CSS Fonts 4, 5.2). */
function distance(weight: number, wanted: number): number {
  const beyond = 1000;
  if (wanted >= 400 && wanted <= 500) {
    if (weight >= wanted && weight <= 500) return weight - wanted;
    return weight < wanted ? beyond + wanted - weight : 2 * beyond + weight - wanted;
  }
  const [near, far] =
    wanted < 400 ? [wanted - weight, weight - wanted] : [weight - wanted, wanted - weight];
  return near >= 0 ? near : beyond + far;
}

/** The font of `family` that prints upright text of the weight `wanted`, or undefined for none. */
function faceFor(
  fonts: Iterable<OperatorFont>,
  family: string,
  wanted: number,
): OperatorFont | undefined {
  const own = [...fonts].filter((font) => same(font.family, family));
  const upright = own.filter(({ italic }) => !italic);
  return (upright.length > 0 ? upright : own).sort(
    (a, b) => distance(a.weight, wanted) - distance(b.weight, wanted),
  )[0];
}

/**
 * The families of `fonts` that lack upright files for regular or bold text, each with the weight it
 * lacks: Chromium draws a missing bold by thickening the regular face, and prints regular text in
 * the bold one.
 */
export function incompleteFamilies(
  fonts: OperatorFonts,
): readonly { readonly family: string; readonly lacks: FaceWeight }[] {
  const all = Object.values(fonts);
  const families = new Map(all.map(({ family }) => [family.toLowerCase(), family]));
  return [...families.values()].flatMap((family) => {
    const own = all.filter((font) => same(font.family, family) && !font.italic);
    const has = (bold: boolean) => own.some(({ weight }) => weight >= 600 === bold);
    return [
      ...(has(false) ? [] : [{ family, lacks: "regular" } as const]),
      ...(has(true) ? [] : [{ family, lacks: "bold" } as const]),
    ];
  });
}

const namesIn = (value: unknown): readonly string[] =>
  typeof value === "string" ? [value] : (value as readonly string[]);

const SYMBOLS = SYMBOL_FACES[0].family;
const BODY = FACES.regular.family;
const MONO = FACES.mono.family;

/**
 * The family list `names` with the bundled fonts in it, where it names a font of the operator's: a
 * character that font lacks prints in a bundled one, the same on every machine, before any family of
 * the list that only some machines have.
 */
function withBundled(names: readonly string[], own: ReadonlySet<string>, bundled: string) {
  if (!names.some((name) => own.has(name.toLowerCase()))) return names;
  const embedded = new Set([...own, ...[BODY, MONO, SYMBOLS].map((name) => name.toLowerCase())]);
  const first = names.findIndex((name) => !embedded.has(name.toLowerCase()));
  // a list that starts with a family nobody embeds keeps its order: it prints there first
  const at = first === -1 ? names.length : Math.max(first, 1);
  const lacking = [bundled, SYMBOLS].filter((name) => !names.some((each) => same(each, name)));
  return [...names.slice(0, at), ...lacking, ...names.slice(at)];
}

/** The design with the bundled fonts behind the operator's in every font list (withBundled). */
function designWith(design: TokenDocument, own: ReadonlySet<string>): TokenDocument {
  const copy = structuredClone(design);
  for (const { path, type, value, aliasOf } of resolveTokens(design.tokens)) {
    if (type !== "fontFamily" || aliasOf !== undefined) continue;
    const bundled = path.at(-1) === "mono" ? MONO : BODY;
    let node: Record<string, unknown> = copy.tokens;
    for (const name of path) node = node[name] as Record<string, unknown>;
    node.$value = withBundled(namesIn(value), own, bundled);
  }
  return copy;
}

/**
 * Calls `work` with the design as it prints, and with the operator's `fonts` it names in use for
 * all that `work` measures and embeds. `drawingsOf` gives the document's drawings, which share what
 * they may carry of the fonts; it is asked only where the design names one of them.
 */
export function printingIn<T>(
  design: TokenDocument | undefined,
  fonts: OperatorFonts,
  work: (design: TokenDocument | undefined) => T,
  drawingsOf: () => readonly Drawing[] = () => [],
): T {
  const own = familiesOf(fonts);
  if (own.size === 0) return work(design);
  const printed = design === undefined ? undefined : designWith(design, own);
  const tokens = printed === undefined ? [] : resolveTokens(printed.tokens);
  const valueOf = (name: string) => tokens.find(({ path }) => path.join(".") === name)?.value;
  const bodyNames = namesIn(valueOf("font.family.body") ?? [BODY]);
  const lists = [
    { property: OWN_PROPERTIES[0] ?? "", names: bodyNames },
    { property: OWN_PROPERTIES[1] ?? "", names: namesIn(valueOf("font.family.mono") ?? [MONO]) },
    ...tokens
      .filter(({ type }) => type === "fontFamily")
      .map(({ path, value }) => ({ property: cssName(path), names: namesIn(value) })),
  ];
  const named = new Set(lists.flatMap(({ names }) => names).map((name) => name.toLowerCase()));
  const files = Object.values(fonts).filter(({ family }) => named.has(family.toLowerCase()));
  if (files.length === 0) return work(printed);
  const bodyIn = (weight: number) =>
    bodyNames.flatMap((name) => {
      const font = faceFor(files, name, weight);
      // a file with the family of the bundled font stands before it, not in its place
      return [...(font === undefined ? [] : [font]), ...(same(name, BODY) ? [undefined] : [])];
    });
  const bold = Number(valueOf("font.weight.bold") ?? FACES.bold.weight);
  const body = { regular: bodyIn(FACES.regular.weight), bold: bodyIn(bold) };
  const drawn = drawnFonts(body, drawingsOf());
  return inUse.run({ named: files, lists, body, ...drawn }, () => work(printed));
}
