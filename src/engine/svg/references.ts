// What an element of a drawing references in its own attributes, and the rules for markers. A
// marker is drawn again at each vertex of its path, so it may sit only on elements that draw a
// line, and its content may not filter, mask, clip or reference. cost.ts weighs what the
// references draw.
import { DRAWING_COST } from "./limits.ts";
import { SvgRefusal } from "./refusal.ts";
import {
  addPictures,
  declarations,
  noPictures,
  picturesOf,
  picturesOfStyle,
  referencedIds,
  type Pictures,
} from "./style.ts";

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
/**
 * An id a reference may name, as drawing programs write them, in any script. A reference to any
 * other, with a space, a quote, a bracket or a `%`, could be resolved by Chromium differently than
 * here. An element may still have such an id, as Mermaid writes them from a diagram's text.
 */
const PLAIN_ID = /^[\p{L}\p{M}\p{N}_.:-]+$/u;

/** What an element's own attributes reference and draw as pictures. */
export interface Own {
  /**
   * Targets drawn for the element, each with how often: a use's, a filter, a mask, a clip path, a
   * marker. A filter listed twice applies twice.
   */
  readonly targets: Map<string, number>;
  /** What a use draws: its href, or its xlink:href. */
  readonly hrefs: string[];
  /** What the element costs drawn once, by the parts of its path or its text (DRAWING_COST). */
  readonly drawn: number;
  /** The markers it draws once, at its start or end, and at most how many vertices it has. */
  readonly once: Set<string>;
  readonly vertices: number;
  /** What it paints its fill and its stroke with; its children inherit them. */
  readonly fill: string[];
  readonly stroke: string[];
  readonly pictures: Pictures;
}

/** Each reference of `value`, with the property it is the value of. */
function* urls(property: string, value: string): Generator<[string, string]> {
  for (const id of referencedIds(value)) yield [property, id];
}

/** The references of one attribute, by the property they belong to. */
function* attributeReferences(attribute: Attr): Generator<[string, string]> {
  const value = attribute.value.trim();
  const isHref =
    attribute.localName === "href" &&
    (attribute.namespaceURI === null || attribute.namespaceURI === XLINK_NAMESPACE);
  if (isHref && value.startsWith("#")) yield ["href", value.slice(1)];
  if (attribute.localName !== "style") yield* urls(attribute.localName, value);
  else for (const [property, part] of declarations(value)) yield* urls(property, part);
}

/** The attributes of an element as [property, value]. */
const presentation = (element: Element) =>
  [...element.attributes].map((attribute): [string, string] => [
    attribute.localName,
    attribute.value.trim(),
  ]);

/** What `element`'s attributes, its `style` included, reference and draw as pictures. */
export function ownOf(element: Element): Own {
  const own: Own = {
    targets: new Map(),
    hrefs: [],
    drawn: 1 + Math.floor(partsOf(element) / DRAWING_COST.partsPerElement),
    // read once here: an element inside nested targets is counted once for each
    once: onceMarkers(element),
    vertices: verticesOf(element),
    fill: [],
    stroke: [],
    pictures: noPictures(),
  };
  // a property takes one value: from an attribute, or a declaration in the style, and which one
  // Chromium takes depends on rules the count does not follow. So each id counts as often as the
  // source that names it most often
  const counts = new Map<string, Map<string, number>>();
  for (const attribute of element.attributes) {
    // a loop, not a spread: an attribute of 2 MiB holds more references than a call takes
    let source = new Map<string, number>();
    let property = "";
    const close = () => {
      const known = counts.get(property) ?? new Map<string, number>();
      for (const [id, times] of source) known.set(id, Math.max(known.get(id) ?? 0, times));
      counts.set(property, known);
    };
    for (const [named, id] of attributeReferences(attribute)) {
      if (!PLAIN_ID.test(id)) throw new SvgRefusal("a reference the check cannot read");
      if (named !== property) {
        close();
        [source, property] = [new Map<string, number>(), named];
      }
      source.set(id, (source.get(id) ?? 0) + 1);
    }
    close();
    const name = attribute.localName;
    // an attribute such as width is the shape itself, which length.ts reads: only CSS sets it apart
    const pictures =
      name === "style"
        ? picturesOfStyle(attribute.value)
        : { ...picturesOf(name, attribute.value), shapes: 0 };
    addPictures(own.pictures, pictures);
  }
  for (const [property, ids] of counts) {
    for (const [id, times] of ids) {
      // a paint is one paint, however often it is named
      if (property === "fill" || property === "stroke") own[property].push(id);
      else own.targets.set(id, (own.targets.get(id) ?? 0) + times);
      if (property === "href") own.hrefs.push(id);
    }
  }
  return own;
}

