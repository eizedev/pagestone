// Why the SVG check refused an SVG. Each source turns it into its own error: a diagram into a
// DiagramError, a caller's drawing into a BlockError, a chart into a ChartError.

/** Why an SVG was refused, in the check's own words: never a part of the SVG. */
export class SvgRefusal extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`refused: ${reason}`);
    this.name = "SvgRefusal";
    this.reason = reason;
  }
}
