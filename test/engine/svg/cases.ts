// Helpers for the tests of the SVG check, which a diagram and a caller's drawing pass with their
// own profile.
import assert from "node:assert/strict";
import { checkDrawing, type Profile } from "../../../src/engine/svg/check.ts";
import { SvgRefusal } from "../../../src/engine/svg/refusal.ts";

/** An SVG with `inner` as its content, as a drawing page returns one. */
export const svg = (inner: string, attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.5 40" style="max-width: 50%" ${attributes}>${inner}</svg>`;

/** The profiles a drawing is checked with: the tables of what is refused run for each. */
export const PROFILES: readonly Profile[] = ["diagram", "caller"];

/** Asserts that the check refuses `xml`. */
export const refused = (xml: string, profile: Profile = "diagram") => {
  assert.throws(() => checkDrawing(xml, profile), SvgRefusal);
};

/** The reason the check refuses `xml` with, or "accepted". */
export const reason = (xml: string, profile: Profile = "diagram") => {
  try {
    checkDrawing(xml, profile);
  } catch (error) {
    return error instanceof SvgRefusal ? error.reason : "";
  }
  return "accepted";
};

/** The drawing cost of `xml`, which the check must accept. */
export const costOf = (xml: string, profile: Profile = "diagram") =>
  checkDrawing(xml, profile).cost;

/**
 * The milliseconds of CPU the process spent since `start`: unlike the time on the clock, it does
 * not grow when other work shares the machine.
 */
export function cpuSince(start: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}
