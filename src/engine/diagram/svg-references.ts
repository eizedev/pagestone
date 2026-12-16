// What references inside an SVG make Chromium draw. A `use`, a mask, a clip path, a marker, a
// pattern or a filter draws its target again wherever it is referenced, so references to elements
// that themselves reference multiply: 3 KB of nested masks, clip paths, markers or patterns kept
// Chromium busy past the print timeout or crashed it. Gradients only paint, so a reference to one
// costs nothing, and a gradient may take its stops from another, as drawing programs write.
//
// Two rules bound it. A referenced element may hold no reference to anything but a gradient, so
// nothing multiplies. And all references in attributes together may draw no more elements than a
// drawing may hold. A reference in a <style> rule follows the first rule only: what it applies to
// depends on its selector. Drawing with filters still costs time by area; the print timeout bounds
// that (pdf/chromium).

/** The id an attribute value or a stylesheet references: `url(#id)`, or `#id` in an `href`. */
const URL_REFERENCE = /url\(\s*['"]?#([^'")\s]+)/g;
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
const PAINT_ONLY = new Set(["linearGradient", "radialGradient"]);

/** The ids an element's attributes reference. */
function referencesOf(element: Element): string[] {
  const ids: string[] = [];
  for (const attribute of element.attributes) {
    const isHref =
      attribute.localName === "href" &&
      (attribute.namespaceURI === null || attribute.namespaceURI === XLINK_NAMESPACE);
    const value = attribute.value.trim();
    if (isHref && value.startsWith("#")) ids.push(value.slice(1));
    for (const match of value.matchAll(URL_REFERENCE)) ids.push(match[1] ?? "");
  }
  return ids;
}

/**
 * Throws `refuse(reason)` when the references of the SVG under `root` multiply, or draw more than
 * `mostDrawn` elements together.
 */
export function checkReferences(
  root: Element,
  mostDrawn: number,
  refuse: (reason: string) => Error,
): void {
  const document = root.ownerDocument;
  const elements = [root, ...root.querySelectorAll("*")];
  const costly = (id: string) => {
    const target = document.getElementById(id);
    return target !== null && !PAINT_ONLY.has(target.localName) ? target : undefined;
  };
  // the elements whose own attributes draw another element
  const drawing = new Set(elements.filter((element) => referencesOf(element).some(costly)));
  const styled = elements
    .filter((element) => element.localName === "style")
    .flatMap((style) =>
      [...style.textContent.matchAll(URL_REFERENCE)].map((match) => match[1] ?? ""),
    );
  const sizes = new Map<Element, number>();
  const sizeOf = (target: Element) => {
    let size = sizes.get(target);
    if (size === undefined) {
      const inside = [target, ...target.querySelectorAll("*")];
      if (inside.some((element) => drawing.has(element)))
        throw refuse("a reference inside a referenced element");
      size = inside.length;
      sizes.set(target, size);
    }
    return size;
  };
  for (const id of styled) {
    const target = costly(id);
    if (target !== undefined) sizeOf(target);
  }
  let drawn = 0;
  for (const element of drawing) {
    for (const id of referencesOf(element)) {
      const target = costly(id);
      if (target === undefined) continue;
      drawn += sizeOf(target);
      if (drawn > mostDrawn) throw refuse("references that draw too much");
    }
  }
}
