// The fonts of a diagram come from the design (#426): no diagram can set a font family of its
// own, or the size of the text that prints in the body size.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import { LOCKED_SETTINGS, mermaidConfig } from "../../../src/engine/pdf/chromium/mermaid-config.ts";
import { drawing, svgOf as svgInImage } from "./drawing.ts";
import { KINDS } from "./kinds.ts";

/** Mermaid's settings by section, as Mermaid checks a diagram's own against them. */
interface Settings {
  readonly [key: string]: Settings | string | number;
}

/** A size no part of a diagram has by itself. */
const PROBE_SIZE = 31;

/** The path of every setting in `settings`, such as `sequence.actorFontFamily`. */
function paths(settings: Settings, section = ""): string[] {
  return Object.entries(settings).flatMap(([key, value]) =>
    typeof value === "object" ? paths(value, `${section}${key}.`) : [`${section}${key}`],
  );
}

suite("the font settings", () => {
  test("no diagram can set a font family of any part", async () => {
    // Mermaid exports the list from a package of its own, which it brings along
    const file = new URL(
      "../../@mermaid-js/core/dist/config/generated/keys.js",
      import.meta.resolve("mermaid"),
    );
    const { KEY_TREE } = (await import(file.href)) as { KEY_TREE: Settings };
    const fonts = paths(KEY_TREE).filter((path) => /Font(Family)?$|\.fontFamily$/.test(path));
    assert.ok(fonts.includes("sequence.actorFontFamily") && fonts.includes("c4.personFontFamily"));
    // at the top level, `secure` does it
    const secure = mermaidConfig(DIAGRAM_LIMITS, diagramTheme()).secure ?? [];
    const locked = new Set([...LOCKED_SETTINGS, ...secure]);
    assert.deepEqual(
      fonts.filter((path) => !locked.has(path)),
      [],
    );
    // each locked setting exists: a name with a typing error would lock nothing
    const known = new Set(paths(KEY_TREE));
    assert.deepEqual(
      LOCKED_SETTINGS.filter((path) => !known.has(path)),
      [],
    );
  });
});

suite("a drawn diagram", () => {
  const { draw } = drawing();

  /** The SVG a Mermaid source becomes. */
  const svgOf = async (content: string): Promise<string> => svgInImage(await draw(content));

  test("is the same with every locked setting in its directive or front matter", async () => {
    const init: Record<string, Record<string, unknown>> = {};
    for (const path of LOCKED_SETTINGS) {
      const [section = "", key = ""] = path.split(".");
      init[section] ??= {};
      init[section][key] = key.endsWith("Size")
        ? PROBE_SIZE
        : key.endsWith("Font")
          ? { fontFamily: "Probe Sans", fontSize: PROBE_SIZE }
          : "Probe Sans";
    }
    const settings = JSON.stringify(init);
    const railroad = 'railroad-beta\n  digit = terminal("0") ;';
    for (const [kind, source] of Object.entries({ ...KINDS, railroad })) {
      if (!Object.hasOwn(init, kind)) continue;
      const plain = await svgOf(source);
      assert.match(plain, /'Inter'/, kind);
      assert.equal(await svgOf(`%%{init: ${settings}}%%\n${source}`), plain, kind);
      assert.equal(await svgOf(`---\nconfig: ${settings}\n---\n${source}`), plain, kind);
    }
  });

  test("takes another size for the labels Mermaid sizes itself", async () => {
    const init = JSON.stringify({ quadrantChart: { pointLabelFontSize: PROBE_SIZE } });
    assert.match(
      await svgOf(`%%{init: ${init}}%%\n${KINDS.quadrant ?? ""}`),
      new RegExp(`font-size="${String(PROBE_SIZE)}"`),
    );
  });

  test("takes every font name the design tokens take", async () => {
    const names = ["Univers Next Pro 2.0", "\u30d2\u30e9\u30ae\u30ce\u89d2\u30b4"];
    const theme = diagramTheme({
      font: { family: { body: { $type: "fontFamily", $value: names } } },
    });
    const svg = svgInImage(await draw("flowchart LR\n  A --> B", { theme }));
    for (const name of names) assert.ok(svg.includes(name), name);
  });

  test("prints flowcharts and sequence diagrams in the body size", async () => {
    // as Mermaid writes it, with two decimals; its own size is 16
    const body = diagramTheme().fontSize.toFixed(2);
    for (const source of [KINDS.flowchart ?? "", KINDS.sequence ?? ""]) {
      const sizes = [...(await svgOf(source)).matchAll(/font-size[=:]"?([\d.]+)/g)];
      assert.deepEqual([...new Set(sizes.map(([, size]) => size))], [body]);
    }
  });
});
