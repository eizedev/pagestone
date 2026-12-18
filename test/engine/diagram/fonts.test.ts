// The fonts of a diagram come from the design (#426): no diagram can set a font family of its
// own, and sequence diagrams print their text in the body size, as flowcharts do.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, suite, test } from "node:test";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import {
  createChromiumEngine,
  renderDiagramBlock,
  type ChromiumEngine,
} from "../../../src/engine/index.ts";
import { mermaidConfig } from "../../../src/engine/pdf/chromium/mermaid-config.ts";
import { launchInto, startTrap, type Trap } from "../pdf/trap.ts";

/** Every font family setting in Mermaid's config type, at any depth. */
function mermaidFontFamilies(): string[] {
  const types = new URL("config.type.d.ts", import.meta.resolve("mermaid"));
  const keys = readFileSync(types, "utf8").matchAll(/^\s+['"]?(\w*FontFamily)['"]?\??:/gm);
  return [...new Set([...keys].map(([, key]) => key ?? ""))].sort();
}

suite("the font family settings", () => {
  test("each takes the design's font, and no diagram can change one", () => {
    // every one Mermaid has but the two top-level ones, which the design sets on their own
    const families = mermaidFontFamilies().filter(
      (key) => key !== "fontFamily" && key !== "altFontFamily",
    );
    // the type is read as expected: sequence and C4 diagrams have such settings
    assert.ok(families.includes("actorFontFamily") && families.includes("personFontFamily"));
    const config = mermaidConfig(DIAGRAM_LIMITS, { ...diagramTheme(), fontFamily: "Probe Sans" });
    const designed = new Set(
      Object.values(config).flatMap((section: unknown) =>
        typeof section === "object" && section !== null
          ? Object.entries(section)
              .filter(([, value]) => value === "Probe Sans")
              .map(([key]) => key)
          : [],
      ),
    );
    assert.deepEqual(
      families.filter((key) => !designed.has(key)),
      [],
    );
    const secure = new Set(config.secure);
    assert.deepEqual(
      families.filter((key) => !secure.has(key)),
      [],
    );
  });
});

suite("a drawn diagram", () => {
  let trap: Trap;
  let engine: ChromiumEngine;
  before(async () => {
    trap = await startTrap();
    engine = createChromiumEngine({ launch: launchInto(trap) });
  });
  after(async () => {
    await engine.close();
    await trap.close();
  });

  /** The SVG a Mermaid source becomes. */
  async function svgOf(content: string): Promise<string> {
    const image = await renderDiagramBlock(
      engine,
      { type: "diagram", format: "mermaid", content },
      { path: "/sections/0/blocks/0" },
    );
    const data = /base64,([^"]+)"/.exec(image)?.[1];
    assert.ok(data, "an <img> with a data: SVG");
    return Buffer.from(data, "base64").toString("utf8");
  }

  test("prints in the design's font, also when its directive names another", async () => {
    const c4 = 'C4Context\n  Person(a, "Customer")\n  System(b, "Shop")\n  Rel(a, b, "Uses")';
    const init = { c4: { personFontFamily: "Probe Sans", systemFontFamily: "Probe Sans" } };
    for (const source of [c4, `%%{init: ${JSON.stringify(init)}}%%\n${c4}`]) {
      const svg = await svgOf(source);
      assert.match(svg, />Uses</);
      // Mermaid's own font for C4 diagrams is Open Sans, which the report does not carry
      assert.doesNotMatch(svg, /Probe Sans|Open Sans/);
    }
  });

  test("prints a sequence diagram's actors and messages in the body size", async () => {
    const svg = await svgOf("sequenceDiagram\n  Alice->>Bob: Hello");
    // the body text's size, 9.5 pt, where Mermaid's own is 16px
    const sizes = new Set([...svg.matchAll(/font-size:\s*([\d.]+)px/g)].map(([, size]) => size));
    assert.ok(sizes.size > 0);
    for (const size of sizes) assert.match(size ?? "", /^12\.6\d*$/);
  });
});
