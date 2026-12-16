// The page blocks as HTML: a page break, and a cover. The cover stands on a page of its own, the
// CSS page `ps-cover` (blocks.css), which a template can give its own margins, header and footer.
import { markup, type Html } from "../html/html.ts";
import type { CoverBlock } from "../schema/types.ts";
import type { BlockContext } from "./context.ts";
import { renderPairs } from "./keyvalue.ts";

export const renderPagebreak = (): Html => markup`<div class="ps-pagebreak"></div>`;

/** The cover; its details count as cells, as those of a key-value block do. */
export function renderCover(block: CoverBlock, context: BlockContext): Html {
  const details = block.details ?? [];
  context.budget?.count("printedCells", details.length * 2);
  const subtitle =
    block.subtitle === undefined
      ? markup``
      : markup`<p class="ps-cover-subtitle">${block.subtitle}</p>`;
  const foot = details.length === 0 ? markup`` : renderPairs(details, context, "/details");
  return markup`<div class="ps-cover"><div class="ps-cover-head"><h1 class="ps-cover-title">${block.title}</h1>${subtitle}</div>${foot}</div>`;
}
