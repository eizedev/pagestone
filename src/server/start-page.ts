// The start page at `/` (docs/reference/mcp.md#the-start-page): what the service is, the examples
// to print with a click where the server offers them (examples.ts), its MCP
// endpoint with a client's configuration, and links to the OpenAPI document and the docs, with the
// docs' llms.txt, when the server serves them. It names the operator's name, never a version. Of the
// installation it tells a visitor only which ways of sign-in it has, since they need the right
// configuration: never an issuer or the name of a token. A fixed page without a script, under a CSP
// that allows its own style alone; server.startPage off answers 404 instead.
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { docsLink, EXAMPLES, markup, type Html } from "../engine/index.ts";
import { COMMON_HEADERS, send } from "./answer.ts";
import { baseOf, MCP_PATH, publicPathOf } from "./auth/resource.ts";
import { EXAMPLES_PATH } from "./examples.ts";
import type { Route, Routes } from "./routes.ts";

/** The page's one style over the browser's own: on a narrow window no name, address or line widens it. */
const STYLE = markup`<style>body { overflow-wrap: anywhere } pre { overflow-x: auto }</style>`;

/** The hash of what STYLE holds between its tags, which the CSP allows. */
const STYLE_HASH = createHash("sha256")
  .update(STYLE.text.replace(/<\/?style>/g, ""))
  .digest("base64");

/** The CSP of the page: it loads nothing, runs nothing and has no style but STYLE. */
const CSP = `default-src 'none'; style-src 'sha256-${STYLE_HASH}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/**
 * The configuration of an MCP client for `endpoint`, once for each way its owner signs in: through
 * the provider, which the client finds in the resource's metadata, and with a static token in the
 * Authorization header. A server with both shows both. The server does not know which of the
 * provider's scopes a client asks for, so the page sends the visitor to the operator for them.
 */
function clientConfigs(endpoint: string, { settings, signIn }: Routes): Html {
  const config = (headers?: Readonly<Record<string, string>>) => {
    const server = { type: "http", url: endpoint, ...(headers && { headers }) };
    const file = { mcpServers: { [settings.branding.name]: server } };
    return markup`<pre>${JSON.stringify(file, null, 2)}</pre>`;
  };
  if (signIn === undefined) return config();
  const withToken = config({ Authorization: "Bearer <token>" });
  if (signIn.issuers === undefined) return withToken;
  const setup = docsLink(settings.branding, "reference/mcp/#signing-in-from-an-mcp-client");
  const more = setup === undefined ? markup`` : markup` <a href="${setup}">How it is set up</a>`;
  const provider = markup`${config()}
<p>Your MCP client signs you in with this service's sign-in provider, so you need no token. To start the sign-in in Claude Code, run <code>/mcp</code>.</p>
<p>If your client reports that it cannot register with the provider, or you sign in and still get <code>insufficient-scope</code>, ask the people who run this service for a client ID, a port and the scopes to ask the provider for. Then add this line above the <code>"url"</code> line: <code>"oauth": { "clientId": "&lt;client ID&gt;", "callbackPort": &lt;port&gt;, "scopes": "&lt;scopes&gt;" },</code>${more}</p>`;
  if (signIn.keys.length === 0) return provider;
  return markup`${provider}
<p>If your client cannot sign in this way, ask the people who run this service for an API token and use this:</p>
${withToken}`;
}

/**
 * The examples, each with a link that prints it and one to its request, and the way to print the
 * first from a terminal. `path` goes before the links, `base` is the server's full address.
 */
function examplesPart(path: string, base: string): Html {
  const files = `${path}${EXAMPLES_PATH}`;
  const items = EXAMPLES.map(
    ({ name, text }) =>
      markup`<li><a href="${files}${name}.pdf">${name}.pdf</a>: ${text} (<a href="${files}${name}.json">its request</a>)</li>`,
  );
  const [{ name }] = EXAMPLES;
  return markup`<h2>Try it</h2>
<p>Open an example, and this server prints it. The first time takes a few seconds.</p>
<ul>${items}</ul>
<p>To print one of your own, save the request of an example:</p>
<pre>curl --fail -o ${name}.json '${base}${EXAMPLES_PATH}${name}.json'</pre>
<p>Change it, then send it. The key figures and texts are written into the request and do not follow the data, so change them too:</p>
<pre>curl --fail-with-body -H "Content-Type: application/json" -d @${name}.json -o ${name}.pdf '${base}/v1/render'</pre>
<p>If <code>curl</code> reports an error, <code>${name}.pdf</code> holds the server's message instead: what is wrong and what to do.</p>`;
}

/** The page for a visitor of `routes`' server who reached it at `message`'s address. */
function pageOf(message: IncomingMessage, routes: Routes): string {
  const { name } = routes.settings.branding;
  const base = baseOf(message, routes.settings.server);
  const endpoint = `${base}${MCP_PATH}`;
  // the links keep the visitor's scheme and host, under the path a proxy serves the server at
  const path = publicPathOf(routes.settings.server);
  const examples = routes.examples === undefined ? markup`` : examplesPart(path, base);
  const docs =
    routes.docs === undefined ? markup`` : markup`<li><a href="${path}/docs/">The docs</a></li>`;
  // the full address, as for the endpoint: an assistant is given it to read
  const llms =
    routes.docs === undefined
      ? markup``
      : markup`<p>Its docs for an assistant: <code>${base}/docs/llms.txt</code></p>`;
  return markup`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark"><title>${name}</title>${STYLE}</head>
<body><h1>${name}</h1>
<p>This service renders reports to PDF from a render request: a report and its data, in the look of a template.</p>
${examples}
<h2>For an AI assistant</h2>
<p>Its MCP endpoint is <code>${endpoint}</code>. A client's configuration, here as Claude Code reads it:</p>
${clientConfigs(endpoint, routes)}${llms}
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
      send(response, page);
    },
  },
};