/** A number or a command in path data, read once each, from its start. */
const PATH_TOKEN = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-df-z]/gi;

/** A number in any other attribute, such as a dash array, a list of transforms or a shadow. */
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)/g;

/**
 * The numbers and commands of an element's attributes, its path and points included, and the
 * characters of its own text: whatever grows with them is drawn again each time it is drawn.
 */
function partsOf(element: Element): number {
  let parts = 0;
  for (const { localName, value } of element.attributes) {
    const token = localName === "d" || localName === "points" ? PATH_TOKEN : NUMBER;
    parts += value.match(token)?.length ?? 0;
  }
  for (const child of element.childNodes) {
    if (child.nodeType === child.TEXT_NODE) parts += child.textContent?.length ?? 0;
  }
  return parts;
}

/**
 * At most how many vertices an element has a marker drawn at: each vertex of a path or a
 * polyline takes a command or a number, so their count bounds it from above.
 */
function verticesOf(element: Element): number {
  const data = `${element.getAttribute("d") ?? ""} ${element.getAttribute("points") ?? ""}`;
  return Math.max(data.match(PATH_TOKEN)?.length ?? 0, 2);
}

/** The markers an element draws once, at its start or end, and in no other attribute. */
function onceMarkers(element: Element): Set<string> {
  const once = new Set<string>();
  const elsewhere = new Set<string>();
  const sources: [string, string][] = [
    ...presentation(element).filter(([name]) => name !== "style"),
    // as Inkscape writes them: the markers of a path in its style
    ...declarations(element.getAttribute("style") ?? ""),
  ];
  for (const [property, value] of sources) {
    const ends = property === "marker-start" || property === "marker-end";
    for (const id of referencedIds(value)) (ends ? once : elsewhere).add(id);
  }
  for (const id of elsewhere) once.delete(id);
  return once;
}

/** The elements a marker is drawn on, at their vertices. */
const MARKED = new Set(["path", "line", "polyline", "polygon"]);
const MARKER_PROPERTIES = new Set(["marker", "marker-start", "marker-mid", "marker-end"]);
/** What draws a marker's content apart. */
const DRAWS_APART = ["filter", "mask", "clip-path"];

/**
 * Refuses what lets a marker reach a path past the count of its vertices: a marker property on an
 * element that is no path, such as a group, which every path inside would inherit. A custom
 * property that references, which a path inside could take with var(), is refused for every
 * element (style.ts). A marker of `none` draws nothing.
 */
function checkMarked(element: Element): void {
  const style = declarations(element.getAttribute("style") ?? "");
  if (MARKED.has(element.localName)) return;
  const marked = [...presentation(element), ...style].some(
    ([property, value]) => MARKER_PROPERTIES.has(property) && value.toLowerCase() !== "none",
  );
  if (marked) throw new SvgRefusal("a marker on an element that is no path");
}

/** Refuses a marker whose content draws more than shapes, since it is drawn at every vertex. */
function checkMarker(marker: Element, own: Map<Element, Own>) {
  for (const element of marker.querySelectorAll("*")) {
    const style = element.getAttribute("style") ?? "";
    const apart = DRAWS_APART.some((name) => element.hasAttribute(name) || style.includes(name));
    const { targets, fill = [], stroke = [], pictures } = own.get(element) ?? {};
    const pictured = pictures !== undefined && pictures.filters + pictures.masks > 0;
    if (apart || pictured || (targets?.size ?? 0) + fill.length + stroke.length > 0) {
      throw new SvgRefusal("a marker that draws more than shapes");
    }
  }
}

/** Refuses markers on elements that draw no line, and markers that draw more than shapes. */
export function checkMarkers(elements: Element[], own: Map<Element, Own>): void {
  for (const element of elements) checkMarked(element);
  for (const marker of elements.filter((element) => element.localName === "marker")) {
    checkMarker(marker, own);
  }
}
