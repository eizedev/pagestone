// The start page at `/` (docs/reference/mcp.md#the-start-page): what the service is, its MCP
// endpoint with a client's configuration, and links to the OpenAPI document and the docs, with the
// docs' llms.txt, when the server serves them. It names the operator's name, never a version, so it
// tells a visitor nothing about the installation they could not learn from the API. A fixed page
// without a script, under a CSP that allows nothing; server.startPage off answers 404 instead.
import type { IncomingMessage } from "node:http";
import { markup } from "../engine/index.ts";
import { COMMON_HEADERS } from "./answer.ts";
import { baseOf, MCP_PATH } from "./auth/resource.ts";
import type { Route, Routes } from "./routes.ts";

/** The CSP of the page: it loads nothing, runs nothing and has no style but the browser's own. */
const CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** The page for a visitor of `routes`' server who reached it at `message`'s address. */
function pageOf(message: IncomingMessage, routes: Routes): string {
  const { name } = routes.branding;
  const { publicUrl } = routes.settings.server;
  const base = baseOf(message, routes.settings.server);
  const endpoint = `${base}${MCP_PATH}`;
  // the links keep the visitor's scheme and host, under the path a proxy serves the server at
  const path = publicUrl === "" ? "" : new URL(publicUrl).pathname.replace(/\/+$/, "");
  // with sign-in, the token goes into the Authorization header: the client asks its owner for it
  const signIn =
    routes.signIn === undefined ? {} : { headers: { Authorization: "Bearer <token>" } };
  const config = JSON.stringify(
    { mcpServers: { [name]: { type: "http", url: endpoint, ...signIn } } },
    null,
    2,
  );
  const docs =
    routes.docs === undefined ? markup`` : markup`<li><a href="${path}/docs/">The docs</a></li>`;
  // the full address, as for the endpoint: an assistant is given it to read
  const llms =
    routes.docs === undefined
      ? markup``
      : markup`<p>Its docs for an assistant: <code>${base}/docs/llms.txt</code></p>`;
  return markup`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark"><title>${name}</title></head>
<body><h1>${name}</h1>
<p>This service renders reports to PDF from a render request: a report, its data and design tokens.</p>
<h2>For an AI assistant</h2>
<p>Its MCP endpoint is <code>${endpoint}</code>. A client's configuration, here as Claude Code reads it:</p>
<pre>${config}</pre>${llms}
<h2>For a program</h2>
<ul><li><a href="${path}/v1/openapi.json">The OpenAPI document</a> of its REST API</li>${docs}</ul>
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
