// The flow diagram of the README and the docs start page: what you send goes to Pagestone on your
// server, which prints a branded PDF. Columns from left to right; flow-narrow.ts draws the same
// parts from top to bottom for phones.
import type { DocImage } from "../doc-images.ts";
import { FLOW_TITLE, inputs, INPUTS_HEIGHT, join, output, PDF, server } from "./flow-parts.ts";
import type { Palette } from "./palette.ts";
import { arrowRight, heading } from "./parts.ts";

const WIDTH = 866;
const TOP = 36;
const INPUTS = { x: 14, y: TOP, width: 330, height: INPUTS_HEIGHT };
const SERVER = { x: 400, y: TOP, width: 290, height: INPUTS_HEIGHT };
const PDF_X = 736;

function draw(c: Palette): string[] {
  const sent = inputs(INPUTS, c);
  const host = server(SERVER, c);
  return [
    heading("What you send", INPUTS.x, 22, c),
    heading("On your server", SERVER.x, 22, c),
    heading("What you get", PDF_X, 22, c),
    ...sent.svg,
    ...join(INPUTS.x + INPUTS.width, sent.middles, SERVER.x - 4, host.middle, c),
    ...arrowRight(SERVER.x - 4, host.middle, SERVER.x + 18, c),
    ...host.svg,
    ...arrowRight(host.right, host.middle, PDF_X - 14, c),
    ...output(PDF_X, host.middle - PDF.height / 2, c),
  ];
}

export const flow: DocImage = {
  name: "flow",
  width: WIDTH,
  height: TOP + INPUTS_HEIGHT + 16,
  title: FLOW_TITLE,
  draw: (c) => draw(c).join("\n"),
};
