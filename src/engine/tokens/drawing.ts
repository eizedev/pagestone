// The checks of the design values a drawing reads: a chart (charts/theme.ts) or a diagram
// (diagram/theme.ts). A design is input, and only a plain colour, a plain length or a plain font
// name goes into a drawing's SVG. Each kind of drawing refuses a value with an error of its own.
import { readDimension } from "./css.ts";
import { cssPixels, FONT_NAME_PATTERN } from "./values.ts";

/**
 * The place of the token `name`, such as `color.chart.1`, in its design: `/tokens/color/chart/1`, or
 * "" for the design as a whole. A refused token's error carries it as its path.
 */
export const tokenPath = (name?: string): string =>
  name === undefined ? "" : `/tokens/${name.replaceAll(".", "/")}`;

/** Refuses the value of the token `name`, such as `color.chart.1`, or the design as a whole. */
export type Refuse = (message: string, name?: string) => never;

/** The token that gives the token `name` its value: itself, or the one its aliases lead to. */
export type GivenBy = (name: string) => string;

/** Each token gives its own value, as in the default design. */
export const itself: GivenBy = (name) => name;

/** The checks of one kind of drawing, each with the value and the token's name. */
export interface DesignChecks {
  /** A colour as six-digit hex; a colour with alpha is refused. */
  readonly colour: (value: unknown, name: string) => string;
  /** A length in CSS pixels, from any unit a dimension token takes, from 0 up to MOST_PX. */
  readonly pixels: (value: unknown, name: string) => number;
  /** A font family list in CSS, each name checked and quoted with single quotes. */
  readonly family: (value: unknown, name: string) => string;
}

const HEX = /^#[0-9a-f]{6}$/i;
// a colour with alpha below 1, as tokens/css.ts writes it
const SEE_THROUGH = /^#[0-9a-f]{8}$/i;

/** The largest length a drawing takes from a token, in CSS pixels: far more than a page needs. */
const MOST_PX = 1000;

/** The longest font family list a drawing takes: it is repeated into every text of the SVG. */
const MOST_FAMILY_LENGTH = 200;

/** A font name as the tokens take it, so a drawing takes every font the text around it can. */
const FONT_NAME = new RegExp(FONT_NAME_PATTERN, "u");

const GENERIC = new Set(["serif", "sans-serif", "monospace", "system-ui", "cursive", "fantasy"]);

/**
 * The checks of `drawing`, such as "a chart", which `refuse` a value the drawing cannot use.
 * A drawing refuses a colour with alpha: the contrast of an outline and of a label on a fill cannot
 * be judged for a fill the page shows through. A font name holds no quote (FONT_NAME_PATTERN) and is
 * quoted with single quotes, so the list fits into a double-quoted SVG attribute. What is refused is the
 * token that gives the value, `givenBy` the name: the one to correct.
 */
export function designChecks(
  drawing: string,
  refuse: Refuse,
  givenBy: GivenBy = itself,
): DesignChecks {
  const refused = (name: string, why: string): never => {
    const token = givenBy(name);
    return refuse(`${token} ${why}`, token);
  };
  return {
    colour(value, name) {
      if (typeof value === "string" && HEX.test(value)) return value.toLowerCase();
      if (typeof value === "string" && SEE_THROUGH.test(value))
        refused(name, `has an alpha below 1: ${drawing} needs opaque colours.`);
      return refused(name, `is not a colour ${drawing} can use.`);
    },
    pixels(value, name) {
      // a negative length, which no drawing uses, counts as none
      const length = readDimension(value);
      const px = length === undefined ? Infinity : cssPixels(length);
      return px >= 0 && px <= MOST_PX
        ? px
        : refused(name, `must be a length from 0 to ${String(MOST_PX)}px.`);
    },
    family(value, name) {
      if (typeof value !== "string") return refused(name, "must be text.");
      if (value.length > MOST_FAMILY_LENGTH) refused(name, `is too long for ${drawing}.`);
      return value
        .split(",")
        .map((part) => part.trim().replace(/^(["'])(.*)\1$/, "$2"))
        .map((part) => {
          if (!FONT_NAME.test(part)) refused(name, `has a font name ${drawing} cannot use.`);
          return GENERIC.has(part) ? part : `'${part}'`;
        })
        .join(", ");
    },
  };
}
