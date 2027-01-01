// The page blocks as HTML: a page break, and a cover. The cover stands on a page of its own, the
// CSS page `ps-cover` (blocks.css), which a template can give its own margins, header and footer.
import { markup, type Html } from "../html/html.ts";
import type { CoverBlock, Logo } from "../schema/types.ts";
import type { BlockContext } from "./context.ts";
import { logoAddress } from "./image/image.ts";
import { renderPairs } from "./keyvalue.ts";
import { BlockError } from "./limits.ts";

export const renderPagebreak = (): Html => markup`<div class="ps-pagebreak"></div>`;

/**
 * The logo a cover shows: its own, else the operator's, else none. Throws the problem of the
 * operator's where the cover needs it and it cannot be used. Each is checked as an image
 * or an svg block is; that it is an image, countReport counts (render.ts).
 */
export const coverLogo = (
  block: CoverBlock,
  context: Pick<BlockContext, "logo" | "brokenLogo">,
): Logo | undefined => {
  const logo = block.logo ?? context.logo;
  if (logo === undefined && context.brokenLogo !== undefined) throw context.brokenLogo;
  return logo;
};

function renderLogo(block: CoverBlock, context: BlockContext): Html {
  const logo = coverLogo(block, context);
  if (logo === undefined) return markup``;
  let source: string;
  try {
    source = logoAddress(logo, context);
  } catch (error) {
    // a fault of the cover's own logo points at it; the operator's was checked when it was read,
    // against the same limits
    if (error instanceof BlockError && block.logo !== undefined) error.placeIn("/logo");
    throw error;
  }
  return markup`<img class="ps-cover-logo" src="${source}" alt="${logo.alt}">`;
}

/** The cover; its details count as cells, as those of a key-value block do. */
export function renderCover(block: CoverBlock, context: BlockContext): Html {
  const details = block.details ?? [];
  context.budget?.count("printedCells", details.length * 2);
  const logo = renderLogo(block, context);
  const subtitle =
    block.subtitle === undefined
      ? markup``
      : markup`<p class="ps-cover-subtitle">${block.subtitle}</p>`;
  const foot = details.length === 0 ? markup`` : renderPairs(details, context, "/details");
  return markup`<div class="ps-cover"><div class="ps-cover-head">${logo}<h1 class="ps-cover-title">${block.title}</h1>${subtitle}</div>${foot}</div>`;
}
