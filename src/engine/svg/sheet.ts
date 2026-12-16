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
  /** Targets drawn once for the element, such as a filter or a mask. */
  readonly targets: string[];
  /** Targets the element paints its fill or its stroke with; its children inherit them. */
  readonly fill: string[];
  readonly stroke: string[];
  /** Markers, drawn at every vertex. */
  readonly markers: string[];
  readonly pictures: Pictures;
}

/** What the stylesheets add: to the elements their rules match, and to every element. */
export interface SheetCosts {
  readonly matched: Map<Element, Styled>;
  readonly every: Styled;
}

const empty = (): Styled => ({
  targets: [],
  fill: [],
  stroke: [],
  markers: [],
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
    if (placed && OWN.test(property)) styled.targets.push(id);
    else if (placed && (property === "fill" || property === "stroke")) styled[property].push(id);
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
  if (target.localName === "marker") every.markers.push(id);
  else if (PAINT_TARGETS.has(target.localName)) {
    every.fill.push(id);
    every.stroke.push(id);
  } else every.targets.push(id);
}

/** Adds CSS that is not read declaration by declaration to `every`. */
function addText(every: Styled, text: string, targetOf: (id: string) => Element | null) {
  for (const id of referencedIds(text)) addLoose(every, id, targetOf);
  const pictures = picturesIn(text);
  addPictures(every.pictures, pictures);
}

/** `more` added to `styled`, a new record when there is none yet. */
function merged(styled: Styled | undefined, more: Styled): Styled {
  if (styled === undefined) return more;
  return {
    targets: [...styled.targets, ...more.targets],
    fill: [...styled.fill, ...more.fill],
    stroke: [...styled.stroke, ...more.stroke],
    markers: [...styled.markers, ...more.markers],
    pictures: {
      filters: styled.pictures.filters + more.pictures.filters,
      masks: styled.pictures.masks + more.pictures.masks,
    },
  };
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
      const elementsOf = document.querySelectorAll(selector);
      if (elementsOf.length === 0) continue;
      const rule = empty();
      for (const declaration of splitTop(body, ";")) {
        const colon = declaration.indexOf(":");
        const property = declaration.slice(0, colon).trim().toLowerCase();
        addDeclaration(rule, every, [property, declaration.slice(colon + 1)], targetOf);
      }
      for (const element of elementsOf) matched.set(element, merged(matched.get(element), rule));
    }
  }
  return { matched, every };
}
