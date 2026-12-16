// A DOMPurify instance on its own jsdom window, as DOMPurify recommends for Node.js. Each sanitiser
// (text blocks, chart SVG) takes one of its own, so the configuration and hooks of one never
// apply to the other. jsdom runs no scripts and loads no resources unless told to.
import createDOMPurify, { type DOMPurify } from "dompurify";
import { JSDOM } from "jsdom";

/** A new DOMPurify instance. Throws when jsdom lacks what DOMPurify needs to sanitise. */
export function createPurifier(): DOMPurify {
  const purifier = createDOMPurify(new JSDOM("").window);
  // without the DOM features it needs, DOMPurify returns its input unchanged: refuse to start instead
  if (!purifier.isSupported) throw new Error("DOMPurify does not support this jsdom window");
  return purifier;
}
