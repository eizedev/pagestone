// The header and the footer of a look: its logo and one line of text at the top right, or at the top left,
// and at the foot on the left of every page but a cover (docs/concepts/templates.md#header-and-footer). The
// report's title stands on the other side of the header, the page number keeps its place; what does not fit beside them is cut, with a warning.
// Chromium lays out a page's margin boxes without cutting anything, so the room is counted here.
import { rasterSize } from "../blocks/image/raster.ts";
import { textWidth } from "../fonts/metrics.ts";
import type { TokenDocument } from "../schema/types.ts";
import { checkDrawing } from "../svg/check.ts";
import { warning, type Warn } from "../warnings.ts";
import { TEMPLATE_FILTERS } from "./filters.ts";
import { logoError, logoOf, type Look, type PageLine } from "./look.ts";
import { tokenLengths, turnedFrom, type TemplatePage } from "./page-room.ts";
import type { TemplatePicture } from "./pictures.ts";

/** The name of the look's logo among a render's pictures: no file has it. */
export const LOGO_PICTURE = "page logo";

/** How high the logo stands, in sizes of the line's text, and the most it takes of its margin and the page. */
const LOGO = Object.freeze({ lines: 2.5, ofMargin: 0.5, ofWidth: 0.3 });

/** More than the kerning and the rounding of a layout add to a measured text. */
const SPARE = 1.02;

/** The most characters of the title in the header. */
const TITLE_LENGTH = 80;

/** More digits than the most pages a report may have. */
const NUMBER = "00000 / 00000";

const PLACES = {
  header: { box: "@top-right", side: "right", align: "bottom", margin: "page.margin.top" },
  headerLeft: { box: "@top-left", side: "left", align: "bottom", margin: "page.margin.top" },
  footer: { box: "@bottom-left", side: "left", align: "top", margin: "page.margin.bottom" },
} as const;

type Place = keyof typeof PLACES;
type Line = "header" | "footer";

/** Where the line of `look` stands. */
const placeOf = (line: Line, look: Look | undefined): Place =>
  line === "header" && look?.header?.logo === "left" ? "headerLeft" : line;

/** What a page's line stands beside, and where it prints. */
interface OnPages {
  readonly title: string | undefined;
  /** The page of the template, and whether sections print on it turned. */
  readonly page: TemplatePage | undefined;
  readonly turned: boolean;
}

/** The width of a picture over its height. */
function proportion({ mediaType, content }: TemplatePicture): number {
  const bytes = Buffer.from(content, "base64");
  if (mediaType !== "image/svg+xml") {
    const { width, height } = rasterSize(bytes, mediaType, Number.POSITIVE_INFINITY);
    return width / height;
  }
  const { xml } = checkDrawing(new TextDecoder().decode(bytes), "logo");
  const root = /<svg[^<>]*>/.exec(xml)?.[0] ?? "";
  // the check gives every drawing both, as whole numbers
  const side = (pattern: RegExp) => Number(pattern.exec(root)?.[1] ?? 1);
  return side(/\swidth="(\d+)"/) / side(/\sheight="(\d+)"/);
}

/** `text` within `room`, with an ellipsis where it is cut; "" when not even one character fits. */
function fitted(text: string, room: number, widthOf: (text: string) => number): string {
  if (widthOf(text) <= room) return text;
  const characters = Array.from(text);
  while (characters.length > 0) {
    characters.pop();
    const cut = `${characters.join("").trimEnd()}…`;
    if (cut !== "…" && widthOf(cut) <= room) return cut;
  }
  return "";
}

/** A page's line as it prints: its logo in points, none without room, and its text, perhaps cut. */
interface Fitted {
  readonly logo?: { readonly width: number; readonly height: number };
  /** Between the logo and the text. */
  readonly gap: number;
  readonly text: string;
}

/** The logo and `text` of the line at `place`, in what the pages leave beside the title or the number. */
function fittedLine(
  place: Place,
  text: string,
  logo: TemplatePicture | undefined,
  tokens: TokenDocument | undefined,
  { title, page = "portrait", turned }: OnPages,
): Fitted {
  const length = tokenLengths(tokens);
  const size = length("font.size.small");
  const widthOf = (each: string) => textWidth(each, size, "regular") * SPARE;
  const across = (way: TemplatePage) => length(way === "portrait" ? "page.width" : "page.height");
  // one line for every page, so the narrowest one decides
  const width = Math.min(across(page), turned ? across(turnedFrom(page)) : Infinity);
  const inside = width - length("page.margin.inside") - length("page.margin.outside");
  const shortened = Array.from(title ?? "").slice(0, TITLE_LENGTH);
  const room =
    inside - widthOf(place === "footer" ? NUMBER : shortened.join("")) - length("space.5");
  const without = { gap: 0, text: fitted(text, room, widthOf) };
  if (logo === undefined) return without;
  const ratio = proportion(logo);
  const height = Math.min(
    size * LOGO.lines,
    length(PLACES[place].margin) * LOGO.ofMargin,
    (inside * LOGO.ofWidth) / ratio,
  );
  const shown = { width: height * ratio, height };
  if (shown.width > room) return without;
  const gap = text === "" ? 0 : length("space.3");
  const beside = fitted(text, room - shown.width - gap, widthOf);
  return { logo: shown, gap: beside === "" ? 0 : gap, text: beside };
}

