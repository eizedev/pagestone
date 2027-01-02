// The print page: one job in a fresh browser context that has no way out. Its layers came from the
// concept spike, where 24 attacks ran against them; each catches something the others miss.
// docs/concepts/printing.md lists them with what each stops, and AGENTS.md ("Rendering rules")
// holds the rule. Each function below names the layer it builds; the request block, the navigation
// watch and the clean-up are in isolated-page.ts, shared with the page that draws diagrams.
// first: it chooses the folder of the browser before Playwright reads it
import "./browsers-folder.ts";
import { errors, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { MAILTO_FIELDS } from "../mailto.ts";
import { PdfEngineError } from "../pdf-engine.ts";
import { PDF_SIZE_LIMIT } from "../pdf-size.ts";
import { inIsolatedPage, StepFailed } from "./isolated-page.ts";
import { printToPdf } from "./pdf-stream.ts";

/** The content security policy of the print page: data: for images and fonts, nothing else. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "img-src data:",
  "font-src data:",
  "style-src 'unsafe-inline'",
  "script-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const POLICY_TAG = `<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">`;

// What may stand before the policy: the HTML parser's white space and the doctype, which ends at
// the first ">" as it does for the parser. A tag before the doctype would switch the page into
// quirks mode. JavaScript's \s is not used: it also matches characters the parser reads as text,
// and the policy would follow them into the body, where Chromium ignores it. Comments are left out
// on purpose: forms such as `<!-->` end a comment early, and a pattern that read them differently
// from the parser would put markup before the policy. So a document with a comment before its
// doctype prints in quirks mode.
const PROLOGUE = /^[\t\n\f\r ]*(?:<!doctype[^>]*>)?/i;

/**
 * The document with the policy as its first element, before anything it could load. A second,
 * looser policy in the document loosens nothing: every policy of a page applies.
 * @internal exported for its tests
 */
export function withPolicy(source: string): string {
  // a byte order mark is left over from decoding a file; in a string it is text
  const html = source.startsWith("\uFEFF") ? source.slice(1) : source;
  const prologue = PROLOGUE.exec(html)?.[0] ?? "";
  return prologue + POLICY_TAG + html.slice(prologue.length);
}

const CONTEXT_OPTIONS: BrowserContextOptions = Object.freeze({
  javaScriptEnabled: false,
  serviceWorkers: "block",
  acceptDownloads: false,
});

/** Markup the print page refuses, with the code and message of the job's error. */
const REFUSED: readonly {
  selector: string;
  code: "print-navigation" | "print-markup";
  message: string;
}[] = [
  // Chromium follows a meta refresh as soon as the page has loaded, maybe during printing, and the
  // PDF would hold the blocked page or a blank one, without an error. Removing the tag does not
  // cancel it.
  {
    selector: 'meta[http-equiv="refresh" i]',
    code: "print-navigation",
    message: "The document contains a meta refresh.",
  },
  // built also with JavaScript off; a closed one hides its links from limitLinks
  {
    selector: "template[shadowrootmode], template[shadowroot]",
    code: "print-markup",
    message: "The document contains a declarative shadow root.",
  },
  // a document inside the document, whose links limitLinks does not see either
  {
    selector: "iframe, frame, frameset, object, embed",
    code: "print-markup",
    message: "The document contains a frame, an object or an embed.",
  },
  // SVG animation runs with JavaScript off and can set a link's target after limitLinks ran
  {
    selector: "set, animate, animateMotion, animateTransform, discard",
    code: "print-markup",
    message: "The document contains SVG animation.",
  },
];

/**
 * Fails the job on markup the later layers cannot handle, read by the browser's own parser into an
 * inert document that loads, refreshes, animates and attaches nothing. A report has no use for any
 * of it.
 */
async function refuseMarkup(page: Page, html: string): Promise<void> {
  const selectors = REFUSED.map((refused) => refused.selector);
  // Stryker disable all: runs in the page (stryker.config.js)
  const found = await page.evaluate(
    ([source, all]) => {
      const inert = new DOMParser().parseFromString(source, "text/html");
      // from the prototype: a named element such as <img name="querySelector"> hides the document's own
      // eslint-disable-next-line @typescript-eslint/unbound-method -- .call binds it
      const query = Document.prototype.querySelector;
      return all.findIndex((selector) => query.call(inert, selector) !== null);
    },
    [html, selectors] as const,
  );
  // Stryker restore all
  const refused = REFUSED[found];
  if (refused) throw new PdfEngineError(refused.code, refused.message);
}

/**
 * Removes every link target but https, mailto (with only the fields of ../mailto.ts) and a
 * fragment (`#...`) from links and from every
 * element inside SVG or MathML, where newer browsers may link more elements: Chromium writes `href` into
 * the PDF as it stands, `javascript:` and `file:` included. The text of the link stays. It runs in
 * the page, which works with JavaScript off: Playwright evaluates over CDP.
 * @internal exported for its tests
 */
export async function limitLinks(page: Page): Promise<void> {
  // Stryker disable all: runs in the page (stryker.config.js)
  await page.evaluate((mailtoFields) => {
    // Element and document methods come from their prototypes: a form's named controls, such as
    // <input name="attributes">, and named elements, such as <img name="querySelectorAll">, would
    // hide the object's own.
    const getter = (property: string) => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- .call binds it
      const get = Object.getOwnPropertyDescriptor(Element.prototype, property)?.get;
      if (!get) throw new Error(`Element.prototype.${property} is missing`);
      return get;
    };
    const attributes = getter("attributes");
    const localName = getter("localName");
    const attributesOf = (element: Element) => attributes.call(element) as NamedNodeMap;
    const nameOf = (element: Element) => localName.call(element) as string;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- .call binds it
    const remove = Element.prototype.removeAttributeNode;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- .call binds it
    const queryAll = Document.prototype.querySelectorAll;

    // the copy of onlyMailtoFields in ../mailto.ts, which the page cannot import
    const onlyMailtoFields = (address: string) => {
      const query = address.indexOf("?");
      const head = query < 0 ? address : address.slice(0, query);
      const fields = query < 0 ? [] : address.slice(query + 1).split("&");
      if (/%3f/i.test(head) || (query >= 0 && address.includes(";", query))) return false;
      return fields.every((field) => {
        try {
          const name = decodeURIComponent(field.split("=", 1)[0] ?? "").toLowerCase();
          return field === "" || mailtoFields.includes(name);
        } catch {
          return false;
        }
      });
    };
    // the copy of printedTarget in ../mailto.ts, for more elements. The URL parser drops tabs and
    // line breaks anywhere and controls and spaces at the start;
    // an element that is not a link may also keep a data: target: an SVG image or pattern loads it
    const allowed = (element: Element, value: string) => {
      // eslint-disable-next-line no-control-regex -- the URL parser's leading characters
      const target = value.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, "");
      if (target.startsWith("#")) return true;
      if (/^data:/i.test(target)) return !["a", "area"].includes(nameOf(element));
      // the address as the URL parser writes it into the PDF, where the check takes printable ASCII
      let written: string;
      try {
        written = new URL(target).href;
      } catch {
        return false;
      }
      if (!/^(?:https:|mailto:)[\x21-\x7e]*$/.test(written)) return false;
      return !written.startsWith("mailto:") || onlyMailtoFields(written);
    };
    // HTML links, and SVG and MathML with every element in them: both may turn an href into a link
    for (const element of queryAll.call(document, "a, area, svg, svg *, math, math *")) {
      // `href` and SVG's `xlink:href`, by any prefix
      for (const attribute of [...attributesOf(element)]) {
        if (attribute.localName === "href" && !allowed(element, attribute.value)) {
          remove.call(element, attribute);
        }
      }
    }
  }, MAILTO_FIELDS);
}
// Stryker restore all

