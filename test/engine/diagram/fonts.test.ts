// The fonts of a diagram come from the design (#426): no diagram can set a font family of its
// own, or a size or colour that the design gives.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import {
  LOCKED_SETTINGS,
  locksOf,
  mermaidConfig,
} from "../../../src/engine/pdf/chromium/mermaid-config.ts";
import { drawInPage, prepareInPage } from "../../../src/engine/pdf/chromium/mermaid-page.ts";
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

/** Mermaid's own list of its settings, which is in a package it brings along. */
async function mermaidSettings(): Promise<string[]> {
  const file = "../../@mermaid-js/core/dist/config/generated/keys.js";
  const { KEY_TREE } = (await import(new URL(file, import.meta.resolve("mermaid")).href)) as {
    KEY_TREE: Settings;
  };
  return paths(KEY_TREE);
}

/** `source` with a directive that gives the setting at `path` the value. */
function withSetting(source: string, path: string, value: unknown): string {
  const nested = path.split(".").reduceRight<unknown>((inner, key) => ({ [key]: inner }), value);
  return `%%{init: ${JSON.stringify(nested)}}%%\n${source}`;
}

/** Sets Mermaid up in Node.js as the drawing page does. */
async function mermaidInNode(): Promise<void> {
  Object.assign(globalThis, { mermaid: (await import("mermaid")).default });
  await prepareInPage(locksOf(LOCKED_SETTINGS));
}

suite("the settings of a diagram's look", () => {
  test("no diagram can set a font family of any part", async () => {
    const settings = await mermaidSettings();
    const fonts = settings.filter((path) => /Font(Family)?$|\.fontFamily$/.test(path));
    assert.ok(fonts.includes("sequence.actorFontFamily") && fonts.includes("c4.personFontFamily"));
    // at the top level, `secure` does it
    const secure = mermaidConfig(DIAGRAM_LIMITS, diagramTheme()).secure ?? [];
    const locked = new Set([...LOCKED_SETTINGS, ...secure]);
    assert.deepEqual(
      fonts.filter((path) => !locked.has(path)),
      [],
    );
    // each locked setting exists: a name with a typing error would lock nothing
    assert.deepEqual(
      LOCKED_SETTINGS.filter((path) => !settings.includes(path)),
      [],
    );
  });

  test("no diagram can replace a colour of the design or a size that follows the body size", async () => {
    // drawn in Node.js, which is fast enough for every setting; only the text's widths differ
    await mermaidInNode();
    const theme = diagramTheme();
    const drawn = async (source: string, fontSize = theme.fontSize) => {
      const config = mermaidConfig(DIAGRAM_LIMITS, { ...theme, fontSize });
      const answer = await drawInPage({ source, config });
      return "svg" in answer ? answer.svg : assert.fail(JSON.stringify(answer));
    };
    const sizes = (svg: string): string[] => svg.match(/font-size[=:]"?[\d.]+/g) ?? [];
    const looks = (await mermaidSettings()).filter((path) =>
      /\..*(colou?rs?|fills?|stroke|fontsize)$/i.test(path),
    );
    const replaced: string[] = [];
    for (const [kind, source] of Object.entries(KINDS)) {
      const plain = await drawn(source);
      // the sizes that follow the body size, such as a title of twice that size
      const fixed = sizes(await drawn(source, 2 * theme.fontSize));
      const design = new Set([
        ...[theme.text, theme.line, theme.fill],
        ...sizes(plain).filter((size) => !fixed.includes(size)),
      ]);
      const uses = (svg: string) => [...design].map((value) => svg.split(value).length - 1);
      const before = uses(plain);
      for (const path of looks.filter((name) =>
        name.toLowerCase().startsWith(kind.toLowerCase()),
      )) {
        for (const value of path.endsWith("Size") ? [PROBE_SIZE] : ["red", ["red"]]) {
          const after = uses(await drawn(withSetting(source, path, value)));
          if (after.some((count, index) => count < (before[index] ?? 0))) replaced.push(path);
        }
      }
    }
    assert.deepEqual(replaced, []);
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
          : /Font/i.test(key)
            ? "Probe Sans"
            : "red";
    }
    const settings = JSON.stringify(init);
    for (const [kind, source] of Object.entries(KINDS)) {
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
