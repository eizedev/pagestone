// The drawing page: Mermaid needs a DOM and JavaScript, which the print page never has. So each
// diagram is drawn in a fresh browser context of the engine's shared browser, with JavaScript on
// only there, and the same way out closed as on the print page: every request but data: aborted, a
// content security policy that runs only the bundled Mermaid script, and a time limit after which
// the context is closed with whatever runs in it. The diagram's text reaches the page only as an
// argument of the drawing call, never as script. docs/concepts/diagrams.md lists the layers.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ExtensionPlugin, InitializeConfig, MermaidError } from "mermaid";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { DiagramError } from "../../diagram/errors.ts";
import { warning } from "../../warnings.ts";
import { BODY_FACES, fontStylesheet } from "../../fonts/embed.ts";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { RenderMermaidOptions } from "../../diagram/renderer.ts";
import { diagramTheme } from "../../diagram/theme.ts";
import { inIsolatedPage } from "./isolated-page.ts";
import { LOCKED_SETTINGS, locksOf, mermaidConfig } from "./mermaid-config.ts";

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

interface C4Argument {
  name?: string;
  value?: string;
}

/** A part of the parsed diagram, as Mermaid hands it to a plugin. A C4 one has a list of `args`,
 * a statement about a participant of a sequence diagram its `menu`. */
type AstNode = Parameters<NonNullable<ExtensionPlugin["postParse"]>>[0] & {
  menu?: { links?: unknown };
  macro?: string;
  args?: C4Argument | readonly C4Argument[];
};

/**
 * What the page answers: the SVG and whether the diagram lost links, or that it names an image
 * address Mermaid took out, or Mermaid's error. Untrusted, like the source.
 */
type Answer =
  | { svg: string; linksDropped: boolean }
  | { refused: true }
  | {
      failed: { code?: string | undefined; limit?: string | undefined; line?: number | undefined };
    };

/** The page's globals: Mermaid, and what our plugin saw of the diagram that is drawn. */
interface DrawingPage {
  mermaid: typeof import("mermaid").default;
  /** Whether the diagram holds a link Mermaid leaves out, the texts in it, and its image. */
  seen: { link: boolean; texts: string[]; svg: string };
}

/**
 * Runs in the page, once before drawInPage: gives Mermaid our plugin. `locks` is its start.
 * @internal exported for its tests
 */
// Stryker disable all: runs in the page (stryker.config.js)
export async function prepareInPage(locks: ReturnType<typeof locksOf>): Promise<void> {
  const page = globalThis as unknown as DrawingPage;
  // The place of `link` among the arguments of a C4 statement, which its macro sets: Mermaid's
  // tables in @mermaid-js/diagram-c4, dist/parser/slots.js
  const c4Link = ({ type, macro = "" }: AstNode): number | undefined => {
    if (type === "Relation") return macro === "RelIndex" ? 8 : 7;
    if (type === "Boundary") return macro === "Boundary" ? 4 : macro.endsWith("_Boundary") ? 3 : 6;
    if (type === "Element") return /^(Container|Component)/.test(macro) ? 6 : 5;
    return undefined;
  };
  const design: ExtensionPlugin = {
    ...locks,
    // Mermaid leaves out some links without a word: a `click` on a subgraph or one that calls a
    // script, the menu of a sequence diagram's participant and the `$link` of a C4 element
    postParse(ast) {
      const linked = (node: AstNode): boolean =>
        node.type === "Click" ||
        node.menu?.links !== undefined ||
        [node.args]
          .flat()
          .some(
            (arg, at) =>
              (arg?.name ?? (at === c4Link(node) && arg?.value ? "link" : "")) === "link",
          ) ||
        (node.children ?? []).some(linked);
      // called again for each diagram inside the diagram
      page.seen.link ||= linked(ast);
      // each text of the diagram, for the links in it; an id is a copy of one, written differently
      JSON.stringify(ast, (key, value: unknown) => {
        if (typeof value === "string" && key !== "id") page.seen.texts.push(value);
        return value;
      });
      return ast;
    },
    // a gantt chart's line at today's date draws the same chart differently each day; it stays
    // only where the diagram asks for it, with the style of a `todayMarker` statement
    postLayout(laidOut) {
      if (laidOut.kind !== "custom" || laidOut.diagram !== "gantt") return laidOut;
      const layout = laidOut.layout as { today?: { style?: string } };
      if (layout.today === undefined || layout.today.style !== undefined) return laidOut;
      return { ...laidOut, layout: { ...layout, today: undefined } };
    },
    postRender(tree) {
      // what scripts and screen readers find an element by, which an image has no use for; some
      // quote the source, addresses included
      for (const node of tree.find(() => true)) {
        for (const name of ["data-id", "data-ast", "aria-label"] as const) {
          tree.setAttr(node, name, undefined);
        }
        // paper holds still: an animated edge prints as its line
        if (/^animate/.test(tree.tag(node) ?? "")) tree.remove(node);
      }
    },
  };
  await page.mermaid.registerPlugins([design]);
}
// Stryker restore all