/**
 * The largest page limit printed as a range: past it, the range would be no number Chromium reads
 * for sure, and the whole document prints; the check of the finished PDF still counts its pages.
 */
const MOST_RANGED_PAGES = 1_000_000;

/**
 * The pages Chromium prints of a document that may have at most `maxPages`: the first ones, up to
 * one past the limit, or all of them for an empty range. Chromium lays out the whole document but
 * prints only these, so a document far past the limit costs no memory for printing its pages, and
 * the check of the finished PDF sees that it is over. Chromium caps a range at the document's last
 * page.
 */
const pageRanges = (maxPages: number | undefined) =>
  maxPages === undefined || maxPages >= MOST_RANGED_PAGES ? "" : `1-${String(maxPages + 1)}`;

/**
 * How long the print page may take to load a document, in milliseconds: Playwright's own default,
 * made explicit, so its error becomes the engine's. The document brings everything as data:, so
 * only a very large one comes near it. Printing itself has no limit of its own: the job's does.
 */
const LOAD_TIMEOUT_MS = 30_000;

/**
 * Loads the document into the page behind its policy, or fails with "print-timeout" when that takes
 * longer than `ms`. Exported for the tests, which give a shorter limit.
 * @internal exported for its tests
 */
export async function loadDocument(page: Page, html: string, ms = LOAD_TIMEOUT_MS): Promise<void> {
  try {
    await page.setContent(withPolicy(html), { waitUntil: "load", timeout: ms });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    throw new PdfEngineError(
      "print-timeout",
      `The document took longer than its limit of ${String(ms)} ms to load in the print page.`,
      { cause: error },
    );
  }
}

