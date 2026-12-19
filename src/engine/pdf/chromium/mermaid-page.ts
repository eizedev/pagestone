// The drawing page: Mermaid needs a DOM and JavaScript, which the print page never has. So each
// diagram is drawn in a fresh browser context of the engine's shared browser, with JavaScript on
// only there, and the same way out closed as on the print page: every request but data: aborted, a
// content security policy that runs only the bundled Mermaid script, and a time limit after which
// the context is closed with whatever runs in it. The diagram's text reaches the page only as an
// argument of the drawing call, never as script. docs/concepts/diagrams.md lists the layers.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { MermaidConfig } from "mermaid";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { DiagramError } from "../../diagram/errors.ts";
import { BODY_FACES, fontStylesheet } from "../../fonts/embed.ts";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { RenderMermaidOptions } from "../../diagram/renderer.ts";
import { diagramTheme } from "../../diagram/theme.ts";
import { inIsolatedPage } from "./isolated-page.ts";
import { mermaidConfig } from "./mermaid-config.ts";

/**
 * Mermaid's self-contained browser build, which imports nothing and loads nothing. The package
 * carries its own copy beside the modules (VENDORED in scripts/build.ts), so people need not
 * install Mermaid; the repository reads it from the devDependency, which has no copy beside src/.
 * @internal exported for the test that the build copies it here
 */
export const VENDORED_MERMAID = new URL("../../../vendor/mermaid/mermaid.min.js", import.meta.url);

/** Where Mermaid's build is: the package's copy, or the repository's devDependency. */
function mermaidFile(): URL | string {
  if (existsSync(VENDORED_MERMAID)) return VENDORED_MERMAID;
  try {
    return import.meta.resolve("mermaid/dist/mermaid.min.js");
  } catch {
    // an installed package without its copy: say so, not that a package is missing
    throw new Error(
      "The package lacks Mermaid's browser build, dist/vendor/mermaid/mermaid.min.js.",
    );
  }
}

/** The bundled Mermaid script, with its hash for the policy; read once, when first needed. */
let mermaidScript: { source: string; hash: string } | undefined;

function script(): { source: string; hash: string } {
  if (mermaidScript === undefined) {
    const source = readFileSync(fileURLToPath(mermaidFile()), "utf8");
    mermaidScript = { source, hash: createHash("sha256").update(source).digest("base64") };
  }
  return mermaidScript;
}

/**
 * The policy of the drawing page: the one script whose hash it names, styles inline (Mermaid puts
 * its styles into the SVG), images and fonts from data:, and nothing else: no eval, no requests.
 */
function policyTag(hash: string): string {
  const policy = [
    "default-src 'none'",
    `script-src 'sha256-${hash}'`,
    "style-src 'unsafe-inline'",
    "img-src data:",
    "font-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  // a script could still ask for DNS lookups with <link rel="dns-prefetch">, which the policy does
  // not cover; once off, a page cannot switch prefetching on again
  return `<meta http-equiv="Content-Security-Policy" content="${policy}"><meta http-equiv="x-dns-prefetch-control" content="off">`;
}

const CONTEXT_OPTIONS: BrowserContextOptions = Object.freeze({
  javaScriptEnabled: true,
  serviceWorkers: "block",
  acceptDownloads: false,
  // a Gantt chart's dates are wall clock, and Mermaid reads them in the page's time zone, which
  // Chromium takes from the machine. UTC has no summer time, so each hour shows as written.
  // Measured: in Europe/Berlin, a chart over the night the clocks go forward skips 02:00.
  timezoneId: "UTC",
});

/** What the page answers: the SVG as XML, or what went wrong. Untrusted, like the source. */
type Answer = { svg: string } | { tooLarge: true } | { failed: string };

/**
 * Runs in the page: draws one diagram and serialises it as XML. Exported for the tests only.
 *
 * It starts with a task of the page's own: code that runs within the call from Playwright, and in
 * the microtasks right after it, may use eval whatever the page's policy says, because Chromium's
 * debugging protocol allows it there. Measured: eval runs there, and is blocked after a timer.
 * @internal exported for its tests
 */
// Stryker disable all: runs in the page (stryker.config.js)
export async function drawInPage(input: {
  source: string;
  config: MermaidConfig;
  outputChars: number;
}): Promise<Answer> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  // the same diagram gives the same image: Mermaid draws with Math.random, such as the rough
  // lines of a class diagram, the ids of a git diagram's commits, which print as labels, and the
  // ids of an architecture diagram's icons. So it gets numbers from a fixed seed (mulberry32),
  // anew for each diagram, as each draws in a page of its own.
  let seed = 0x2f6b_4d1e;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), seed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const { mermaid } = globalThis as unknown as { mermaid: typeof import("mermaid").default };
  try {
    mermaid.initialize(input.config);
    const { svg } = await mermaid.render("diagram", input.source);
    // Mermaid's text is HTML; XML keeps the image readable (`<br>` and `&nbsp;` are not XML)
    const root = new DOMParser().parseFromString(svg, "text/html").querySelector("svg");
    if (root === null) return { failed: "no SVG" };
    // a gantt chart's line at today's date draws the same chart differently each day; it stays
    // only where the diagram asks for it with a `todayMarker` statement, any case as Mermaid reads it
    if (!/^\s*todayMarker\s/im.test(input.source)) {
      for (const today of root.querySelectorAll(":scope > g.today")) today.remove();
    }
    // the icons of an architecture diagram take ids that start with the time Mermaid loaded and
    // count up from there; the part that changes becomes a fixed one. Read from the elements, so
    // a label with such a word changes nothing
    const icons = [...root.querySelectorAll('[id^="IconifyId"]')].map((icon) => icon.id);
    let xml = new XMLSerializer().serializeToString(root);
    if (icons.length > 0) {
      let common = icons[0] ?? "";
      for (const id of icons) while (!id.startsWith(common)) common = common.slice(0, -1);
      xml = xml.replaceAll(common, "icon-");
    }
    return xml.length > input.outputChars ? { tooLarge: true } : { svg: xml };
  } catch (error) {
    return { failed: error instanceof Error ? error.message : "unknown" };
  }
}
// Stryker restore all