/** Warns of what of a line does not print: its logo, the end of its text, or both. */
function warnCut(line: Line, lost: { logo: boolean; text: boolean }, warn: Warn | undefined) {
  if (!lost.logo && !lost.text) return;
  const what = lost.logo ? (lost.text ? "logo and text do" : "logo does") : "text does";
  const than = line === "header" ? "the report's title" : "the page number";
  const message = `The ${line}'s ${what} not fit beside ${than}, so the template's line is shortened.`;
  warn?.(warning("page-line-cut", message));
}

const pt = (value: number) => `${value.toFixed(2)}pt`;

/** The title as document.liquid shortens it. */
const shortTitle = (title: string) =>
  title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1)}…` : title;

/** The rule that gives the margin box `box` the content `text`, over what the layout gives it. */
const contentOf = (box: string, text: string) => `
  ${box} {
    content: "${TEMPLATE_FILTERS.css_escape(text)}" !important;
  }`;

/** The rule that empties the margin box `box`; `over` contentOf too. */
const emptied = (box: string, over = false) => `
  ${box} {
    content: none${over ? " !important" : ""};
  }`;

/** The rule of the margin box at `place` with `text` in small, muted letters, and `more` of its own. */
const ruleOf = (place: Place, text: string, more = "") => {
  const { box, align } = PLACES[place];
  return `
  ${box} {
    content: "${TEMPLATE_FILTERS.css_escape(text)}";
    font-family: var(--ps-font-family-body);
    font-size: var(--ps-font-size-small);
    color: var(--ps-color-text-muted);
    white-space: nowrap;
    vertical-align: ${align};
    padding-${align}: var(--ps-space-3);${more}
  }`;
};

/** The rules of a line: on all pages, and what differs on the first. */
interface Rules {
  readonly all: string;
  readonly first: string;
}

const NOTHING: Rules = { all: "", first: "" };

/** The rules of the margin box of the line `line`, and of what it moves aside. */
function boxOf(
  line: Line,
  look: Look | undefined,
  tokens: TokenDocument | undefined,
  pages: OnPages,
  warn: Warn | undefined,
): Rules {
  const { text = "", logo = false }: PageLine = look?.[line] ?? {};
  const broken = logo !== false ? logoError(look) : undefined;
  if (broken !== undefined) throw broken;
  const wanted = logo !== false ? logoOf(look) : undefined;
  if (text === "" && wanted === undefined) return NOTHING;
  const place = placeOf(line, look);
  const printed = fittedLine(place, text, wanted, tokens, pages);
  const lost = {
    logo: wanted !== undefined && printed.logo === undefined,
    text: printed.text !== text,
  };
  warnCut(line, lost, warn);
  if (printed.text === "" && printed.logo === undefined) return NOTHING;
  const { side, align } = PLACES[place];
  const picture =
    printed.logo === undefined
      ? ""
      : `
    padding-${side}: ${pt(printed.logo.width + printed.gap)};
    background: url("${LOGO_PICTURE}") no-repeat ${side} ${align} / ${pt(printed.logo.width)} ${pt(printed.logo.height)};
    background-origin: border-box;
    background-position: ${side} 0 ${align} var(--ps-space-3);`;
  const all = ruleOf(place, printed.text, picture);
  if (place !== "headerLeft") return { all, first: "" };
  // the report's title stands at the right, and on the first page, where it is the headline, not at all
  const title = pages.title === undefined ? "" : ruleOf("header", shortTitle(pages.title));
  return { all: all + title, first: contentOf("@top-left", printed.text) + emptied("@top-right") };
}

/** The text of the look's lines, for the fonts it needs. */
export const pageLineTexts = (look: Look | undefined): string[] =>
  [look?.header?.text, look?.footer?.text].filter((text) => text !== undefined);

/**
 * The CSS of the header and the footer of `look`, "" for none. Warns of a line that is cut, and throws
 * for a logo that cannot be used.
 */
export function pageLinesCss(
  look: Look | undefined,
  tokens: TokenDocument | undefined,
  pages: OnPages,
  warn: Warn | undefined,
): string {
  const lines = (["header", "footer"] as const).map((line) =>
    boxOf(line, look, tokens, pages, warn),
  );
  const [all, first] = [
    lines.map((line) => line.all).join(""),
    lines.map((line) => line.first).join(""),
  ];
  if (all === "") return "";
  const used = [PLACES.header, PLACES.footer, ...(first === "" ? [] : [PLACES.headerLeft])];
  const cover = used.map((place) => emptied(place.box, place === PLACES.headerLeft)).join("");
  const onFirst = first === "" ? "" : `\n@page :first {${first}\n}`;
  return `@page {${all}\n}${onFirst}\n@page ps-cover {${cover}\n}`;
}