/**
 * Runs in the page: draws one diagram. Exported for the tests only.
 *
 * It starts with a task of the page's own: code that runs within the call from Playwright, and in
 * the microtasks right after it, may use eval whatever the page's policy says, because Chromium's
 * debugging protocol allows it there. Measured: eval runs there, and is blocked after a timer.
 * @internal exported for its tests
 */
// Stryker disable all: runs in the page (stryker.config.js)
export async function drawInPage(input: {
  source: string;
  config: InitializeConfig;
}): Promise<Answer> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  const page = globalThis as unknown as DrawingPage;
  const { mermaid } = page;
  const seen = { link: false, texts: [] as string[], svg: "" };
  page.seen = seen;
  try {
    mermaid.initialize(input.config);
    const { svg, warnings } = await mermaid.render("diagram", input.source);
    const refusals = warnings.filter(({ code }) => code === "URL_REFUSED");
    // the message's start is all that tells a link's address from an image's
    if (refusals.some(({ message }) => !message.startsWith("The link "))) return { refused: true };
    // a link to a relative address, which Mermaid writes around a part of a label or around an element
    const plain = svg
      .replace(/<a [^>]*>(?:<title>[^<]*<\/title>)?(<tspan.*?)<\/a>/gs, "<tspan>$1</tspan>")
      .replace(/<(\/?)a(?: [^>]*)?>/g, "<$1g>");
    seen.svg = plain;
    return { svg: plain, linksDropped: seen.link || refusals.length > 0 || plain !== svg };
  } catch (error) {
    // the message quotes the source, so it stays here
    const { code, limit, line } = error as Partial<MermaidError>;
    return { failed: { code, limit, line } };
  }
}
// Stryker restore all

/**
 * Runs in the page after drawInPage: whether the image prints the text of a link without its
 * address. Mermaid drops a link to a relative address so, without a word, where it cleans a text as
 * HTML: in a quadrant chart, an xychart, a gantt chart, a wardley map and others. A link that prints
 * as written, or whose text does not print, is no such link. This compares texts, so it is a best
 * guess: it also warns when the text of a link that does not print stands elsewhere in the image.
 */
