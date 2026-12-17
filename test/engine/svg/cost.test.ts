// The drawing cost: what an SVG costs Chromium to print, in units of one plain element drawn once
// (svg/limits.ts). Each case pins how a part of a drawing is weighed, and the bypasses pin that
// what Chromium draws more often is never weighed less.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DRAWING_COST, SVG_LIMITS } from "../../../src/engine/svg/limits.ts";
import { costOf, reason, svg } from "./cases.ts";

/**
 * The milliseconds of CPU the process spent since `start`: unlike the time on the clock, it does
 * not grow when other work shares the machine.
 */
function cpuSince(start: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

const { filter: FILTER, mask: MASK, pattern: PATTERN } = DRAWING_COST;
const BLUR = '<filter id="f"><feGaussianBlur stdDeviation="2"/></filter>';

/** The cost of `inner` beyond that of the same SVG without it. */
const extra = (inner: string, base = "") => costOf(svg(base + inner)) - costOf(svg(base));

suite("what drawing costs", () => {
  test("a plain element costs one, and every use draws its target again", () => {
    assert.equal(extra('<rect width="1" height="1"/>'), 1);
    const group = '<defs><g id="g"><rect/><rect/></g></defs>';
    // the use, and the group with its two rects
    assert.equal(extra('<use href="#g"/>', group), 1 + 3);
  });

  test("a filter costs its primitives each time it applies, and its own elements", () => {
    // the rect, the filter element and its primitive drawn for it, and one application
    assert.equal(extra('<rect filter="url(#f)"/>', BLUR), 1 + 2 + FILTER);
    assert.equal(
      extra('<rect style="filter: blur(1em) drop-shadow(0 0 1em red)"/>'),
      1 + 2 * FILTER,
    );
  });

  test("a mask and a pattern cost more than the elements they hold", () => {
    const mask = '<mask id="m"><rect/></mask>';
    assert.equal(extra('<rect mask="url(#m)"/>', mask), 1 + 2 + MASK);
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    assert.equal(extra('<rect fill="url(#p)"/>', pattern), 1 + 2 + PATTERN);
  });

  test("a reference to nothing draws nothing", () => {
    assert.equal(extra('<rect fill="url(#gone)" filter="url(#gone)"/>'), 1);
  });
});

suite("what a stylesheet costs", () => {
  test("a rule's filter costs for each element it matches, and nothing where it matches none", () => {
    const rule = "<style>.node rect { filter: drop-shadow(0 0 1em gray) }</style>";
    const nodes = '<g class="node"><rect/></g>'.repeat(5);
    assert.equal(extra(nodes, rule), 5 * (2 + FILTER));
    // as Mermaid writes them: rules for a look the diagram does not use
    const neo = '<style>[data-look="neo"].node rect { filter: drop-shadow(0 0 1em gray) }</style>';
    assert.equal(extra(nodes, neo), 5 * 2);
  });

  test("a rule the check cannot place costs for every element", () => {
    const rule = "<style>rect:nth-child(2n) { filter: blur(1em) }</style>";
    assert.ok(extra("<rect/>".repeat(5), rule) >= 5 * (1 + FILTER));
  });

  test("an animation's keyframes cost for every element", () => {
    const keyframes = "<style>@keyframes k { to { filter: blur(1em) } }</style>";
    assert.ok(extra("<rect/>".repeat(5), keyframes) >= 5 * (1 + FILTER));
  });

  test("a fill a child inherits costs the child too", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const group = `<g fill="url(#p)">${"<rect/>".repeat(5)}</g>`;
    assert.ok(extra(group, pattern) >= 6 * PATTERN);
  });

  test("a use paints each element of its target with its own fill", () => {
    const defs =
      '<pattern id="p" width="1" height="1"><rect/></pattern><defs><g id="g"><rect/><rect/></g></defs>';
    assert.ok(extra('<use href="#g" fill="url(#p)"/>', defs) >= 4 * PATTERN);
  });
});

