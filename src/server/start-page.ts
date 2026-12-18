// The start page at `/` (docs/reference/rest-api.md#the-start-page): what the service is, its MCP
// endpoint with a client's configuration, and links to the OpenAPI document and the docs when the
// server serves them. It names the operator's name, never a version, so it tells a visitor nothing
// about the installation they could not learn from the API. A fixed page without a script, under a
// CSP that allows nothing but its own style; server.startPage off answers 404 instead.
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { markup } from "../engine/index.ts";
import { COMMON_HEADERS } from "./answer.ts";
import { baseOf, MCP_PATH } from "./auth/resource.ts";
import type { Route, Routes } from "./routes.ts";

const STYLE =
  "body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem}" +
  "pre{background:#8882;padding:1rem;overflow:auto}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}a{color:#9cf}}";

/** The CSP of the page: nothing loads, and only its own style applies. */
const CSP = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/** The page for a visitor of `routes`' server who reached it at `message`'s address. */
function pageOf(message: IncomingMessage, routes: Routes): string {
  const { name } = routes.branding;
  const endpoint = `${baseOf(message, routes.settings.server)}${MCP_PATH}`;
  const config = JSON.stringify(
    { mcpServers: { [name]: { type: "http", url: endpoint } } },
    null,
    2,
  );
  const docs =
    routes.docs === undefined ? markup`` : markup`<li><a href="/docs/">The docs</a></li>`;
  return markup`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${name}</title><style>${STYLE}</style></head>
<body><h1>${name}</h1>
<p>This service renders reports to PDF from a render request: a report, its data and design tokens.</p>
<h2>For an AI assistant</h2>
<p>Its MCP endpoint is <code>${endpoint}</code>. A client's configuration, with a token where the service needs one:</p>
<pre>${config}</pre>
<h2>For a program</h2>
<ul><li><a href="/v1/openapi.json">The OpenAPI document</a> of its REST API</li>${docs}</ul>
</body></html>
`.text;
}

/** The route of the start page, open to everyone. */
export const START_ROUTE: Route = {
  scope: "open",
  methods: {
    GET: (message, response, routes) => {
      const page = pageOf(message, routes);
      response.writeHead(200, {
        ...COMMON_HEADERS,
        "content-type": "text/html; charset=utf-8",
        "content-length": Buffer.byteLength(page),
        "content-security-policy": CSP,
        "referrer-policy": "no-referrer",
      });
      response.end(page);
    },
  },
};
