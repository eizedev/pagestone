// The sanitiser alone, on HTML fragments: known ways past HTML sanitisers, adapted to text blocks.
// Each result is parsed again with parse5, which follows the HTML standard's parser as jsdom does,
// and checked against the allowlist: no element or attribute outside it, every link https, mailto
// or a fragment, and, for these cases, the same result when sanitised a second time. A difference between parse5 and
// Chromium cannot show here; the print page's own sandbox (#21) is the layer for that.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { suite, test } from "node:test";
import { html as spec, parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { TEXT_LIMITS, TextLimitError } from "../../../src/engine/text/limits.ts";
import { sanitiseHtml } from "../../../src/engine/text/sanitise.ts";
import { cpuTime } from "../cpu-time.ts";

// the allowlist as this test expects it; a change to the sanitiser's list changes this one too
const ELEMENTS = new Set(
  [
    "p br hr div span h1 h2 h3 h4 h5 h6",
    "a strong b em i u s del ins mark small sub sup",
    "abbr cite dfn q time code kbd samp var pre blockquote",
    "ul ol li dl dt dd figure figcaption",
    "table caption colgroup col thead tbody tfoot tr th td",
  ].flatMap((line) => line.split(" ")),
);
const ATTRIBUTES = new Set(
  "href id title lang dir datetime align colspan rowspan scope span start reversed type".split(" "),
);
const LINK = /^(?:https:|mailto:|#)/i;

const sanitise = (html: string) => sanitiseHtml(html, TEXT_LIMITS).html;
const depth = (nestingDepth: number) => ({ ...TEXT_LIMITS, nestingDepth });

/** What breaks the allowlist in sanitised HTML, parsed again; `template` content included. */
function problems(html: string): string[] {
  const found: string[] = [];
  const pending: DefaultTreeAdapterTypes.ChildNode[] = [...parseFragment(html).childNodes];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.nodeName === "#comment") found.push("a comment");
    if (!("tagName" in node)) continue;
    if (!ELEMENTS.has(node.tagName) || node.namespaceURI !== spec.NS.HTML) {
      found.push(`element ${node.tagName}`);
    }
    for (const { name, value } of node.attrs) {
      // DOMPurify empties an `is` it removes: the element was created as what it names
      if (name === "is" && value === "") continue;
      if (!ATTRIBUTES.has(name)) found.push(`attribute ${name} on ${node.tagName}`);
      if (name === "href" && !LINK.test(value)) found.push(`link ${value}`);
    }
    pending.push(...node.childNodes);
    if ("content" in node) pending.push(...node.content.childNodes);
  }
  return found;
}

/** Known ways past HTML sanitisers, by what they try. */
const BYPASSES: Record<string, string[]> = {
  script: [
    "<script>alert(1)</script>",
    "<SCRIPT SRC=https://example.com/x.js></SCRIPT>",
    "<scr<script>ipt>alert(1)</script>",
    "<template><script>alert(1)</script></template>",
  ],
  "event handlers": [
    "<img src=x onerror=alert(1)>",
    "<p onclick=alert(1)>text</p>",
    '<a href="https://example.com" onmouseover="alert(1)">link</a>',
    "<details open ontoggle=alert(1)>x</details>",
    "<body onload=alert(1)>",
    "<template><img src=x onerror=alert(1)></template>",
  ],
  "javascript: and other links": [
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="jav&#x09;ascript:alert(1)">x</a>',
    '<a href="&#x6A;avascript:alert(1)">x</a>',
    '<a href=" javascript:alert(1)">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<a href="file:///etc/passwd">x</a>',
    '<a href="http://example.com">x</a>',
    '<a href="//example.com">x</a>',
    '<a href="/relative">x</a>',
    '<a href="https://example.com" target="_blank" rel="opener">x</a>',
    '<form action="https://example.com"><button formaction="javascript:alert(1)">x</button></form>',
  ],
  "SVG and MathML": [
    "<svg onload=alert(1)>",
    "<svg><script>alert(1)</script></svg>",
    '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>',
    "<svg><animate attributeName=href values=javascript:alert(1) /><a><text>x</text></a></svg>",
    '<svg><use href="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="/></svg>',
    "<svg><style><img src=x onerror=alert(1)></style></svg>",
    '<math><maction actiontype="statusline" xlink:href="javascript:alert(1)">x</maction></math>',
    '<math href="javascript:alert(1)">x</math>',
  ],
  foreignObject: [
    "<svg><foreignObject><iframe src=javascript:alert(1)></iframe></foreignObject></svg>",
    '<svg><foreignObject><img src="https://example.com/x.png"></foreignObject></svg>',
  ],
  "parser mutation (mXSS)": [
    "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
    "<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>",
    '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
    "<xmp><img src=x onerror=alert(1)></xmp>",
    "<title><img src=x onerror=alert(1)></title>",
    "<!--<img src=x onerror=alert(1)>-->",
    "<!-- --!><img src=x onerror=alert(1)>-->",
    "<select><button><selectedcontent></selectedcontent></button><option><img src=x onerror=alert(1)></option></select>",
  ],
  "external src": [
    '<img src="https://example.com/x.png">',
    '<img srcset="https://example.com/x.png 2x">',
    "<picture><source srcset=https://example.com/x.png></picture>",
    '<video poster="https://example.com/x.png"><source src="https://example.com/x.mp4"></video>',
    '<audio src="https://example.com/x.mp3"></audio>',
    '<iframe src="https://example.com"></iframe>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<object data="https://example.com/x.swf"></object>',
    '<embed src="https://example.com/x.swf">',
    '<input type="image" src="https://example.com/x.png">',
    '<table background="https://example.com/x.png"><tr><td>x</td></tr></table>',
    '<img src="data:image/png;base64,iVBORw0KGgo=">',
  ],
  "CSS url(": [
    "<style>@import url(https://example.com/x.css)</style>",
    "<style>p { background: url(https://example.com/x.png) }</style>",
    '<p style="background: url(https://example.com/x.png)">x</p>',
    '<div style="background-image: url(javascript:alert(1))">x</div>',
    "<p style=\"font-family: x; src: url('https://example.com/f.woff')\">x</p>",
  ],
  "document and page": [
    '<base href="https://example.com/">',
    '<meta http-equiv="refresh" content="0;url=https://example.com">',
    '<link rel="stylesheet" href="https://example.com/x.css">',
    "<html><head><style>p{}</style></head><body><p>x</p></body></html>",
  ],
  "clobbering and custom elements": [
    '<p id="cookie">x</p>',
    '<form name="body"><input name="attributes"></form>',
    "<x-widget onclick=alert(1)>x</x-widget>",
    '<p is="x-widget" class="page-break" data-x="1" aria-label="x">x</p>',
  ],
};

