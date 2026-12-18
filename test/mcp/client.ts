// A real MCP client for the tests of both hosts, as a model's host connects. ERAS names the two
// protocol generations every test runs with: the 2025 one a client negotiates at initialize, and
// 2026-07-28 with its per-request envelope.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export const ERAS = { legacy: undefined, modern: { mode: { pin: "2026-07-28" } } } as const;

export type Era = keyof typeof ERAS;

/** A client of the SDK for `era`. */
export const clientOf = (era: Era) =>
  new Client(
    { name: "pagestone-test", version: "1.0.0" },
    era === "modern" ? { versionNegotiation: ERAS.modern } : {},
  );

/** What a tool call answers: its text, its structured content and whether it is an error. */
export async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string; uri?: string }[];
  return {
    text: content.map((part) => part.text ?? "").join("\n"),
    links: content.filter((part) => part.type === "resource_link"),
    data: result.structuredContent as Record<string, unknown> | undefined,
    isError: result.isError === true,
  };
}

/** A client of the MCP endpoint at `url`, with `headers` on every request, such as a token. */
export async function httpClient(url: URL, era: Era, headers: Record<string, string> = {}) {
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers } });
  const client = clientOf(era);
  await client.connect(transport);
  return client;
}
