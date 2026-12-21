// The examples on the start page (docs/reference/mcp.md#the-start-page): `/examples/<name>.pdf`
// prints one, and `/examples/<name>.json` is the request it prints, with its data. Only a server
// without sign-in offers them, and only with its start page. A caller chooses a name and nothing
// else. A link is a GET, and a page of another site can make a browser send one without an Origin.
// So a browser that says the request comes from another site is refused, and each PDF is printed
// once and kept: whoever asks, and however often, an example costs the server one render.
import type { IncomingMessage } from "node:http";
import { buildSchemas, EXAMPLES, exampleRequest, type RenderRequest } from "../engine/index.ts";
import { json, pdf } from "./answer.ts";
import { busyProblem, PDF_ANSWER, problem } from "./openapi-answers.ts";
import { HttpProblem } from "./problem.ts";
import { render, type Rendered, type Renderer } from "./render.ts";
import type { Route } from "./routes.ts";
import { TIMEOUT_HINTS, timedOut } from "./timeouts.ts";
import { warningCodes } from "./warnings.ts";

/** The path the examples are served under. */
export const EXAMPLES_PATH = "/examples/";

/** The files of the examples a server offers: their requests, and their PDFs once printed. */
export class Examples {
  readonly #renderer: Renderer;
  readonly #requests: ReadonlyMap<string, RenderRequest>;
  readonly #printed = new Map<string, Promise<Rendered>>();

  constructor(renderer: Renderer) {
    this.#renderer = renderer;
    // an editor finds the schema where this installation names it
    const $schema = buildSchemas(renderer.settings.branding.schemaBaseUrl)["request-1.json"].$id;
    this.#requests = new Map(
      EXAMPLES.map((example) => [example.name, { ...exampleRequest(example), $schema }]),
    );
  }

  request(name: string): RenderRequest | undefined {
    return this.#requests.get(name);
  }

  /**
   * The PDF of `request`, the example `name`: printed in the turn of the first `caller`, and the
   * same one for all who ask from then on. A render that fails is forgotten, so the next caller
   * starts a new one.
   */
  print(name: string, request: RenderRequest, caller: string): Promise<Rendered> {
    const known = this.#printed.get(name);
    if (known !== undefined) return known;
    // it runs to its end when its caller leaves: others may wait for it, and the next one will ask
    const { signal } = new AbortController();
    const printing = render({ request, contents: new Map() }, this.#renderer, signal, caller);
    this.#printed.set(name, printing);
    printing.catch(() => this.#printed.delete(name));
    return printing;
  }
}

/** Refuses a request a page of another site makes a browser send; a program sends no such header. */
function refuseOtherSites({ headers }: IncomingMessage): void {
  const site = headers["sec-fetch-site"];
  if (site === undefined || site === "same-origin" || site === "none") return;
  throw new HttpProblem({
    code: "origin-refused",
    detail: "The server gives no example to a page of another site.",
    hint: "Open the server's start page and choose the example there.",
  });
}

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
        json(response, 200, request, { indent: 2 });
        return;
      }
      const caller = routes.callerOf(message.socket.remoteAddress, said);
      const rendered = await examples.print(name, request, caller).catch((error: unknown) => {
        throw timedOut(error, routes.settings.branding, TIMEOUT_HINTS.example);
      });
      said.warnings = warningCodes(rendered.warnings);
      pdf(response, rendered, { "content-disposition": `inline; filename="${id}"` });
    },
  },
});

/** The route as the OpenAPI document (openapi.ts) lists it, where the examples are offered. */
export const EXAMPLE_PATHS = {
  "/examples/{file}": {
    get: {
      operationId: "example",
      summary:
        "An example of the start page: `<name>.json` is its render request, `<name>.pdf` the PDF it prints.",
      parameters: [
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
      responses: {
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
    },
  },
};
