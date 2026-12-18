// A plain line's value axis spans its values only where its labels can be read; elsewhere it starts
// at zero (#263). The values are the measurements of the issue, in German numbers (fixtures.ts).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { render } from "./fixtures.ts";

/** The value axis's labels of a line chart of `values`, in order. */
async function axis(values: number[], options: { digits?: number } = {}): Promise<string[]> {
  const svg = await render(
    { type: "line", categories: ["a", "b"], series: [{ name: "s", values }] },
    options.digits === undefined ? {} : { valueFormat: { digits: options.digits } },
  );
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .map(([, text]) => text ?? "")
    .filter((text) => text !== "a" && text !== "b");
}

suite("a line's value axis", () => {
  test("spans values whose steps its format shows", async () => {
    const labels = await axis([99.7, 100]);
    assert.equal(labels[0], "99,7");
    assert.equal(new Set(labels).size, labels.length, labels.join(", "));
    // more decimals show smaller steps
    const fine = await axis([1, 1.001], { digits: 6 });
    assert.ok(!fine.includes("0,000000"), fine.join(", "));
    assert.equal(new Set(fine).size, fine.length, fine.join(", "));
  });

  test("starts at zero where its format would show the same label at every step", async () => {
    for (const values of [
      [0.3, 0.1 + 0.2],
      [0.9995, 0.9999],
      [1, 1.001],
      [1_000_000, 1_000_000.001],
    ]) {
      const labels = await axis(values);
      assert.equal(labels[0], "0", `${values.join(", ")}: ${labels.join(", ")}`);
      assert.equal(
        new Set(labels).size,
        labels.length,
        `${values.join(", ")}: ${labels.join(", ")}`,
      );
    }
  });

  test("starts at zero, with labels, where its values differ by less than ECharts can label", async () => {
    for (const values of [
      [1e-10, 1e-10 + 1e-20],
      [1e-14, 1e-14 + 1e-25],
    ]) {
      const labels = await axis(values);
      assert.ok(labels.length > 1, `${values.join(", ")}: ${labels.join(", ")}`);
    }
  });
});