suite("known bypasses", () => {
  for (const [kind, cases] of Object.entries(BYPASSES)) {
    test(`${kind}: only the allowlist is left, and sanitising again changes nothing`, () => {
      for (const html of cases) {
        const clean = sanitise(html);
        assert.deepEqual(problems(clean), [], `${html} became ${clean}`);
        assert.equal(sanitise(clean), clean, html);
      }
    });
  }

  test("a link that breaks the rule keeps its text, without the address", () => {
    assert.equal(sanitise('<a href="http://example.com">text</a>'), "<a>text</a>");
  });

  test("an allowed link, attribute and element stay as they are", () => {
    const html =
      '<h2 id="intro" lang="en">Intro</h2><p>See <a href="https://example.com" title="x">this</a>,' +
      ' <a href="mailto:team@example.com">mail</a> or <a href="#intro">above</a>.</p>' +
      '<table><tr><th scope="col" align="right">1</th><td colspan="2">2</td></tr></table>';
    assert.equal(
      sanitise(html),
      html
        .replace("<table><tr>", "<table><tbody><tr>")
        .replace("</tr></table>", "</tr></tbody></table>"),
    );
  });

  test("text that looks like a template expression stays text", () => {
    assert.equal(sanitise("<p>{{ name }}</p>"), "<p>{{ name }}</p>");
  });
});

suite("the tree before jsdom builds it", () => {
  test("a fragment nested deeper than the limit is refused, template content included", () => {
    const deep = (open: string, close: string, levels: number) =>
      open.repeat(levels) + "x" + close.repeat(levels);
    assert.throws(() => sanitiseHtml(deep("<div>", "</div>", 11), depth(10)), TextLimitError);
    assert.throws(
      () => sanitiseHtml("<template>" + deep("<b>", "</b>", 10) + "</template>", depth(10)),
      {
        code: "text-nesting-too-deep",
      },
    );
    assert.equal(
      sanitiseHtml(deep("<div>", "</div>", 10), depth(10)).html,
      deep("<div>", "</div>", 10),
    );
  });

  test("unclosed elements count as nested, also inside noscript, and the check ends quickly", () => {
    for (const prefix of ["", "<noscript>", "<table><tr><td><noscript>"]) {
      const { ms } = cpuTime(() => {
        assert.throws(() => sanitise(prefix + "<i>".repeat(50_000)), {
          code: "text-nesting-too-deep",
        });
      });
      assert.ok(ms < 2000, prefix);
    }
    assert.throws(() => sanitiseHtml("<noscript>" + "<b>".repeat(11), depth(10)), TextLimitError);
  });

  test("a tree larger than the output limit is refused before it is sanitised", () => {
    // the parser repeats the formatting elements left open in every new paragraph
    const unit = "<b><i><u><s><em><strong><small><code></p><p>";
    const html = unit.repeat(Math.floor(TEXT_LIMITS.sourceBytes / unit.length));
    const { ms } = cpuTime(() => {
      assert.throws(() => sanitise(html), { code: "text-output-too-large" });
    });
    assert.ok(ms < 1000);
  });
});

test("sanitising makes no connection, whatever the fragment names", async () => {
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  try {
    sanitise(
      `<img src="${origin}/img"><link rel="stylesheet" href="${origin}/css">` +
        `<iframe src="${origin}/frame"></iframe><script src="${origin}/js"></script>` +
        `<style>@import url(${origin}/import)</style><video poster="${origin}/poster"></video>` +
        `<object data="${origin}/object"></object><p style="background:url(${origin}/bg)">x</p>`,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(requests, 0);
  } finally {
    server.close();
  }
});