suite("what is never weighed less than Chromium draws", () => {
  test("many uses of a small filtered group are refused before printing", () => {
    // the drawing from the report on the print budget (#126): reused filtered elements
    const drawing = svg(
      `<defs><filter id="f"><feGaussianBlur stdDeviation="1"/></filter>` +
        `<g id="a" filter="url(#f)"><rect width="20" height="20"/></g></defs>` +
        '<use href="#a"/>'.repeat(9900),
    );
    assert.equal(reason(drawing), "references that draw too much");
  });

  test("a filter listed many times on one element costs each time", () => {
    const list = Array.from({ length: 100 }, () => "url(#f)").join(" ");
    assert.ok(extra(`<rect style="filter: ${list}"/>`, BLUR) >= 100 * FILTER);
  });

  test("filter functions in a custom property of a style attribute are refused", () => {
    const functions = Array.from({ length: 50 }, () => "blur(1em)").join(" ");
    const drawing = `<g style="--f: ${functions}"><rect style="filter: var(--f)"/></g>`;
    assert.equal(reason(svg(drawing)), "a custom property that draws");
  });

  test("a rule that unsets a fill does not hide an inherited pattern", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const drawing = `<style>rect { fill: unset }</style><g fill="url(#p)">${"<rect fill='red'/>".repeat(5)}</g>`;
    assert.ok(extra(drawing, pattern) >= 6 * PATTERN);
  });

  test("a brace in a style attribute does not fake a fill of its own", () => {
    const pattern = '<pattern id="p" width="1" height="1"><rect/></pattern>';
    const drawing = `<g fill="url(#p)">${'<rect style="x:{; fill: red}"/>'.repeat(5)}</g>`;
    assert.ok(extra(drawing, pattern) >= 6 * PATTERN);
  });

  test("a filter or mask that inherits is refused", () => {
    for (const style of ["filter: inherit", "mask: inherit", "all: inherit"]) {
      assert.equal(
        reason(svg(`${BLUR}<g filter="url(#f)"><rect style="${style}"/></g>`)),
        "a filter or mask that inherits",
      );
    }
  });

  test("a loop through a stylesheet draws nothing inside its own target", () => {
    const drawing =
      '<style>g { clip-path: url(#c) }</style><clipPath id="c"><g><rect/></g></clipPath><g/>';
    assert.notEqual(reason(svg(drawing)), "a reference loop");
  });

  test("the cost limit holds for one drawing", () => {
    const filtered = '<rect style="filter: blur(1em)"/>'.repeat(
      Math.floor(SVG_LIMITS.cost / (1 + FILTER)) + 1,
    );
    assert.equal(reason(svg(filtered)), "references that draw too much");
  });
});

suite("what a reference written twice may not hide", () => {
  const COSTLY =
    '<filter id="e"><feTurbulence baseFrequency="0.1"/></filter><filter id="c"><feOffset/></filter>';

  test("an attribute and a style each name a filter: the costlier one counts", () => {
    const rects = (rect: string) => svg(COSTLY + rect.repeat(10));
    assert.equal(
      reason(rects('<rect filter="url(#c)" style="filter: url(#e)"/>')),
      "references that draw too much",
    );
  });

  test("a use with an href and an xlink:href: the larger target counts", () => {
    const defs = `<defs><rect id="small"/><g id="big">${"<rect/>".repeat(100)}</g></defs>`;
    const uses = '<use xlink:href="#small" href="#big"/>'.repeat(600);
    assert.equal(
      reason(svg(defs + uses, 'xmlns:xlink="http://www.w3.org/1999/xlink"')),
      "references that draw too much",
    );
  });

  test("a use with another reference before its href still paints all of its target", () => {
    const defs =
      '<pattern id="p" width="1" height="1"><rect/></pattern><clipPath id="c"><rect/></clipPath>' +
      `<defs><g id="g">${"<rect/>".repeat(300)}</g></defs>`;
    const uses = '<use clip-path="url(#c)" href="#g" fill="url(#p)"/>'.repeat(50);
    assert.equal(reason(svg(defs + uses)), "references that draw too much");
  });

  test("a comment inside a selector does not hide the elements it matches", () => {
    const rule = `<style>rect/**/.a { filter: url(#e) }</style>${COSTLY}`;
    assert.equal(
      reason(svg(rule + '<rect class="a"/>'.repeat(10))),
      "references that draw too much",
    );
  });
});

suite("what keeps the check itself quick", () => {
  test("many rules for one element, and many for elements inside their own target", () => {
    const start = process.cpuUsage();
    const rules = "g{filter:url(#f)}".repeat(60_000);
    assert.equal(
      reason(svg(`<style>${rules}</style>${BLUR}<g/>`)),
      "references that draw too much",
    );
    // a rule the check cannot place references the group every element inside it is drawn with
    const loose = ":x{a:url(#t)}".repeat(2000);
    reason(svg(`<style>${loose}</style><g id="t">${"<g/>".repeat(48_000)}</g>`));
    // both took over ten seconds when each rule was kept as a copy of its own
    assert.ok(cpuSince(start) < 5000);
  });

  test("an attribute with more references than a call takes, a selector jsdom cannot read", () => {
    const list = "url(#f)".repeat(200_000);
    assert.equal(reason(svg(`${BLUR}<rect filter="${list}"/>`)), "references that draw too much");
    assert.equal(reason(svg(`<style>.1a { filter: url(#f) }</style>${BLUR}<rect/>`)), "accepted");
  });
});

