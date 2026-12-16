// The print page: one job in a fresh browser context that has no way out. The layers come from the
// concept spike, where 24 attacks ran against them; each catches something the others miss:
//
//   setContent         the page's origin is about:blank, so Chromium refuses file:// resources
//   JavaScript off     no script runs, inline or in SVG, also with a looser policy in the document
//   route              every request except data: is aborted; it alone stops a meta refresh's request
//   CSP                no image, font, style sheet, frame or object from anywhere but data:
//   markup             a meta refresh, a shadow root, a frame or SVG animation fails the job early
//   main frame         any navigation of the page fails the job
//   links              only https, mailto and #fragment links reach the PDF
//
// AGENTS.md ("Rendering rules") holds the rules; docs/concepts/printing.md explains them.
import type { Browser, BrowserContextOptions, Page, Route } from "playwright-core";
import { PdfEngineError } from "../pdf-engine.ts";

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

/** Aborts every request but data:. Chromium serves data: itself, so it rarely reaches the route. */
async function blockRequest(route: Route): Promise<void> {
  if (route.request().url().startsWith("data:")) await route.continue();
  else await route.abort("blockedbyclient");
}

/** Markup the print page refuses, with the code and message of the job's error. */
const REFUSED: readonly { selector: string; code: "navigation" | "content"; message: string }[] = [
  // Chromium follows a meta refresh as soon as the page has loaded, maybe during printing, and the
  // PDF would hold the blocked page or a blank one, without an error. Removing the tag does not
  // cancel it.
  {
    selector: 'meta[http-equiv="refresh" i]',
    code: "navigation",
    message: "The document contains a meta refresh.",
  },
  // built also with JavaScript off; a closed one hides its links from limitLinks
  {
    selector: "template[shadowrootmode], template[shadowroot]",
    code: "content",
    message: "The document contains a declarative shadow root.",
  },
  // a document inside the document, whose links limitLinks does not see either
  {
    selector: "iframe, frame, frameset, object, embed",
    code: "content",
    message: "The document contains a frame, an object or an embed.",
  },
  // SVG animation runs with JavaScript off and can set a link's target after limitLinks ran
  {
    selector: "set, animate, animateMotion, animateTransform, discard",
    code: "content",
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
  const found = await page.evaluate(
    ([source, all]) => {
      const inert = new DOMParser().parseFromString(source, "text/html");
      // from the prototype: a named element such as <img name="querySelector"> hides the document's own
      // eslint-disable-next-line @typescript-eslint/no-deprecated, @typescript-eslint/unbound-method -- deprecated is only an overload for old tag names; .call binds it
      const query = Document.prototype.querySelector;
      return all.findIndex((selector) => query.call(inert, selector) !== null);
    },
    [html, selectors] as const,
  );
  const refused = REFUSED[found];
  if (refused) throw new PdfEngineError(refused.code, refused.message);
}

/**
 * Removes every link target but https, mailto and a fragment (`#...`): Chromium writes `href` into
 * the PDF as it stands, `javascript:` and `file:` included. The text of the link stays. It runs in
 * the page, which works with JavaScript off: Playwright evaluates over CDP.
 */
async function limitLinks(page: Page): Promise<void> {
  await page.evaluate(() => {
    // the URL parser drops tabs and line breaks anywhere and controls and spaces at the start
    const allowed = (value: string) => {
      // eslint-disable-next-line no-control-regex -- the URL parser's leading characters
      const target = value.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, "");
      return /^(?:https:|mailto:|#)/i.test(target);
    };
    // from the prototype: a named element such as <img name="querySelectorAll"> hides the document's own
    // eslint-disable-next-line @typescript-eslint/no-deprecated, @typescript-eslint/unbound-method -- deprecated is only an overload for old tag names; .call binds it
    const queryAll = Document.prototype.querySelectorAll;
    for (const link of queryAll.call(document, "a, area")) {
      // `href` and SVG's `xlink:href`, by any prefix
      for (const attribute of [...link.attributes]) {
        if (attribute.localName === "href" && !allowed(attribute.value)) {
          link.removeAttributeNode(attribute);
        }
      }
    }
  });
}

const PDF_OPTIONS = Object.freeze({ printBackground: true, preferCSSPageSize: true });

/** What happened to a page while it printed. */
interface Watch {
  /** The address the main frame went to, if it left the print page. */
  left?: string;
  crashed: boolean;
}

export function watch(page: Page): Watch {
  const seen: Watch = { crashed: false };
  page.on("crash", () => {
    seen.crashed = true;
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) seen.left ??= frame.url();
  });
  return seen;
}

/** The error a failed job reports: a crash or a navigation explains the error Playwright gave. */
function jobError(error: unknown, seen: Watch, browser: Browser): unknown {
  if (error instanceof PdfEngineError) return error;
  if (seen.crashed || !browser.isConnected()) {
    return new PdfEngineError("crash", "Chromium crashed while printing.", { cause: error });
  }
  if (seen.left !== undefined) {
    return new PdfEngineError("navigation", "The document left the print page.", { cause: error });
  }
  return error;
}

/** Prints one document in a fresh context of `browser`, and closes the context in any case. */
export async function printPage(browser: Browser, html: string): Promise<Uint8Array> {
  const context = await browser.newContext(CONTEXT_OPTIONS);
  let seen: Watch = { crashed: false };
  try {
    await context.route("**/*", blockRequest);
    const page = await context.newPage();
    seen = watch(page);
    await refuseMarkup(page, html);
    await page.setContent(withPolicy(html), { waitUntil: "load" });
    await limitLinks(page);
    const pdf = await page.pdf(PDF_OPTIONS);
    // a navigation during printing replaced what was printed
    if (seen.left !== undefined) {
      throw new PdfEngineError("navigation", "The document left the print page.");
    }
    return pdf;
  } catch (error) {
    throw jobError(error, seen, browser);
  } finally {
    await context.close().catch(() => undefined);
  }
}
