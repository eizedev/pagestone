// The start page at `/`: the service, its MCP endpoint and its links, under the operator's name,
// without a version or a script, and with the client's configuration for each way of sign-in; a
// Host that is more than a name and a port names nothing; server.startPage off answers 404, and a
// browser on /mcp gets what any GET gets there.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { dirname, join } from "node:path";
import { after, before, suite, test } from "node:test";
import { newToken, packageVersion, tokenHash } from "../../src/engine/index.ts";
import { docsSite, started } from "./helpers.ts";
import { startIssuer, type LocalIssuer } from "./auth/issuer.ts";

/** The header of a static token as the page shows it, escaped. */
const TOKEN_HEADER = "&quot;Authorization&quot;: &quot;Bearer &lt;token&gt;&quot;";

/** The start page of a server whose configuration file holds `auth` and `branding`, and its client configurations. */
async function pageWith(
  auth: object,
  branding: object = {},
): Promise<{ page: string; configs: string[] }> {
  const config = join(mkdtempSync(join(tmpdir(), "pagestone-start-")), "auth.json");
  writeFileSync(config, JSON.stringify({ auth, branding }));
  try {
    const running = await started({ PAGESTONE_CONFIG: config });
    try {
      const page = await (await fetch(new URL("/", running.server.url))).text();
      const configs = [...page.matchAll(/<pre>(.*?)<\/pre>/gs)].map(([, text = ""]) => text);
      return { page, configs };
    } finally {
      await running.server.close();
    }
  } finally {
    rmSync(dirname(config), { recursive: true, force: true });
  }
}

/** A static token's entry. */
const tokenEntry = () => ({
  name: "x",
  sha256: tokenHash(newToken()).toString("base64url"),
  scopes: ["render"],
});

test("names the service, its MCP endpoint and its links, and nothing that runs", async () => {
  const site = docsSite();
  const running = await started({}, undefined, site);
  try {
    const answer = await fetch(new URL("/", running.server.url));
    assert.equal(answer.status, 200);
    const page = await answer.text();
    assert.match(page, /<h1>Pagestone<\/h1>/);
    assert.ok(page.includes(`${new URL("/mcp", running.server.url).href}</code>`), page);
    assert.match(page, /href="\/v1\/openapi.json"/);
    assert.match(page, /href="\/docs\/"/);
    assert.ok(page.includes(`${new URL("/docs/llms.txt", running.server.url).href}</code>`), page);
    assert.doesNotMatch(page, /<script/i);
    assert.doesNotMatch(page, /Authorization/, "no token header without sign-in");
    assert.ok(!page.includes(packageVersion()));
    assert.match(String(answer.headers.get("content-security-policy")), /^default-src 'none'; /);
  } finally {
    await running.server.close();
    rmSync(dirname(site), { recursive: true, force: true });
  }
});

test("shows where the token goes on a server with static tokens alone", async () => {
  const { page, configs } = await pageWith({ tokens: [tokenEntry()] });
  assert.equal(configs.length, 1);
  assert.ok(configs[0]?.includes(TOKEN_HEADER), page);
  assert.doesNotMatch(page, /sign-in provider/);
});