suite("what else is weighed", () => {
  test("a rule of many references on many elements is refused without copying it each time", () => {
    const filters = Array.from({ length: 2000 }, (_, n) => `<filter id="a${String(n)}"/>`);
    const list = filters.map((_, n) => `url(#a${String(n)})`).join(" ");
    const drawing = `<defs>${filters.join("")}</defs><style>rect{filter:${list}}</style>`;
    assert.equal(reason(svg(drawing + "<rect/>".repeat(45_000))), "references that draw too much");
  });

  test("a long path or text drawn many times costs by its size", () => {
    const path = `<path id="p" d="M0 0${" L1 2".repeat(5000)}"/>`;
    // the defs, and the path with its 15,003 numbers and commands
    assert.equal(extra(`<defs>${path}</defs>`), 1 + 1 + Math.floor(15_003 / 500));
    const uses = '<use href="#p"/>'.repeat(2000);
    assert.equal(reason(svg(`<defs>${path}</defs>${uses}`)), "references that draw too much");
    assert.equal(extra(`<text>${"x".repeat(1000)}</text>`), 3);
  });

  test("paints that each reference many others are refused before the count runs away", () => {
    const patterns = Array.from({ length: 8 }, (_, n) => `<pattern id="a${String(n)}"/>`);
    const list = patterns.map((_, n) => `url(#a${String(n)})`).join(" ");
    const start = process.cpuUsage();
    reason(
      svg(`<defs>${patterns.join("")}</defs><style>@media screen{g{fill:${list}}}</style><g/>`),
    );
    // took several seconds when every way through the patterns was counted
    assert.ok(cpuSince(start) < 2000);
  });

  test("a marker at the end of a path, written in its style as Inkscape does, counts once", () => {
    const marker = `<marker id="m"><path d="M0 0L1 1"/></marker>`;
    const path =
      '<path d="M 10,10 C 50,50 100,150 150,100 S 200,10 250,60" style="marker-end:url(#m)"/>';
    assert.equal(extra(path, marker), 1 + 2);
  });

  test("any image a CSS mask is made of is a mask", () => {
    const style =
      "mask-image: -webkit-gradient(linear, left top, right top, from(black), to(white))";
    assert.equal(extra(`<rect style="${style}"/>`), 1 + MASK);
  });
});

suite("what keeps the matching of many rules quick", () => {
  test("class rules past the matching budget, and repeated classes, cost no matching", () => {
    const start = process.cpuUsage();
    const groups = '<g class="a"/>'.repeat(40_000);
    reason(svg(`<style>${".a{filter:url(#f)}".repeat(4000)}</style>${BLUR}${groups}`));
    const repeated = `<g class="${"a ".repeat(100_000)}"/>`;
    reason(svg(`<style>${".a{filter:url(#f)}".repeat(1000)}</style>${BLUR}${repeated}`));
    reason(svg(`<style>${".a,".repeat(30_000)}.a{filter:url(#f)}</style>${BLUR}${groups}`));
    // a list of selectors is matched once for each
    const list = Array.from({ length: 20_000 }, (_, n) => `g.c${String(n)}`).join(",");
    reason(svg(`<style>${list}{filter:url(#f)}</style>${BLUR}${groups}`));
    // each took seconds to minutes when every rule was matched before its budget was charged
    assert.ok(cpuSince(start) < 10_000);
  });
});

suite("what keeps nested targets quick", () => {
  test("a heavy element inside many nested patterns is read once", () => {
    const start = process.cpuUsage();
    const ids = Array.from({ length: 60 }, (_, n) => `p${String(n)}`);
    const fill = ids.map((id) => `url(#${id})`).join(" ");
    const opened = ids.map((id) => `<pattern id="${id}">`).join("");
    const heavy = `<path d="M0 0" style="${";".repeat(1_000_000)}" filter="${"url(#gone) ".repeat(50_000)}"/>`;
    reason(svg(`<rect fill="${fill}"/>${opened}${heavy}${"</pattern>".repeat(60)}`));
    // took over ten seconds when each pass read the element again
    assert.ok(cpuSince(start) < 5000);
  });

  test("a rule that draws nothing more, such as of widths, takes nothing from the matching budget", () => {
    const colours = Array.from(
      { length: 300 },
      (_, n) => `#d .l${String(n)} rect, #d .l${String(n)} path { stroke-width: calc(1 + 1) }`,
    ).join("");
    const shadow = "#d .node rect { filter: drop-shadow(0 0 1em gray) }";
    const nodes = '<g class="node"><rect/></g>'.repeat(10) + "<path/>".repeat(7000);
    assert.equal(reason(svg(`<style>${colours}${shadow}</style>${nodes}`, 'id="d"')), "accepted");
  });

  test("a shape in CSS, and very many targets of a use, are refused rather than missed", () => {
    const points = Array.from({ length: 1000 }, (_, n) => `${String(n)} ${String(n)}`).join(",");
    assert.equal(
      reason(svg(`<style>.a{clip-path:polygon(${points})}</style><rect class="a"/>`)),
      "a path in CSS",
    );
    assert.equal(reason(svg(`<rect clip-path="polygon(${points})"/>`)), "a path in CSS");
    const hrefs = Array.from({ length: 150_000 }, (_, n) => `url(#a${String(n)})`).join(" ");
    assert.equal(reason(svg(`<use style="href: ${hrefs}"/>`)), "accepted");
  });

  test("a long list of transforms drawn many times costs by its size", () => {
    const moves = "translate(1 1) ".repeat(5000);
    const path = `<path id="p" d="M0 0H99" transform="${moves}"/>`;
    assert.equal(extra(`<defs>${path}</defs>`), 1 + 1 + Math.floor(10_003 / 500));
    assert.equal(
      reason(svg(`<defs>${path}</defs>${'<use href="#p"/>'.repeat(3000)}`)),
      "references that draw too much",
    );
  });
});

