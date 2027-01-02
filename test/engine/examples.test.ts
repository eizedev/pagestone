// The examples that come with Pagestone: the list names exactly the files of examples/, each file
// is what the package holds, and the showcase says in its key figures what its data says.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { suite, test } from "node:test";
import { packProblems } from "../../scripts/stage-package.ts";
import { EXAMPLES, exampleRequest, readExampleFile } from "../../src/engine/examples.ts";

const folder = new URL("../../examples/", import.meta.url);

suite("the list of examples", () => {
  test("names every file of examples/ once, apart from the finished PDFs", () => {
    const named = EXAMPLES.flatMap(({ files }) => Object.keys(files));
    // the folder of the example templates has its own list (templates/examples.test.ts)
    const there = readdirSync(folder).filter(
      (file) => !file.endsWith(".pdf") && file !== "templates",
    );
    assert.deepEqual([...named].sort(), there.sort());
  });

  test("gives each data file to a data set the request names without content", () => {
    for (const { name, data, files } of EXAMPLES) {
      const request = JSON.parse(readFileSync(new URL(`${name}.json`, folder), "utf8")) as {
        data?: { name: string; content?: string }[];
      };
      const without = (request.data ?? []).filter(({ content }) => content === undefined);
      assert.deepEqual(
        without.map((set) => set.name),
        Object.keys(data),
        name,
      );
      for (const file of Object.values(data)) assert.ok(file in files, file);
    }
  });

  test("goes into the package, the finished PDFs do not", () => {
    const paths = EXAMPLES.flatMap(({ files }) => Object.keys(files)).map((f) => `examples/${f}`);
    const problems = packProblems([...paths, "examples/showcase.pdf"], []);
    assert.deepEqual(
      problems.filter((problem) => problem.startsWith("examples/")),
      ["examples/showcase.pdf does not belong in the package"],
    );
  });
});

test("the examples page lists each example with its files and its PDF, as --list names it", () => {
  const page = readFileSync(
    new URL("../../docs/getting-started/examples.md", import.meta.url),
    "utf8",
  );
  const rows = page.split("\n").filter((line) => line.startsWith("| `"));
  assert.equal(rows.length, EXAMPLES.length);
  for (const [index, { name, text, files }] of EXAMPLES.entries()) {
    const row = rows[index] ?? "";
    assert.ok(row.startsWith(`| \`${name}\` | ${text} | `), row);
    for (const file of [...Object.keys(files), `${name}.pdf`]) {
      assert.ok(row.includes(`(../assets/examples/${file})`), file);
    }
  }
});

test("the showcase's key figures are what its data adds up to", () => {
  const [showcase] = EXAMPLES;
  const lines = Buffer.from(readExampleFile("showcase.csv")).toString("utf8").trim().split("\n");
  const [header = "", ...rows] = lines;
  const column = (name: string) =>
    rows.map((row) => Number(row.split(",")[header.split(",").indexOf(name)]));
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const parks = ["dunes", "hillside", "lakeside"].map(column);
  column("total").forEach((total, month) => {
    assert.equal(sum(parks.map((park) => park[month] ?? NaN)), total, rows[month]);
  });
  const { report } = exampleRequest(showcase);
  const [energy, availability] = (report.sections[0]?.blocks ?? []).flatMap((block) =>
    block.type === "kpi" ? [block] : [],
  );
  assert.ok(energy && availability);
  assert.equal(energy.value, sum(column("total")));
  assert.equal(energy.target?.value, sum(column("plan")));
  const mean = sum(column("availability")) / rows.length;
  assert.equal(availability.value, Number(mean.toFixed(1)));
});