// Stryker disable all: runs in the page (stryker.config.js)
function losesLinkInPage(source: string): boolean {
  const { seen } = globalThis as unknown as DrawingPage;
  // a document of its own, which loads and runs nothing
  const image = new DOMParser().parseFromString(seen.svg, "text/html");
  // an image shows none of these
  for (const hidden of image.querySelectorAll("style, title, desc")) hidden.remove();
  const decoder = image.createElement("textarea");
  const decoded = (text: string) => {
    decoder.innerHTML = text;
    return decoder.value;
  };
  // without what differs between a source and its print: line breaks, formatting, escapes, the ~ of a
  // generic type, which prints as < and >
  const bare = (text: string) => text.replace(/[\s*_~`<>\\]/g, "");
  const untagged = (text: string) => text.replace(/<[^<>]*>/g, "");
  const printed = bare(decoded(image.body.textContent));
  // an <a>, with quoted values that may hold a >: its href, then its text up to its end. One that
  // never ends matches with an empty end, so the text is read once
  const tag =
    /<a\s(?:[^<>"']|"[^"]*"|'[^']*')*?(href\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+(?=[\s>])))(?:[^<>"']|"[^"]*"|'[^']*')*>(.*?)(<\/a|$)/gis;
  // a Markdown link: its text, which may hold brackets, then its address
  const markdown = /\[((?:[^[\]]|\[[^[\]]*\])*)(\]\(\s*<?[^\s"'<>)]+)/g;
  // a title in the front matter is in no parsed text; comments may stand before it
  const frontMatter =
    /^(?:\s*%%[^\n]*\n)*\s*---\n.*?\n[^\S\n]*---/s.exec(source.replace(/\r\n?/g, "\n"))?.[0] ?? "";
  const title = /^[ \t]*["']?title["']?[ \t]*:.*(?:\n[ \t]+.*)*/m.exec(frontMatter)?.[0] ?? "";
  return [...seen.texts, title].map(decoded).some((text) => {
    const links = [
      ...[...text.matchAll(tag)]
        .filter(([, , , end]) => end !== "")
        .map(([, address = "", label = ""]) => ({ address, label })),
      ...[...text.matchAll(markdown)].map(([, label = "", address = ""]) => ({ address, label })),
    ];
    return links.some(({ address, label }) => {
      const words = bare(untagged(label));
      return words !== "" && printed.includes(words) && !printed.includes(bare(address));
    });
  });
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

/** The field `name` of a value from the page, which is untrusted. */
function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

/** The DiagramError of Mermaid's error, as the page answered it. */
function failure(failed: unknown, limits: DiagramLimits): DiagramError {
  const code = field(failed, "code");
  if (code === "LIMIT") {
    const limit = field(failed, "limit");
    if (limit === "maxEdges") {
      return new DiagramError("diagram-too-many-edges", { limit: limits.edges });
    }
    if (limit === "maxOutputLength") {
      return new DiagramError("diagram-output-too-large", { limit: limits.outputBytes });
    }
    // Mermaid's own limits, such as the depth of nesting, which no setting raises
    return new DiagramError("diagram-content");
  }
  const line = field(failed, "line");
  // only these name a place in the source: others say line 1
  const placed = code === "SYNTAX" || code === "SEMANTIC";
  return new DiagramError(
    "diagram-syntax",
    placed && Number.isSafeInteger(line) ? { line: line as number } : {},
  );
}

/**
 * The SVG of the page's answer, or its error. The answer is read as untrusted: a diagram that got
 * script to run in the page could have changed what the page returns.
 */
function svgOf(answer: unknown, limits: DiagramLimits): string {
  const svg = field(answer, "svg");
  if (typeof svg === "string") return svg;
  if (field(answer, "refused") === true) throw new DiagramError("diagram-content");
  throw failure(field(answer, "failed"), limits);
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
 * one; `signal` ends the job, and `warn` takes the warning that it lost links.
 */
export async function drawMermaid(
  browser: Browser,
  source: string,
  limits: DiagramLimits,
  { signal, theme = diagramTheme(), warn }: RenderMermaidOptions = {},
): Promise<string> {
  // both come from the page, so both are untrusted
  const drawn: { answer: unknown; losesLink: unknown } = await withDrawingPage(
    browser,
    limits.timeMs,
    async (page) => {
      await page.evaluate(prepareInPage, locksOf(LOCKED_SETTINGS));
      const config = mermaidConfig(limits, theme);
      const answer = await page.evaluate(drawInPage, { source, config });
      // a failed drawing keeps its own error, and a known loss needs no second look
      const open = typeof field(answer, "svg") === "string" && !field(answer, "linksDropped");
      return { answer, losesLink: open && (await page.evaluate(losesLinkInPage, source)) };
    },
    signal,
  );
  const svg = svgOf(drawn.answer, limits);
  if (field(drawn.answer, "linksDropped") === true || drawn.losesLink === true) {
    const message =
      "The diagram prints without its links, which an image does not have. The text of a link stays.";
    warn?.(warning("diagram-content-dropped", message, "/content"));
  }
  return svg;
}
