// The drawings of a report that share what they may carry of the operator's fonts (diagrams.ts). They
// are read before its blocks count, so a report over a limit must not be read at all.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { PRINT_BUDGET } from "../../../src/engine/budget.ts";
import { BLOCK_LIMITS } from "../../../src/engine/blocks/limits.ts";
import { DIAGRAM_LIMITS } from "../../../src/engine/diagram/limits.ts";
import type { Block, Logo, Report } from "../../../src/engine/schema/types.ts";
import { checkDocument } from "../../../src/engine/templates/document.ts";
import { drawingsOf } from "../../../src/engine/templates/diagrams.ts";
import { readFont } from "../../../src/engine/fonts/font-file.ts";
import { checkRender, validateRequest } from "../../../src/engine/index.ts";
import { context } from "../blocks/chart-helpers.ts";
import { BOXES, fontFile, fontsOf, inFont } from "../fonts/own.ts";
import { wearing } from "../operator-design.ts";

const reportOf = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });
const diagram = (content: string): Block => ({ type: "diagram", format: "mermaid", content });
const svg = (content: string): Block => ({ type: "svg", content, alt: "" });
const logoOf = (content: string, mediaType: Logo["mediaType"] = "image/svg+xml"): Logo => ({
  mediaType,
  content: Buffer.from(content).toString("base64"),
  alt: "",
});
const cover = (logo?: Logo): Block => ({
  type: "cover",
  title: "Cover",
  ...(logo === undefined ? {} : { logo }),
});
const times = (count: number, block: Block) => Array.from({ length: count }, () => block);
const found = (blocks: Block[], ...rest: [Parameters<typeof drawingsOf>[1]?, object?]) =>
  drawingsOf(reportOf(blocks), rest[0] ?? {}, rest[1]).length;

suite("the drawings of a report that may carry fonts", () => {
  test("are its diagrams, its SVG blocks and its covers' SVG logos, the operator's once", () => {
    const blocks = [diagram("a"), svg("<svg/>"), cover(logoOf("<svg/>")), cover(), cover()];
    const drawings = drawingsOf(reportOf(blocks), { logo: logoOf("<svg id='own'/>") });
    assert.deepEqual(
      drawings.map(({ kind, copies = 1 }) => [kind, copies]),
      [
        ["diagram", 1],
        ["svg", 1],
        ["svg", 1],
        ["svg", 2],
      ],
    );
    assert.equal(found([cover(logoOf("x", "image/png"))]), 0);
  });

  test("are all there at each limit, and none over it, as the operator set it", () => {
    const { diagrams, totalSvgBytes } = PRINT_BUDGET;
    const { sourceBytes } = DIAGRAM_LIMITS;
    const { svgBytes } = BLOCK_LIMITS;
    assert.equal(found(times(diagrams, diagram("a"))), diagrams);
    assert.equal(found(times(diagrams + 1, diagram("a"))), 0);
    assert.equal(found(times(3, diagram("a")), {}, { budget: { diagrams: 2 } }), 0);
    assert.equal(found([diagram("a".repeat(sourceBytes))]), 1);
    assert.equal(found([diagram("a".repeat(sourceBytes + 1))]), 0);
    assert.equal(found([diagram("aaa")], {}, { diagramLimits: { sourceBytes: 2 } }), 0);
    const large = svg("a".repeat(svgBytes));
    assert.equal(found(times(totalSvgBytes / svgBytes, large)), totalSvgBytes / svgBytes);
    assert.equal(found([...times(totalSvgBytes / svgBytes, large), svg("a")]), 0);
    assert.equal(found([svg("a".repeat(svgBytes + 1))]), 0);
    assert.equal(found([svg("aaa")], { limits: { svgBytes: 2 } }), 0);
    assert.equal(found([cover(logoOf("a".repeat(svgBytes)))]), 1);
    assert.equal(found([cover(logoOf("a".repeat(svgBytes + 3)))]), 0);
  });
});

suite("a check of a report with many drawings", () => {
  test("refuses too many at once, without reading them", async () => {
    const source = "#1;".repeat(20_000);
    const input = { report: reportOf(times(300, diagram(source))) };
    const options = { fonts: fontsOf("boxes-regular.ttf"), ...wearing(inFont(BOXES)) };
    const before = process.cpuUsage();
    await assert.rejects(checkDocument(input, context, options), {
      code: "report-too-large",
    });
    assert.ok(process.cpuUsage(before).user < 1_000_000, "it took more than a second");
  });

  test("warns as the render does where the operator raised a diagram's limit", async () => {
    const source = `flowchart LR\n A --> B\n%% ${"a".repeat(DIAGRAM_LIMITS.sourceBytes)}`;
    const report = reportOf(times(9, diagram(source)));
    const checked = validateRequest({ schemaVersion: 1, report });
    assert.ok(checked.valid);
    const font = { ...readFont(fontFile("boxes-regular.ttf")), content: Buffer.alloc(1024 ** 2) };
    const warnings = await checkRender(checked.value, {
      ...wearing(inFont(BOXES)),
      fonts: { "large.ttf": font },
      diagramLimits: { sourceBytes: source.length },
    });
    assert.ok(warnings.some(({ code }) => code === "report-fonts-too-large"));
  });
});
