// A heading block as HTML: level 1 to 3 becomes h1 to h3.
import { markup, type Html } from "../html/html.ts";
import type { HeadingBlock } from "../schema/types.ts";

const LEVELS = {
  1: (text: string) => markup`<h1 class="ps-heading">${text}</h1>`,
  2: (text: string) => markup`<h2 class="ps-heading">${text}</h2>`,
  3: (text: string) => markup`<h3 class="ps-heading">${text}</h3>`,
};

export function renderHeading(block: HeadingBlock): Html {
  const level = block.level === 2 || block.level === 3 ? block.level : 1;
  return LEVELS[level](block.text);
}
