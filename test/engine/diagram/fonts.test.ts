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

/** A font family setting in Mermaid's config type, with the key of the section that holds it. */
interface FontFamilySetting {
  section: string | undefined;
  key: string;
}

/** Every font family setting in Mermaid's config type, at any depth. */
function mermaidFontFamilies(): FontFamilySetting[] {
  const types = new URL("config.type.d.ts", import.meta.resolve("mermaid"));
  const lines = readFileSync(types, "utf8").split("\n");
  // the key each section's type has in MermaidConfig, such as `c4` for C4DiagramConfig
  const sections = new Map<string, string>();
  for (const line of lines) {
    const [, key, type] = /^\s+(\w+)\?: (\w+Config);/.exec(line) ?? [];
    if (key !== undefined && type !== undefined && !sections.has(type)) sections.set(type, key);
  }
  const settings: FontFamilySetting[] = [];
  let type: string | undefined;
  for (const line of lines) {
    type = /^export interface (\w+)/.exec(line)?.[1] ?? type;
    const key = /^\s+['"]?(\w*[Ff]ontFamily)['"]?\??:/.exec(line)?.[1];
    if (key !== undefined) settings.push({ section: type && sections.get(type), key });
  }
  return settings;
}

suite("the font family settings", () => {
  test("each takes the design's font, and no diagram can change one", () => {
    const settings = mermaidFontFamilies();
    // the type is read as expected: sequence and C4 diagrams have such settings
    for (const [section, key] of [
      ["sequence", "actorFontFamily"],
      ["c4", "personFontFamily"],
    ]) {
      assert.ok(settings.some((setting) => setting.section === section && setting.key === key));
    }
    const config = mermaidConfig(DIAGRAM_LIMITS, { ...diagramTheme(), fontFamily: "Probe Sans" });
    const secure = new Set(config.secure);
    assert.deepEqual(
      settings.filter(({ key }) => !secure.has(key)),
      [],
    );
    // the sections' own settings; `fontFamily` and `altFontFamily`, at the top or in a section
    // such as `railroad`, are dropped from a diagram's settings at any depth
    const sectionValue = ({ section, key }: FontFamilySetting): unknown =>
      (config as Record<string, Record<string, unknown> | undefined>)[section ?? ""]?.[key];
    assert.deepEqual(
      settings
        .filter(({ key }) => key !== "fontFamily" && key !== "altFontFamily")
        .filter((setting) => sectionValue(setting) !== "Probe Sans"),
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
    // the body text's size, where Mermaid's own is 16px
    const sizes = [...svg.matchAll(/font-size:\s*([\d.]+)px/g)].map(([, size]) => Number(size));
    assert.ok(sizes.length > 0);
    // some sizes are written rounded to four places
    const body = diagramTheme().fontSize;
    assert.deepEqual(
      sizes.filter((size) => Math.abs(size - body) > 0.001),
      [],
    );
  });
});
