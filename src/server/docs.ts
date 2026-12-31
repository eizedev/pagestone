// The docs that come with the container image, served under /docs/ (#38): the site of
// pagestone.dev, built in the image build from the same commit, with the same file names. The
// server reads the list of its files once at the start and serves only those, so no path a caller
// sends can reach another file. Every answer carries a content security policy that allows only
// the server's own origin, with the site's inline scripts by their hashes: a page that would load
// anything from another host fails in the browser, and the image's check in CI notices
// (.github/workflows/image-check.yml). Like the schemas, the docs need no sign-in: they are the
// docs of the software, not data of the installation. The npm package holds no site, so an
// installation from npm serves none.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocsSettings } from "../engine/index.ts";
import { COMMON_HEADERS, send } from "./answer.ts";
import { inPath, operation, problem } from "./openapi-answers.ts";
import { publicPathOf } from "./auth/resource.ts";
import { HttpProblem } from "./problem.ts";
import type { Route } from "./routes.ts";

/** The path the docs are served under. */
const DOCS_PATH = "/docs/";

/** Where the image puts the site: `site/` beside the package's `dist/`. */
export const DOCS_DIR = fileURLToPath(new URL("../../site/", import.meta.url));

/** The site to serve: each file by its path under DOCS_PATH, and the policy of every answer. */
export interface DocsSite {
  readonly files: ReadonlyMap<string, string>;
  readonly policy: string;
}

/** The media type of each kind of file the site holds; another kind is sent as bytes. */
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  // the Markdown file next to each page, for agents, and llms.txt links them
  ".md": "text/markdown; charset=utf-8",
  // the examples, each with its finished PDF
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/**
 * A script written into a page, without a `src`: the theme's own, such as its colour scheme. One
 * whose end tag is missing or cut off matches up to the end of the page with an empty second group,
 * so the page is read once.
 */
const INLINE_SCRIPT = /<script>([\s\S]*?)(?:<\/script[^>]*(>?)|$)/gi;

/**
 * The policy of the site: its own origin only. The theme draws its icons from `data:` images in
 * its stylesheets, and runs the inline scripts of `pages` by their hashes. Its search builds its
 * stylesheet in the browser, which no hash of the files can name, so inline styles are allowed:
 * a style runs no code, and no page holds text a caller sent.
 */
function policyOf(pages: readonly string[]): string {
  const hashes = new Set<string>();
  for (const page of pages) {
    for (const [, script = "", end] of page.matchAll(INLINE_SCRIPT)) {
      if (end !== ">") continue; // a browser runs no script that never ends
      hashes.add(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
    }
  }
  return [
    "default-src 'self'",
    `script-src 'self' ${[...hashes].sort().join(" ")}`.trimEnd(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * The site in `dir`, or undefined when it has none, as in an installation from npm. Only regular
 * files count: a link could point outside the folder.
 */
export async function readDocsSite(dir: string): Promise<DocsSite | undefined> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(
    (error: unknown) => {
      // no folder, or a file in its place: no site
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        return undefined;
      }
      throw error;
    },
  );
  const files = new Map<string, string>();
  for (const entry of entries ?? []) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(dir, path).split(sep).join("/"), path);
  }
  if (!files.has("index.html")) return undefined;
  const pages = [...files].filter(([name]) => name.endsWith(".html"));
  const texts = await Promise.all(pages.map(([, path]) => readFile(path, "utf8")));
  return { files, policy: policyOf(texts) };
}

/**
 * Whether the operator wants the docs served: `auto` serves them while the name is Pagestone's,
 * since the pages name it throughout, and not under another name `branding.name` gives (decision
 * on #38).
 */
export function docsWanted(settings: DocsSettings, renamed: boolean): boolean {
  return settings.serve === "on" || (settings.serve === "auto" && !renamed);
}

/** The path of a file under DOCS_PATH, or undefined for one a caller wrote that cannot be one. */
function decoded(rest: string): string | undefined {
  try {
    return decodeURIComponent(rest);
  } catch {
    return undefined;
  }
}

/** Answers with a redirect to `location`, the same path with a slash, as the site's links need. */
function redirect(response: ServerResponse, location: string): void {
  response.writeHead(308, { ...COMMON_HEADERS, location, "content-length": 0 });
  response.end();
}

/**
 * Answers the request for `after`, the part of the path after `/docs`, from `site`: a folder by
 * its `index.html`, a folder without its slash by a redirect, and anything else with 404. `prefix`
 * is the path a proxy serves the server under (publicPathOf), put in front of the redirects.
 */
async function answerDocs(
  response: ServerResponse,
  site: DocsSite,
  after: string,
  prefix: string,
): Promise<void> {
  if (after === "") {
    redirect(response, `${prefix}${DOCS_PATH}`);
    return;
  }
  const rest = after.slice(1);
  const name = decoded(rest);
  if (name === undefined || name.startsWith("/")) throw noSuchPage();
  const file = name === "" || name.endsWith("/") ? `${name}index.html` : name;
  const path = site.files.get(file);
  if (path === undefined) {
    if (site.files.has(`${name}/index.html`)) {
      redirect(response, `${prefix}${DOCS_PATH}${rest}/`);
      return;
    }
    throw noSuchPage();
  }
  // a file gone since the start, which an operator should not do to the image, is no page
  const body = await readFile(path).catch((error: unknown) => {
    throw (error as NodeJS.ErrnoException).code === "ENOENT" ? noSuchPage() : error;
  });
  response.writeHead(200, {
    ...COMMON_HEADERS,
    "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    "content-length": body.byteLength,
    "content-security-policy": site.policy,
  });
  send(response, body);
}

/** The answer to a path the site has no file for. */
const noSuchPage = () => new HttpProblem({ code: "not-found", detail: "There is no such page." });

/** The answer 308: the same path with a slash, in `Location`. No body. */
const WITH_SLASH = {
  description:
    "The same path with a slash, as the pages' relative links need, after the path of server.publicUrl: in Location.",
  headers: { location: { schema: { type: "string" } } },
};

/** The routes of the docs as the OpenAPI document (openapi.ts) lists them, where they are served. */
export const DOCS_PATHS = {
  "/docs": {
    get: operation("docsHome", "The docs: a redirect to /docs/.", [], { "308": WITH_SLASH }),
  },
  "/docs/{page}": {
    get: operation(
      "docs",
      "A page or file of the docs, by its path on the docs site; the path may hold slashes, and a folder answers with its index.html.",
      [inPath("page")],
      {
        "200": {
          description:
            "The page or file, with a content security policy of the server's own origin.",
          content: { "*/*": { schema: { type: "string", format: "binary" } } },
        },
        "308": WITH_SLASH,
        "404": problem("The docs have no such page: not-found."),
      },
    ),
  },
};

/** The route of the docs in `site`, open to everyone: `id` is the part of the path after `/docs`. */
export const docsRoute = (site: DocsSite): Route => ({
  // the docs of the software, not data of the installation (decision on #38)
  scope: "open",
  methods: {
    GET: (_message, response, routes, { id }) =>
      answerDocs(response, site, id, publicPathOf(routes.settings.server)),
  },
});
