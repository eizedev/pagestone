// ECharts measures text to lay out labels, legends and titles. On the server it has no canvas, and
// its fallback guesses widths from one table for a 12px sans-serif. Pagestone gives it the widths
// of the body font instead, so a label gets the room it takes in the printed PDF. ECharts holds
// one measuring function per process, and this module sets it once, when the renderer loads.
import { textWidth, type FaceWeight } from "../../fonts/metrics.ts";
import { setPlatformAPI } from "./library.ts";

/**
 * The size and weight in a CSS font shorthand as ECharts writes it, such as `bold 10px 'Inter'`.
 * A weight of 600 or more measures as bold, as the bold face is the one the templates embed.
 */
function parseFont(font: string): { size: number; weight: FaceWeight } {
  const size = /(?<!\d)(\d+(?:\.\d+)?)px/.exec(font);
  const heavy = /(?:^|\s)(?:bold|bolder|[6-9]00)(?:\s|$)/.test(font);
  return { size: size ? Number(size[1]) : DEFAULT_SIZE, weight: heavy ? "bold" : "regular" };
}

/** ECharts' own default size, for a font without one; a chart always sets its sizes. */
const DEFAULT_SIZE = 12;

/** The width ECharts asks for. Line height comes from the same call (the width of a wide character). */
function measureText(text: string, font?: string): { width: number } {
  const { size, weight } = parseFont(font ?? "");
  return { width: textWidth(text, size, weight) };
}

setPlatformAPI({ measureText });
