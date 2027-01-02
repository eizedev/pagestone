// The examples on the start page (docs/reference/mcp.md#the-start-page): `/examples/<name>.pdf`
// prints one, and `/examples/<name>.json` is the request it prints, with its data. Only a server
// without sign-in offers them, only with its start page, and not with `server.examples` off. A
// caller chooses a name and nothing else. A link is a GET, and a page of another site can make a
// browser send one without an Origin. So a browser that says the request comes from another site,
// or that it only fetches ahead, is refused. Each PDF is printed once and kept, and a failed render for a
// minute: whoever asks, and however often, an example costs the server at most a render a minute, and
// one more after each change of the operator's files.
import type { IncomingMessage } from "node:http";
import { EXAMPLES, exampleRequest, type RenderRequest, type Settings } from "../engine/index.ts";
import { json, pdf } from "./answer.ts";
import { operation, busyProblem, PDF_ANSWER, problem } from "./openapi-answers.ts";
import { HttpProblem } from "./problem.ts";
import { render, type Rendered, type Renderer } from "./render.ts";
import type { Route } from "./routes.ts";
import { exampleProblem, neverBegan } from "./timeouts.ts";
import { warningCodes } from "./warnings.ts";

/** The path the examples are served under. */
export const EXAMPLES_PATH = "/examples/";

/** How long a failed render of an example answers for the next ones, in milliseconds. */
const FAILURE_KEPT_MS = 60_000;

/** An example's render, and from when on another may take its place; never for one that worked. */
interface Printing {
  /** The settings it prints with, whose design, logo or template may change. */
  readonly settings: Settings;
  readonly result: Promise<Rendered>;
  againFrom: number;
}

/** The files of the examples a server offers: their requests, and their PDFs once printed. */
export class Examples {
  readonly #renderer: Renderer;
  readonly #requests: ReadonlyMap<string, RenderRequest>;
  readonly #printed = new Map<string, Printing>();

  constructor(renderer: Renderer) {
    this.#renderer = renderer;
    const { schemaBaseUrl } = renderer.settings.branding;
    this.#requests = new Map(
      EXAMPLES.map((example) => [example.name, exampleRequest(example, schemaBaseUrl)]),
    );
  }

  request(name: string): RenderRequest | undefined {
    return this.#requests.get(name);
  }

  /**
   * The PDF of `request`, the example `name`: printed in the turn of the first `caller`, and the
   * same one for all who ask from then on, until the operator's files change. A failure is kept for
   * a minute, so an example this server's limits do not let through cannot keep it busy. One that
   * never began, for want of room or of a turn in time, says nothing of the example, so the next
   * caller starts a new one.
   */
  print(name: string, request: RenderRequest, caller: string): Promise<Rendered> {
    const { settings } = this.#renderer;
    const known = this.#printed.get(name);
    if (known?.settings === settings && Date.now() < known.againFrom) return known.result;
    // it runs to its end when its caller leaves: others may wait for it, and the next one will ask
    const { signal } = new AbortController();
    const sent = { request, contents: new Map<string, Uint8Array>(), settings };
    const result = render(sent, this.#renderer, signal, caller);
    const printing: Printing = { settings, result, againFrom: Infinity };
    this.#printed.set(name, printing);
    result.catch((error: unknown) => {
      printing.againFrom = Date.now() + (neverBegan(error) ? 0 : FAILURE_KEPT_MS);
    });
    return result;
  }
}

/**
 * Refuses a request a page of another site makes a browser send; a program sends no such header.
 * What a browser fetches ahead (`Sec-Purpose`) is refused too: a page of another site can ask for
 * it, and the browser then names no site. A click after it is a request of its own.
 */
function refuseOtherSites({ headers }: IncomingMessage): void {
  const site = headers["sec-fetch-site"];
  const own = site === undefined || site === "same-origin" || site === "none";
  if (own && headers["sec-purpose"] === undefined) return;
  throw new HttpProblem({
    code: "origin-refused",
    detail: "The server gives no example to a page of another site, or ahead of a click.",
    hint: "Open the server's start page and choose the example there.",
  });
}

/** Keeps a page of another site from embedding an answer as a picture or script, or reading it. */
const OWN_PAGES = { "cross-origin-resource-policy": "same-origin" };

/** The route of the files in `examples`: `id` is the file's name. */
export const examplesRoute = (examples: Examples): Route => ({
  scope: "open",
  methods: {
    GET: async (message, response, routes, { id, said }) => {
      refuseOtherSites(message);
      const [, name = "", kind] = /^(.+)\.(pdf|json)$/.exec(id) ?? [];
      const request = examples.request(name);
      if (request === undefined) {
        throw new HttpProblem({ code: "not-found", detail: "There is no such example." });
      }
      if (kind === "json") {
        // people read it and change it
        json(response, 200, request, { indent: 2, headers: OWN_PAGES });
        return;
      }
      const caller = routes.callerOf(message.socket.remoteAddress, said);
      const rendered = await examples.print(name, request, caller).catch((error: unknown) => {
        throw exampleProblem(error, routes.settings.branding);
      });
      said.warnings = warningCodes(rendered.warnings);
      pdf(response, rendered, { ...OWN_PAGES, "content-disposition": `inline; filename="${id}"` });
    },
  },
});

/** The route as the OpenAPI document (openapi.ts) lists it, where the examples are offered. */
export const EXAMPLE_PATHS = {
  "/examples/{file}": {
    get: operation(
      "example",
      "An example of the start page: `<name>.json` is its render request, `<name>.pdf` the PDF it prints.",
      [
        {
          name: "file",
          in: "path",
          required: true,
          schema: {
            type: "string",
            enum: EXAMPLES.flatMap(({ name }) => [`${name}.pdf`, `${name}.json`]),
          },
        },
      ],
      {
        "200": {
          description: "The PDF, or the request with its data.",
          headers: PDF_ANSWER.headers,
          content: { ...PDF_ANSWER.content, "application/json": { schema: { type: "object" } } },
        },
        "404": problem("There is no example of this name: not-found."),
        "422": problem("The example cannot be rendered with this server's settings."),
        "429": busyProblem(
          "No room in the wait list, or the PDF could not finish within limits.jobTimeoutMs: server-busy, with Retry-After.",
        ),
        "500": problem("An unexpected error: internal-error."),
        "503": problem("The print engine failed on its own; try again later."),
      },
    ),
  },
};
