// Drawings as drawing programs save them pass the check with the caller's profile: written here
// after what Inkscape and Illustrator export, with the parts that a check of SVG could trip on.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkDrawing } from "../../../src/engine/svg/check.ts";
import { SVG_LIMITS } from "../../../src/engine/svg/limits.ts";

/** As Inkscape saves a plain SVG: editor parts, a blurred object, a path effect, a clip path. */
const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg width="210mm" height="297mm" viewBox="0 0 210 297" version="1.1" id="svg1"
   inkscape:version="1.3" inkscape:export-filename="C:\\Users\\me\\Pictures\\plan.png"
   sodipodi:docname="plan.svg"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns:xlink="http://www.w3.org/1999/xlink"
   xmlns="http://www.w3.org/2000/svg" xmlns:svg="http://www.w3.org/2000/svg"
   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:cc="http://creativecommons.org/ns#">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:zoom="0.7"><inkscape:page x="0" y="0" width="210" height="297" id="page2" /></sodipodi:namedview>
  <defs id="defs1">
    <inkscape:path-effect effect="bspline" id="path-effect1" is_visible="true" lpeversion="1" weight="33.33" />
    <linearGradient id="linearGradient1" inkscape:collect="always"><stop style="stop-color:#3366cc;stop-opacity:1" offset="0" id="stop1" /><stop style="stop-color:#3366cc;stop-opacity:0" offset="1" id="stop2" /></linearGradient>
    <linearGradient xlink:href="#linearGradient1" id="linearGradient2" x1="10" y1="10" x2="90" y2="10" gradientUnits="userSpaceOnUse" />
    <filter style="color-interpolation-filters:sRGB" inkscape:label="Blur" id="filter1" x="-0.1" y="-0.1" width="1.2" height="1.2"><feGaussianBlur stdDeviation="1.5" id="feGaussianBlur1" /></filter>
    <clipPath clipPathUnits="userSpaceOnUse" id="clipPath1"><rect style="fill:#000000" id="rect9" width="80" height="60" x="10" y="10" /></clipPath>
  </defs>
  <metadata id="metadata1"><rdf:RDF><cc:Work rdf:about=""><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">Plan</dc:title></cc:Work></rdf:RDF></metadata>
  <g inkscape:label="Ebene 1" inkscape:groupmode="layer" id="Ebene_ü1">
    <rect style="fill:url(#linearGradient2);stroke:#000000;stroke-width:0.26;filter:url(#filter1)" id="rect1" width="80" height="40" x="10" y="10" />
    <path style="fill:none;stroke:#000000;stroke-width:0.5" d="m 20,80 c 10,-10 30,-10 40,0" id="path1" inkscape:path-effect="#path-effect1" inkscape:original-d="m 20,80 c 10,-10 30,-10 40,0" sodipodi:nodetypes="cc" />
    <g clip-path="url(#clipPath1)" id="g1"><circle style="fill:#cc3333" id="circle1" cx="50" cy="50" r="30" /></g>
    <rect style="fill:url(#linearGradient999)" id="rect2" width="10" height="10" x="100" y="10" />
    <text xml:space="preserve" style="font-size:8px;font-family:'Font @ Home';fill:#000000" x="20" y="120" id="text1"><tspan sodipodi:role="line" id="tspan1" x="20" y="120">Plan</tspan></text>
  </g>
</svg>`;

/** As Illustrator exports SVG: a DOCTYPE, gradients by class, pixel units, a switch. */
const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 28.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Layer_1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" x="0px" y="0px"
	 viewBox="0 0 200 100" style="enable-background:new 0 0 200 100;" xml:space="preserve">
<style type="text/css">
	.st0{fill:url(#SVGID_1_);}
	.st1{fill:#FFFFFF;stroke:#1D1D1B;stroke-miterlimit:10;}
	.st2{opacity:0.6;fill:#E30613;enable-background:new    ;}
	.st3{font-family:'MyriadPro-Regular';font-size:12px;}
</style>
<switch>
	<g>
		<linearGradient id="SVGID_1_" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="200" y2="50">
			<stop  offset="0" style="stop-color:#FFFFFF"/>
			<stop  offset="1" style="stop-color:#1D71B8"/>
		</linearGradient>
		<rect class="st0" width="200" height="100"/>
		<polygon class="st1" points="20,80 60,20 100,80 "/>
		<circle class="st2" cx="150" cy="50" r="30"/>
		<text transform="matrix(1 0 0 1 20 95)" class="st3">Plan</text>
	</g>
</switch>
</svg>`;

suite("drawings from drawing programs", () => {
  test("an Inkscape drawing passes, without its editor parts", () => {
    const { xml, cost } = checkDrawing(INKSCAPE, "caller");
    for (const gone of ["namedview", "path-effect", "metadata", "export-filename", "sodipodi:"]) {
      assert.ok(!xml.includes(gone), gone);
    }
    // what is drawn stays: the Unicode id, the blur, the clip path, the font name with an @
    assert.match(xml, /id="Ebene_ü1"/);
    assert.match(xml, /filter:url\(#filter1\)/);
    assert.match(xml, /clip-path="url\(#clipPath1\)"/);
    assert.match(xml, /font-family:'Font @ Home'/);
    // a fill of a gradient that is gone draws nothing and costs nothing more
    assert.match(xml, /url\(#linearGradient999\)/);
    assert.ok(cost < 100, String(cost));
  });

  test("an Illustrator drawing passes, its stylesheet and switch kept", () => {
    const { xml, cost } = checkDrawing(ILLUSTRATOR, "caller");
    assert.match(xml, /\.st0\{fill:url\(#SVGID_1_\);\}/);
    assert.match(xml, /<switch>/);
    assert.match(xml, /width="200" height="100"/);
    assert.ok(cost < 100, String(cost));
  });

  test("a drawing without a viewBox takes its size from its width and height, in their unit", () => {
    const sized = (width: string, height: string) =>
      checkDrawing(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`,
        "caller",
      ).xml;
    assert.match(sized("10mm", "20pt"), /width="38" height="27"/);
    assert.match(sized("1in", "6pc"), /width="96" height="96"/);
    assert.match(sized("2.54cm", "48px"), /width="96" height="48"/);
  });

  test("a large export with a class per style and hundreds of styles passes", () => {
    // as Illustrator exports with style elements: 300 classes, each filling with a gradient
    const gradients = Array.from({ length: 300 }, (_, n) => `<linearGradient id="g${String(n)}"/>`);
    const rules = gradients.map((_, n) => `.st${String(n)}{fill:url(#g${String(n)});}`);
    const paths = Array.from(
      { length: 20_000 },
      (_, n) => `<path class="st${String(n % 300)}" d="M0 0h1"/>`,
    );
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><style>${rules.join("")}</style>${gradients.join("")}${paths.join("")}</svg>`;
    assert.ok(checkDrawing(xml, "caller").cost < SVG_LIMITS.cost);
  });
});
