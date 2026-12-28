// The values beside horizontal bars print whole: the plot ends early enough for the longest bar and
// its value, and keeps its size where they have room anyway.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { ChartRenderOptions } from "../../../src/engine/charts/echarts/renderer.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { cssPixels } from "../../../src/engine/tokens/values.ts";
import { render } from "./fixtures.ts";
import { elements, place, texts } from "./svg-tree.ts";

const EUROS = { style: "currency", currency: "EUR", digits: 2 } as const;
const chart = (values: number[][], more: object = {}) => ({
  type: "bar",
  horizontal: true,
  labels: true,
  categories: ["Alpha", "Beta", "Gamma"],
  series: values.map((of, i) => ({ name: `s${String(i)}`, values: of })),
  ...more,
});

/** Asserts that `labels` print, and that every text of the chart ends within it. */
async function whole(
  spec: object,
  labels: string[],
  options: Partial<ChartRenderOptions> = {},
): Promise<void> {
  const { width = 480 } = options;
  const svg = await render(spec, { ...options, width });
  const edge = cssPixels({ value: width, unit: "pt" });
  const shown = texts(svg);
  for (const label of labels) assert.ok(shown.includes(label), `${label}: ${shown.join(" | ")}`);
  for (const { tag, text } of elements(svg)) {
    if (tag !== "text") continue;
    const { anchor, x } = place(svg, text);
    const long = textWidth(text, 10, "regular");
    const right = x + (anchor === "middle" ? long / 2 : anchor === "end" ? 0 : long);
    assert.ok(right <= edge, `${text} ends at ${String(right)} of ${String(edge)}`);
  }
}

suite("the value beside the longest horizontal bar prints whole", () => {
  test("where the bar almost reaches the end of the axis", async () => {
    await whole(chart([[1198, 430, 150]]), ["1.198", "430", "150"]);
  });

  test("where it ends the axis, at a max the caller set", async () => {
    await whole(chart([[1198, 430, 150]], { valueAxis: { max: 1198 } }), ["1.198"]);
  });

  test("of long amounts, side by side bars and a narrow column too", async () => {
    const amounts = [
      [11_999_998.75, 4_300_000.5, 1_500_000],
      [9_000_000.25, 11_500_000, -3_000_000],
    ];
    const labels = ["11.999.998,75\u00a0€", "11.500.000,00\u00a0€", "-3.000.000,00\u00a0€"];
    for (const width of [480, 230])
      await whole(chart(amounts), labels, { width, valueFormat: EUROS });
  });

  test("of bars below zero, which have it at the zero line", async () => {
    await whole(chart([[-1198, -430, -150]]), ["-1.198", "-430", "-150"]);
  });

  test("above a long title of the axis", async () => {
    const title = "Net amount in euros, without tax and before any discount, for the suppliers";
    const spec = chart([[11_999_998.75, 1, 2]], { valueAxis: { title } });
    await whole(spec, ["11.999.998,75\u00a0€"], { width: 230, valueFormat: EUROS });
  });
});

suite("the plot beside the values of horizontal bars", () => {
  test("keeps its size where every value has room", async () => {
    const spec = chart([[600, 430, 150]], { valueAxis: { max: 1200 } });
    const at = async (of: object) => place(await render(of), "1.200");
    assert.deepEqual(await at(spec), await at({ ...spec, labels: false }));
  });

  test("keeps a quarter of the chart's width, or the chart prints no values", async () => {
    const svg = await render(chart([[11_999_998.75, 1, 2]]), { width: 90, valueFormat: EUROS });
    assert.ok(!texts(svg).includes("11.999.998,75\u00a0€"));
  });
});