suite("what lists a drawing may hold", () => {
  test("a dash array longer than drawings use, or a text shadow, is refused wherever it is", () => {
    const refused = "a dash array longer than drawings use";
    const shadowed = "a text shadow: a filter does the same, and is weighed";
    const dashes = "1 ".repeat(65);
    assert.equal(reason(svg(`<style>.a{stroke-dasharray:${dashes}}</style>`)), refused);
    assert.equal(reason(svg(`<g stroke-dasharray="${dashes}"/>`)), refused);
    assert.equal(reason(svg(`<text style="text-shadow:0 0 1em">a</text>`)), shadowed);
    assert.equal(reason(svg(`<style>g{text-shadow/**/:0 0 1em}</style>`)), shadowed);
    assert.equal(reason(svg(`<text style="text-shadow: none">a</text>`)), "accepted");
    assert.equal(reason(svg(`<style>.a{stroke-dasharray:var(--a) var(--b)}</style>`)), refused);
    assert.equal(reason(svg(`<g stroke-dasharray="${"calc(pi) ".repeat(200)}"/>`)), refused);
    assert.equal(reason(svg(`<text style="-webkit-text-shadow:0 0 1em">a</text>`)), shadowed);
    assert.equal(
      reason(svg(`<style>.a{--a:"/*";stroke-dasharray:${dashes}}.b{--b:"*/"}</style>`)),
      refused,
    );
    assert.equal(reason(svg(`<style>.a{stroke-dasharray/**/:1 /*;*/ ${dashes}}</style>`)), refused);
    const hidden = `a{x:url(#/*);stroke-dasharray:${dashes};y:url(#*/)}`;
    assert.equal(reason(svg(`<style>${hidden}</style>`)), refused);
    const cut = `a:&quot;q&#10;;b:&quot;/*&quot;; stroke-dasharray:${dashes}; c:&quot;*/&quot;`;
    assert.notEqual(reason(svg(`<text style="${cut}">a</text>`)), "accepted");
    assert.equal(reason(svg(`<g stroke-dasharray="${"1 ".repeat(64)}"/>`)), "accepted");
    assert.equal(reason(svg(`<g stroke-dasharray="${"4.2e-05 ".repeat(64)}"/>`)), "accepted");
    const labels = `<text aria-label="Bob's shape(s)" font-family="Bob's Sans">a /* b</text>`;
    assert.equal(reason(svg(`<g id="it's">${labels}</g>`)), "accepted");
    assert.equal(
      reason(svg(`<path style="stroke-dasharray:1, 2 3 /* ${dashes} */"/>`)),
      "accepted",
    );
  });

  test("lists are read in one pass, however the text is built", () => {
    const start = process.cpuUsage();
    for (const filler of ["-", "--x", "(", "(a,", "/*", "'"]) {
      reason(svg(`<style>a{stroke-dasharray:${filler.repeat(500_000 / filler.length)}}</style>`));
    }
    // took minutes when a pattern restarted at every character
    assert.ok(cpuSince(start) < 5000);
  });
});

suite("what a custom property or a base address cannot hide", () => {
  test("mask layers held in a stylesheet's custom property count for every element", () => {
    const layers = Array.from({ length: 50 }, () => "linear-gradient(black, white)").join(",");
    const rects = "<rect/>".repeat(200);
    assert.equal(
      reason(svg(`<style>svg{--m:${layers}}rect{mask-image:var(--m)}</style>${rects}`)),
      "references that draw too much",
    );
  });

  test("a base address is refused in a diagram and in a drawing", () => {
    const based = svg('<g xml:base="https://example.com/"><use href="#a"/></g><g id="a"/>');
    assert.equal(reason(based), "a link");
  });
});