/**
 * The page with Mermaid and the body font loaded and nothing else, behind its policy. The fonts
 * load before drawing, so Mermaid measures its labels in the faces the image prints them in.
 */
async function openDrawingPage(page: Page): Promise<void> {
  const { source, hash } = script();
  const fonts = `<style>${fontStylesheet(BODY_FACES)}</style>`;
  await page.setContent(
    `<!doctype html><html><head>${policyTag(hash)}${fonts}</head><body></body></html>`,
  );
  // Stryker disable all: runs in the page (stryker.config.js)
  await page.evaluate(() => Promise.all([...document.fonts].map((face) => face.load())));
  // Stryker restore all
  await page.addScriptTag({ content: source });
}

/** The DiagramError of a failed drawing. Mermaid's message quotes the source: only a line number is kept. */
function failure(message: string, limits: DiagramLimits): DiagramError {
  if (/edge limit exceeded/i.test(message)) {
    return new DiagramError("diagram-too-many-edges", { limit: limits.edges });
  }
  const line = /\bline (\d{1,6})\b/i.exec(message)?.[1];
  return new DiagramError("diagram-syntax", line === undefined ? {} : { line: Number(line) });
}

/**
 * The SVG of the page's answer, or its error. The answer is read as untrusted: a diagram that got
 * script to run in the page could have changed what the page returns.
 */
function svgOf(answer: unknown, limits: DiagramLimits): string {
  const field = (name: string): unknown =>
    typeof answer === "object" && answer !== null && Object.hasOwn(answer, name)
      ? (answer as Record<string, unknown>)[name]
      : undefined;
  const svg = field("svg");
  if (typeof svg === "string") return svg;
  if (field("tooLarge") === true) {
    throw new DiagramError("diagram-output-too-large", { limit: limits.outputBytes });
  }
  const failed = field("failed");
  throw failure(typeof failed === "string" ? failed : "", limits);
}

/** `work`, or a DiagramError "diagram-timeout" once `ms` have passed. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DiagramError("diagram-timeout", { limit: ms }));
    }, ms);
  });
  // the work fails too once its context is closed; that is no longer anyone's error
  work.catch(() => undefined);
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs `work` on a fresh drawing page of `browser`, with Mermaid loaded, within `ms`. The page's
 * context is closed in any case, also when its script still runs at the time limit, and at once
 * when `signal` aborts: the work then fails, and the job with the signal's reason.
 * @internal exported for its tests
 */
export async function withDrawingPage<T>(
  browser: Browser,
  ms: number,
  work: (page: Page) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  return inIsolatedPage(
    browser,
    CONTEXT_OPTIONS,
    "drawing",
    (page) =>
      within(
        openDrawingPage(page).then(() => work(page)),
        ms,
      ),
    signal,
  );
}

/**
 * Draws one diagram in a fresh drawing page of `browser`, in `theme`, the default design's without
 * one; `signal` ends the job.
 */
export async function drawMermaid(
  browser: Browser,
  source: string,
  limits: DiagramLimits,
  { signal, theme = diagramTheme() }: RenderMermaidOptions = {},
): Promise<string> {
  const answer: unknown = await withDrawingPage(
    browser,
    limits.timeMs,
    (page) =>
      page.evaluate(drawInPage, {
        source,
        config: mermaidConfig(limits, theme),
        // a character is at least one byte, so more characters than bytes are too many
        outputChars: limits.outputBytes,
      }),
    signal,
  );
  return svgOf(answer, limits);
}
