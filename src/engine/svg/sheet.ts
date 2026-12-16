// What the <style> elements of a drawing add to each element: the references and the pictures
// (filters, masks) of the rules that match it. A rule with a plain selector counts for the
// elements it matches, as jsdom matches them; any other rule, and every at-rule or nested rule,
// counts for every element. That is more than Chromium draws, never less.
import { DRAWING_ELEMENTS } from "./elements.ts";
import {
  addPictures,
  noPictures,
  picturesIn,
  picturesOf,
  readStylesheet,
  referencedIds,
  splitTop,
  type Pictures,
} from "./style.ts";

/** What CSS adds to one element: references by what they draw, and pictures. */
export interface Styled {
  /**
   * Targets drawn for the element, such as a filter or a mask, each with how often the rules name
   * it: more than Chromium draws, since one value of a property applies, never less.
   */
  readonly targets: Map<string, number>;
  /** Targets the element paints its fill or its stroke with; its children inherit them. */
  readonly fill: Set<string>;
  readonly stroke: Set<string>;
  /** Markers, drawn at every vertex, each with how often the rules name it. */
  readonly markers: Map<string, number>;
  readonly pictures: Pictures;
}

/** Adds `times` to the count of `id`. */
const counted = (counts: Map<string, number>, id: string, times = 1) =>
  counts.set(id, (counts.get(id) ?? 0) + times);

/** What the stylesheets add: to the elements their rules match, and to every element. */
export interface SheetCosts {
  readonly matched: Map<Element, Styled>;
  readonly every: Styled;
}

const empty = (): Styled => ({
  targets: new Map(),
  fill: new Set(),
  stroke: new Set(),
  markers: new Map(),
  pictures: noPictures(),
});

/** Properties that apply to the element alone; its children do not inherit them. */
const OWN = /^(?:-webkit-)?(?:filter|mask(?:-.*)?|clip-path)$/;
const PAINT_TARGETS = new Set(["linearGradient", "radialGradient", "pattern"]);

/** A selector part: an element of the drawing, or `*`, with classes, ids and plain attributes. */
const SUFFIX = String.raw`(?:[.#][\w-]+|\[[a-z][a-z0-9-]*(?:="[^"[\],]*")?\])`;
const COMPOUND = new RegExp(String.raw`^(?:(?:[A-Za-z]+|\*)${SUFFIX}*|${SUFFIX}+)$`);

/**
 * Whether jsdom and Chromium match `selector` alike: element names, classes, ids, attributes with
 * a value in double quotes, and the descendant and child combinators. An element name must be one
 * a drawing may hold, written as SVG writes it, so the match is the same whether names are compared
 * in their case or not.
 */
function isPlain(selector: string): boolean {
  return selector.split(",").every((complex) => {
    const parts = complex.trim().split(/\s*>\s*|\s+/);
    return parts.every((part) => {
      const name = /^[A-Za-z]+/.exec(part)?.[0];
      return COMPOUND.test(part) && (name === undefined || DRAWING_ELEMENTS.has(name));
    });
  });
}

/**
 * How many element visits all matching may take: a rule is matched against every element, and
 * drawings at the element bound with thousands of rules would hold Node.js for long. Rules past
 * it count for every element.
 */
const MOST_VISITS = 2_000_000;

/** Adds what `value` of `property` references and draws to `styled`, `every` for what it cannot place. */
function addDeclaration(
  styled: Styled,
  every: Styled,
  [property, value]: [string, string],
  targetOf: (id: string) => Element | null,
) {
  const placed = !property.startsWith("--");
  for (const id of referencedIds(value)) {
    // a reference to nothing draws nothing; kept, it would be visited for every element matched
    if (targetOf(id) === null) continue;
    if (placed && OWN.test(property)) counted(styled.targets, id);
    else if (placed && (property === "fill" || property === "stroke")) styled[property].add(id);
    else addLoose(every, id, targetOf);
  }
  const pictures = placed ? picturesOf(property, value) : picturesIn(value);
  const into = placed ? styled : every;
  addPictures(into.pictures, pictures);
}

/** Adds a reference whose property is unknown to `every`, by what its target is. */
function addLoose(every: Styled, id: string, targetOf: (id: string) => Element | null) {
  const target = targetOf(id);
  if (target === null) return;
  if (target.localName === "marker") counted(every.markers, id);
  else if (PAINT_TARGETS.has(target.localName)) {
    every.fill.add(id);
    every.stroke.add(id);
  } else counted(every.targets, id);
}

/** Adds CSS that is not read declaration by declaration to `every`. */
function addText(every: Styled, text: string, targetOf: (id: string) => Element | null) {
  for (const id of referencedIds(text)) addLoose(every, id, targetOf);
  const pictures = picturesIn(text);
  addPictures(every.pictures, pictures);
}

/** `more` added to `styled`, in place: copying would take the square of the rules' size. */
function merge(styled: Styled, more: Styled): void {
  for (const [id, times] of more.targets) counted(styled.targets, id, times);
  for (const [id, times] of more.markers) counted(styled.markers, id, times);
  for (const id of more.fill) styled.fill.add(id);
  for (const id of more.stroke) styled.stroke.add(id);
  addPictures(styled.pictures, more.pictures);
}

/** The elements `selector` matches, or undefined for one jsdom cannot read, which Chromium skips. */
function matching(document: Document, selector: string): NodeListOf<Element> | undefined {
  try {
    return document.querySelectorAll(selector);
  } catch {
    return undefined;
  }
}

/** What the stylesheets of the drawing under `root` add to its elements. */
export function sheetCosts(root: Element): SheetCosts {
  const document = root.ownerDocument;
  const targetOf = (id: string) => document.getElementById(id);
  const matched = new Map<Element, Styled>();
  const every = empty();
  const elements = root.querySelectorAll("*").length + 1;
  let visits = 0;
  for (const style of root.querySelectorAll("style")) {
    const sheet = readStylesheet(style.textContent);
    addText(every, sheet.loose, targetOf);
    for (const { selector, body } of sheet.rules) {
      // a rule that draws nothing more needs no match
      if (!/url\(|\(|inherit/i.test(body)) continue;
      visits += elements;
      if (!isPlain(selector) || visits > MOST_VISITS) {
        addText(every, `${selector}{${body}}`, targetOf);
        continue;
      }
      const elementsOf = matching(document, selector);
      if (elementsOf === undefined) {
        addText(every, `${selector}{${body}}`, targetOf);
        continue;
      }
      if (elementsOf.length === 0) continue;
      const rule = empty();
      for (const declaration of splitTop(body, ";")) {
        const colon = declaration.indexOf(":");
        const property = declaration.slice(0, colon).trim().toLowerCase();
        addDeclaration(rule, every, [property, declaration.slice(colon + 1)], targetOf);
      }
      for (const element of elementsOf) {
        const styled = matched.get(element) ?? empty();
        merge(styled, rule);
        matched.set(element, styled);
      }
    }
  }
  return { matched, every };
}
