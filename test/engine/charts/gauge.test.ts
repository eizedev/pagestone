// Where a gauge prints the labels of its scale's ends: inside the arc's ends, a gap away from the
// arc at every size (#571).
import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "./fixtures.ts";

/** The centre and the inner radius of the gauge's track, from its path: two arcs, outer first. */
function trackOf(svg: string) {
  const track =
    /<path d="M([\d.]+) ([\d.]+)A([\d.]+) [\d.]+ 0 1 1 ([\d.]+) [\d.]+L[\d.]+ [\d.]+A([\d.]+)/.exec(
      svg,
    );
  assert.ok(track, "the gauge draws its track");
  const [x1, y, outer, x2, inner] = track.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const half = (x2 - x1) / 2;
  return { x: x1 + half, y: y - Math.sqrt(outer ** 2 - half ** 2), inner };
}

/** The anchor point of each text the gauge prints, by its text. */
const anchors = (svg: string) =>
  new Map(
    [...svg.matchAll(/<text[^>]* x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)</g)].map(([, x, y, t]) => [
      t,
      { x: Number(x), y: Number(y) },
    ]),
  );

test("the labels of a gauge's ends keep a gap from the arc, also on a large gauge", async () => {
  for (const [width, height] of [
    [480, 320],
    [900, 600],
    [1200, 800],
  ] as const) {
    const svg = await render({ type: "gauge", value: 40, label: "Load" }, { width, height });
    const track = trackOf(svg);
    for (const end of ["0", "100"]) {
      const at = anchors(svg).get(end);
      assert.ok(at, `${end} prints`);
      // the label starts at its anchor and runs inwards, so the anchor is where it nears the arc
      const gap = track.inner - Math.hypot(at.x - track.x, at.y - track.y);
      assert.ok(gap >= 5, `${end} at ${String(width)}: ${String(gap)} inside the arc's inner edge`);
    }
  }
});