// Stryker disable all: runs in the page (stryker.config.js)
/**
 * Loads every font the document brings. Chromium starts to load one when an element needs it, and for the
 * margin boxes only while it prints: too late, so a page number, a header or a footer in a font no
 * element uses would print in another font or not at all. A font that cannot load keeps the page as it was.
 */
async function loadFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // from the prototype: a named element such as <img name="fonts"> hides the document's own
    // eslint-disable-next-line @typescript-eslint/unbound-method -- .call binds it
    const fonts = Object.getOwnPropertyDescriptor(Document.prototype, "fonts")?.get;
    if (!fonts) throw new Error("Document.prototype.fonts is missing");
    const faces = [...(fonts.call(document) as FontFaceSet)];
    await Promise.allSettled(faces.map((face) => face.load()));
  });
}
// Stryker restore all

/** How a print job ends early: its signal, the most pages it may have and the most bytes. */
interface PrintOptions {
  readonly signal?: AbortSignal | undefined;
  readonly maxPages?: number | undefined;
  /** The largest PDF in bytes. Default PDF_SIZE_LIMIT; tests give a smaller one. */
  readonly maxBytes?: number | undefined;
}

/**
 * Prints one document in a fresh, isolated page of `browser`, at most one page past `maxPages`
 * (pageRanges above) and at most `maxBytes`; `signal` ends the job. A failure of the print step
 * itself is the engine's "print-crash": Chromium may report its renderer's end as a failed print before
 * it reports the crash.
 */
export async function printPage(
  browser: Browser,
  html: string,
  { signal, maxPages, maxBytes = PDF_SIZE_LIMIT }: PrintOptions = {},
): Promise<Uint8Array> {
  return inIsolatedPage(
    browser,
    CONTEXT_OPTIONS,
    "printing",
    async (page) => {
      await refuseMarkup(page, html);
      await loadDocument(page, html);
      await loadFonts(page);
      await limitLinks(page);
      try {
        return await printToPdf(page, pageRanges(maxPages), maxBytes);
      } catch (error) {
        if (error instanceof PdfEngineError) throw error;
        throw new StepFailed(error);
      }
    },
    signal,
  );
}
