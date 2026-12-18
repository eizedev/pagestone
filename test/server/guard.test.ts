// The Host and Origin checks on every route but the health probes (#326,
// docs/reference/rest-api.md#host-and-origin): a page whose name resolves to the server, or that
// posts to it from its own origin, is refused before the sign-in and the body.
import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, test } from "node:test";
import { invoice, started, type Started } from "./helpers.ts";

let running: Started;
before(async () => {
  running = await started({
    PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example.com/pdf",
    // an address in a long form, and one that means all addresses, which lets nothing through
    PAGESTONE_SERVER_ALLOWED_HOSTS: "pagestone, 2001:DB8:0:0:0:0:0:1, 0.0.0.0",
  });
});
after(() => running.server.close());

/** Sends `method path` with `headers` as they are, Host included, and answers status and code. */
function sent(
  method: string,
  path: string,
  headers: Record<string, string>,
  body = "",
): Promise<[number, string | undefined]> {
  return new Promise((resolve, reject) => {
    const outgoing = request(new URL(path, running.server.url), { method, headers });
    outgoing.on("response", (answer) => {
      let text = "";
      answer.setEncoding("utf8");
      answer.on("data", (chunk: string) => (text += chunk));
      answer.on("end", () => {
        const code = answer.headers["content-type"]?.includes("problem+json")
          ? (JSON.parse(text) as { code: string }).code
          : undefined;
        resolve([answer.statusCode ?? 0, code]);
      });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

const JSON_TYPE = { "content-type": "application/json" };

test("a foreign Host is refused on every route, before the body is read", async () => {
  const foreign = { ...JSON_TYPE, host: "attacker.example" };
  // a body that is no JSON would be 400: the 403 comes first
  assert.deepEqual(await sent("POST", "/v1/render", foreign, "{"), [403, "host-refused"]);
  assert.deepEqual(await sent("GET", "/", { host: "attacker.example:8080" }), [
    403,
    "host-refused",
  ]);
  assert.deepEqual(await sent("GET", "/", { host: "0.0.0.0:8080" }), [403, "host-refused"]);
  assert.deepEqual(await sent("GET", "/v1/openapi.json", { host: "attacker.example" }), [
    403,
    "host-refused",
  ]);
});

test("a loopback name, the host of server.publicUrl and those of server.allowedHosts pass", async () => {
  const body = JSON.stringify(invoice());
  const hosts = [
    "localhost",
    "127.0.0.1:9",
    "reports.example.com",
    "PAGESTONE:8080",
    "[2001:db8::1]:8080",
  ];
  for (const host of hosts) {
    const [status] = await sent("POST", "/v1/validate", { ...JSON_TYPE, host }, body);
    assert.equal(status, 200, host);
  }
});

test("a browser's page load and link, which send no Origin, pass", async () => {
  for (const path of ["/", "/v1/openapi.json"]) {
    const [status] = await sent("GET", path, { host: "localhost:8080" });
    assert.equal(status, 200, path);
  }
});

test("an Origin is refused, also the server's own", async () => {
  const body = JSON.stringify(invoice());
  for (const origin of ["https://attacker.example", "https://reports.example.com", "null"]) {
    assert.deepEqual(
      await sent("POST", "/v1/render", { ...JSON_TYPE, host: "localhost", origin }, body),
      [403, "origin-refused"],
      origin,
    );
  }
});

test("the health probes answer whatever Host names the server", async () => {
  for (const path of ["/healthz", "/readyz"]) {
    const [status] = await sent("GET", path, {
      host: "10.1.2.3:8080",
      origin: "https://x.example",
    });
    assert.equal(status, 200, path);
  }
});
