// An address block as HTML: its lines in an <address>, with the label above them.
import { markup, type Html } from "../html/html.ts";
import type { AddressBlock } from "../schema/types.ts";

export function renderAddress(block: AddressBlock): Html {
  // every line is escaped on its own; the breaks between them are the block's own markup
  const lines = block.lines.map((line, i) => (i === 0 ? markup`${line}` : markup`<br>${line}`));
  const label =
    block.label === undefined
      ? markup``
      : markup`<div class="ps-address-label">${block.label}</div>`;
  return markup`<div class="ps-address">${label}<address>${lines}</address></div>`;
}
