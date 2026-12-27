// The page each section prints on: the template's, or that page turned where the section's
// `orientation` asks for the other one (#46). A turned section starts on a new page, and so does
// the section after it: Chromium breaks the page where the CSS page changes. The template marks a
// turned section with the class `ps-section-<orientation>`, and the CSS made here turns its page,
// so a template that does not say it does so (`turnsSections`) prints every section on its page.
import type { BudgetCounter } from "../budget.ts";
import type { BlockContext } from "../blocks/context.ts";
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import type { Report, TokenDocument } from "../schema/types.ts";
import { warning, type Warn } from "../warnings.ts";
import type { Template } from "./catalogue.ts";
import { blockRoom, pageLies, pageRoom, turnedFrom, type TemplatePage } from "./page-room.ts";

/**
 * The block limits a page holds in place of the defaults. A landscape page is 1.5 times as wide,
 * and fits about 1.5 times as many columns: measured, 13 instead of 8 on one line
 * (pivotValueColumns in blocks/limits.ts). So 18, 1.5 times the 12 of a portrait page.
 */
export const PAGE_BLOCK_LIMITS: Readonly<Record<TemplatePage, Partial<BlockLimits>>> =
  Object.freeze({ portrait: {}, landscape: { pivotValueColumns: 18 } });

/** The columns of values a pivot gets on a page that lies so, in a template that sets no limit. */
const columnsOn = (page: TemplatePage) =>
  PAGE_BLOCK_LIMITS[page].pivotValueColumns ?? BLOCK_LIMITS.pivotValueColumns;

/**
 * The block limits of a page of the template turned to `orientation`: as many more or fewer columns
 * than such a page gets as the template sets for its own.
 */
function turnedLimits({ blockLimits, page }: Template, orientation: TemplatePage) {
  const usual = columnsOn(page ?? "portrait");
  const own = blockLimits?.pivotValueColumns ?? usual;
  const columns = Math.floor((columnsOn(orientation) * own) / usual);
  return { ...blockLimits, pivotValueColumns: Math.max(1, columns) };
}

/** Whether a section prints anything: a section without a title or a block does not. */
export const prints = (section: Report["sections"][number]): boolean =>
  section.title !== undefined || section.blocks.length > 0;

/**
 * The orientation of each section that prints on the template's page turned, or undefined for a
 * section on the page as it is. Warns at each section the template does not turn as asked, also
 * where the template does not say which page it has. A section that prints nothing goes with the one
 * after it: on another page, it would keep the report's title on a page of its own before a turned
 * section, or print an empty page.
 */
export function turnedSections(
  report: Report,
  template: Template,
  tokens: TokenDocument | undefined,
  warn: Warn | undefined,
): (TemplatePage | undefined)[] {
  const lies = template.page && pageLies(tokens, template.page);
  const turned = report.sections.map((section, index) => {
    const { orientation } = section;
    if (orientation === undefined || orientation === lies || !prints(section)) return undefined;
    if (template.turnsSections === true) return orientation;
    warn?.(
      warning(
        "section-not-turned",
        "The template turns no sections, so this one prints on the template's page, whichever way that lies.",
        `/report/sections/${String(index)}/orientation`,
      ),
    );
    return undefined;
  });
  // a page break alone prints nothing either: between two turned sections, it would leave a page
  const shown = report.sections.map(
    (section) =>
      section.title !== undefined || section.blocks.some(({ type }) => type !== "pagebreak"),
  );
  return turned.map((orientation, index) => {
    const next = shown.indexOf(true, index);
    return shown[index] === true
      ? orientation
      : turned[next === -1 ? shown.lastIndexOf(true) : next];
  });
}

/**
 * Whether the section at `index` starts with a page break that its page makes already: the page
 * turns there, so the page break would leave an empty one.
 */
export function breaksTwice(
  { sections }: Report,
  turned: readonly (TemplatePage | undefined)[],
  index: number,
): boolean {
  const section = sections[index];
  return (
    index > 0 &&
    turned[index] !== turned[index - 1] &&
    section?.title === undefined &&
    section?.blocks[0]?.type === "pagebreak"
  );
}

/**
 * What the blocks of each section need to know, by the section's place: `context` with the room, the
 * block limits and the count of pages of the page the section prints on, turned as `turned` says.
 */
export function sectionContexts(
  context: BlockContext & { readonly budget: BudgetCounter },
  template: Template,
  tokens: TokenDocument | undefined,
  turned: readonly (TemplatePage | undefined)[],
): (section: number) => BlockContext {
  const onPage = (orientation: TemplatePage | undefined): BlockContext => {
    const turns = orientation !== undefined;
    const page = turns ? turnedFrom(template.page) : template.page;
    const holds = turns ? turnedLimits(template, orientation) : template.blockLimits;
    return {
      ...context,
      // a page may hold more than the defaults; a limit the operator set wins
      limits: { ...holds, ...context.limits },
      budget: context.budget.onPage(page && pageRoom(tokens, page)),
      room: blockRoom(tokens, page, template.lineItemsTotalSize),
    };
  };
  // one context for each way a page lies, not for each section: each reads the whole design
  const ways = [...new Set([undefined, ...turned])];
  const contexts = new Map(ways.map((way) => [way, onPage(way)]));
  return (section) => contexts.get(turned[section]) ?? onPage(turned[section]);
}

/** The width and height of the design's page, as it is and turned, as its tokens give them. */
const SIZES: Readonly<Record<TemplatePage, readonly [string, string]>> = {
  portrait: ["var(--ps-page-width)", "var(--ps-page-height)"],
  landscape: ["var(--ps-page-height)", "var(--ps-page-width)"],
};

/**
 * The height inside the margins of a page, a little less for the rounding of a layout. Chromium
 * gives `100vh` the height of the document's first page, which is wrong on a page turned the other
 * way, so blocks.css takes this where it is set.
 */
const roomHigh = (page: TemplatePage) =>
  `--ps-page-room: calc((${SIZES[page][1]} - var(--ps-page-margin-top) - var(--ps-page-margin-bottom)) * 0.998)`;

/**
 * The CSS that turns sections to `orientation` in a template on `page`. The report's title right
 * before a turned first section, in an h1 or a header, goes on its page. A cover keeps the
 * template's page, in a turned section too.
 */
export function turnedStylesheet(page: TemplatePage, orientation: TemplatePage): string {
  const section = `.ps-section-${orientation}`;
  const turned = turnedFrom(page);
  return `
@page ps-${orientation} { size: ${SIZES[turned].join(" ")}; }
:root, .ps-cover { ${roomHigh(page)}; }
${section} { page: ps-${orientation}; ${roomHigh(turned)}; }
:is(h1, header):has(+ ${section}) { page: ps-${orientation}; }`;
}
