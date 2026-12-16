// Helpers for the tests of a diagram's SVG check.
import assert from "node:assert/strict";
import { DiagramError } from "../../../src/engine/index.ts";
import { SvgRefusal, checkSvg } from "../../../src/engine/diagram/svg.ts";

/** An SVG with `inner` as its content, as a drawing page returns one. */
export const svg = (inner: string, attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.5 40" style="max-width: 50%" ${attributes}>${inner}</svg>`;

/** Asserts that the check refuses `xml` as diagram content. */
export const refused = (xml: string) => {
  assert.throws(
    () => checkSvg(xml),
    (error) => error instanceof DiagramError && error.code === "diagram-content",
  );
};

/** The reason the check refuses `xml` with, or "accepted". */
export const reason = (xml: string) => {
  try {
    checkSvg(xml);
  } catch (error) {
    return error instanceof DiagramError && error.cause instanceof SvgRefusal
      ? error.cause.reason
      : "";
  }
  return "accepted";
};