suite("on a server with an OpenID Connect issuer", () => {
  let issuer: LocalIssuer;
  before(async () => {
    issuer = await startIssuer("start-page");
  });
  after(() => issuer.close());
  /** The auth settings with the issuer, and `more`. */
  const auth = (more: object = {}) => ({
    issuers: [
      { issuer: issuer.issuer, audience: "x", scopes: { claim: "groups", map: { a: ["render"] } } },
    ],
    allowInsecureIssuers: true,
    ...more,
  });

  for (const [title, more] of [
    ["asks for no token, and says that the client signs in through the provider", {}],
    ["asks for no token either while its list of static tokens is empty", { tokens: [] }],
  ] as const)
    test(title, async () => {
      const { page, configs } = await pageWith(auth(more));
      assert.equal(configs.length, 1);
      assert.match(
        page,
        /ask the people who run this service for a client ID, a port and the scopes/,
      );
      assert.ok(page.includes('"callbackPort"'), page);
      assert.match(page, /signs you in with this service's sign-in provider/);
      assert.doesNotMatch(page, /Authorization/);
      assert.ok(!page.includes(issuer.issuer), "the page does not name the issuer");
    });

  test("asks for the provider's scopes, and links their setup unless docs links are off", async () => {
    const setup = "reference/mcp/#signing-in-from-an-mcp-client";
    const { page } = await pageWith(auth());
    assert.ok(page.includes('"scopes": "&lt;scopes&gt;"'), page);
    assert.ok(page.includes(`href="https://pagestone.dev/${setup}"`), page);
    const own = await pageWith(auth(), { docsUrl: "https://reports.example/docs/" });
    assert.ok(own.page.includes(`href="https://reports.example/docs/${setup}"`), own.page);
    const none = await pageWith(auth(), { docsUrl: "none" });
    assert.ok(none.page.includes('"scopes": "&lt;scopes&gt;"'), none.page);
    assert.ok(!none.page.includes(setup), none.page);
  });

  test("shows the variant with a token second when it has static tokens too", async () => {
    const { page, configs } = await pageWith(auth({ tokens: [tokenEntry()] }));
    assert.equal(configs.length, 2);
    assert.doesNotMatch(String(configs[0]), /Authorization/);
    assert.ok(configs[1]?.includes(TOKEN_HEADER), page);
    assert.match(page, /signs you in with this service's sign-in provider/);
  });
});

test("keeps a long line of the configuration inside its box, by a style its policy allows", async () => {
  const running = await started();
  try {
    const answer = await fetch(new URL("/", running.server.url));
    const style = /<style>(.*?)<\/style>/s.exec(await answer.text())?.[1] ?? "";
    assert.match(style, /pre \{ overflow-x: auto \}/);
    assert.match(style, /body \{ overflow-wrap: anywhere \}/);
    const hash = createHash("sha256").update(style).digest("base64");
    const policy = String(answer.headers.get("content-security-policy"));
    assert.ok(policy.includes(`style-src 'sha256-${hash}';`), policy);
  } finally {
    await running.server.close();
  }
});

test("shows the operator's name in place of Pagestone, and no docs link without docs", async () => {
  const running = await started({ PAGESTONE_BRANDING_NAME: "Acme <Reports>" });
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /<h1>Acme &lt;Reports&gt;<\/h1>/);
    assert.doesNotMatch(page, /pagestone/i);
    assert.doesNotMatch(page, /\/docs\//);
  } finally {
    await running.server.close();
  }
});

test("links under the path of server.publicUrl, as a proxy serves the server there", async () => {
  const site = docsSite();
  const running = await started(
    { PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example/pagestone/" },
    undefined,
    site,
  );
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /href="\/pagestone\/v1\/openapi.json"/);
    assert.match(page, /href="\/pagestone\/docs\/"/);
    assert.ok(page.includes("<code>https://reports.example/pagestone/docs/llms.txt</code>"), page);
  } finally {
    await running.server.close();
    rmSync(dirname(site), { recursive: true, force: true });
  }
});

test("never links to another host from a path of server.publicUrl that starts with two slashes", async () => {
  const running = await started({
    PAGESTONE_SERVER_PUBLIC_URL: "https://reports.example//other.example",
  });
  try {
    const page = await (await fetch(new URL("/", running.server.url))).text();
    assert.match(page, /href="\/other.example\/v1\/openapi.json"/);
  } finally {
    await running.server.close();
  }
});

test("names the loopback address for a Host with a user, a path or a quote", async () => {
  const running = await started();
  const { port } = new URL(running.server.url);
  try {
    for (const host of ["a@localhost", 'localhost/x"y', "localhost\\@attacker.example"]) {
      const page = await new Promise<string>((resolve, reject) => {
        const sent = request(new URL("/", running.server.url), { headers: { host } });
        sent.on("response", (answer) => {
          let text = "";
          answer.setEncoding("utf8");
          answer.on("data", (chunk: string) => (text += chunk));
          answer.on("end", () => {
            resolve(text);
          });
        });
        sent.on("error", reject);
        sent.end();
      });
      assert.ok(page.includes(`<code>http://localhost:${port}/mcp</code>`), host);
    }
  } finally {
    await running.server.close();
  }
});

test("answers 404 when the operator turns it off", async () => {
  const running = await started({ PAGESTONE_SERVER_START_PAGE: "off" });
  try {
    assert.equal((await fetch(new URL("/", running.server.url))).status, 404);
    const browser = await fetch(new URL("/mcp", running.server.url), {
      headers: { accept: "text/html" },
      redirect: "manual",
    });
    assert.equal(browser.status, 405);
  } finally {
    await running.server.close();
  }
});
