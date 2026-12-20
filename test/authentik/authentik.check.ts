// Sign-in with a real Authentik (#35): run by .github/workflows/authentik.yml against the Authentik
// of compose.yaml, never by `npm test`. It creates an OAuth2 provider and application through
// Authentik's API, takes access tokens with the client credentials grant, and checks that the
// server signs in with Authentik's own tokens: this proves the format of its tokens, not only our
// reading of the standards. The print engine is the tests' fake: rendering is not what it checks.
//
//   AUTHENTIK_BOOTSTRAP_TOKEN=... node --test test/authentik/authentik.check.ts
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { decodeJwt } from "jose";
import { invoice, problemOf, started, type Started } from "../server/helpers.ts";

/** Authentik on loopback, as compose.yaml publishes it; the issuer's address uses the same host. */
const AUTHENTIK = "http://127.0.0.1:9000";
const SLUG = "pagestone";
const ISSUER = `${AUTHENTIK}/application/o/${SLUG}/`;
const CLIENT_ID = "pagestone";
const CLIENT_SECRET = randomBytes(32).toString("base64url");
const GROUP = "report-writers";

const API_TOKEN = process.env["AUTHENTIK_BOOTSTRAP_TOKEN"] ?? "";

/** Calls Authentik's API with the admin token and gives the JSON it answers. */
async function api(path: string, body?: object): Promise<Record<string, unknown>> {
  const response = await fetch(`${AUTHENTIK}/api/v3/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${API_TOKEN}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  assert.ok(response.ok, `${path} answered ${String(response.status)}: ${text.slice(0, 500)}`);
  return JSON.parse(text) as Record<string, unknown>;
}

/**
 * The `pk` of the first result of a list `path` of the API that `matches`. Authentik's worker makes
 * the default flows, scope mappings and certificate after the server answers ready, so it asks for
 * two minutes.
 */
async function first(
  path: string,
  matches: (result: Record<string, unknown>) => boolean = () => true,
): Promise<string> {
  for (let tries = 0; tries < 60; tries += 1) {
    const results = (await api(path))["results"] as ({ pk: string } & Record<string, unknown>)[];
    const found = results.find(matches);
    if (found !== undefined) return found.pk;
    await sleep(2000);
  }
  throw new Error(`${path} found nothing`);
}

/** Waits until Authentik answers ready, which takes a minute or two after its start. */
async function authentikReady(): Promise<void> {
  for (let tries = 0; tries < 120; tries += 1) {
    const ready = await fetch(`${AUTHENTIK}/-/health/ready/`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return;
    await sleep(5000);
  }
  throw new Error("Authentik did not get ready within 10 minutes.");
}

/** Creates the provider and the application Pagestone's tokens come from. */
async function createApplication(): Promise<void> {
  const flow = (slug: string) => first(`flows/instances/?slug=${slug}`);
  // matched here, not with the `managed` filter: for a value no mapping has yet, the API answers 400
  // ("Select a valid choice"), so the filter failed at once instead of waiting for the worker
  const scope = (name: string) =>
    first(
      "propertymappings/provider/scope/?page_size=100",
      ({ managed }) => managed === `goauthentik.io/providers/oauth2/scope-${name}`,
    );
  const provider = await api("providers/oauth2/", {
    name: SLUG,
    authorization_flow: await flow("default-provider-authorization-implicit-consent"),
    invalidation_flow: await flow("default-provider-invalidation-flow"),
    client_type: "confidential",
    grant_types: ["client_credentials"],
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    signing_key: await first(
      "crypto/certificatekeypairs/?name=authentik%20Self-signed%20Certificate",
    ),
    property_mappings: [await scope("openid"), await scope("profile")],
    redirect_uris: [],
    access_token_validity: "minutes=5",
  });
  await api("core/applications/", { name: "Pagestone", slug: SLUG, provider: provider["pk"] });
}

/** An access token of the client credentials grant. */
async function accessToken(): Promise<string> {
  const response = await fetch(`${AUTHENTIK}/application/o/token/`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      scope: "openid profile",
    }),
  });
  const body = (await response.json()) as { access_token?: string };
  assert.ok(body.access_token !== undefined, `no access token: ${JSON.stringify(body)}`);
  return body.access_token;
}

/** Puts the service account Authentik made for the grant into GROUP. */
async function joinGroup(): Promise<void> {
  const user = await first(`core/users/?username=ak-${SLUG}-client_credentials`);
  await api("core/groups/", { name: GROUP, users: [Number(user)] });
}

const folder = mkdtempSync(join(tmpdir(), "pagestone-authentik-"));
let running: Started;
let withoutGroup: string;
let withGroup: string;

before(
  async () => {
    assert.notEqual(API_TOKEN, "", "set AUTHENTIK_BOOTSTRAP_TOKEN as compose.yaml got it");
    await authentikReady();
    await createApplication();
    withoutGroup = await accessToken();
    await joinGroup();
    withGroup = await accessToken();
    const config = join(folder, "config.json");
    const issuer = {
      issuer: ISSUER,
      audience: CLIENT_ID,
      scopes: { claim: "groups", map: { [GROUP]: ["render"] } },
    };
    writeFileSync(
      config,
      JSON.stringify({ auth: { issuers: [issuer], allowInsecureIssuers: true } }),
    );
    running = await started({ PAGESTONE_CONFIG: config, PAGESTONE_LOG_FORMAT: "json" });
    for (let tries = 0; tries < 100; tries += 1) {
      // ready without a count: the one issuer's keys are read
      const response = await fetch(new URL("/readyz", running.server.url));
      const body = (await response.json()) as { issuersNotLoaded?: number };
      if (response.ok && body.issuersNotLoaded === undefined) return;
      await sleep(100);
    }
    throw new Error(`the server did not read Authentik's keys:\n${running.stderr}`);
  },
  { timeout: 15 * 60_000 },
);

after(async () => {
  await running.server.close();
  rmSync(folder, { recursive: true, force: true });
});

/** Sends the invoice to /v1/validate with `token`. */
const validate = (token: string) =>
  fetch(new URL("/v1/validate", running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(invoice()),
  });

test("Authentik's access token holds what the server reads", () => {
  const claims = decodeJwt(withGroup);
  assert.equal(claims.iss, ISSUER);
  assert.ok([claims.aud].flat().includes(CLIENT_ID), JSON.stringify(claims.aud));
  assert.equal(typeof claims.sub, "string");
  assert.ok(
    Array.isArray(claims["groups"]) && claims["groups"].includes(GROUP),
    JSON.stringify(claims),
  );
});

test("signs in with the token of a member of the group, and lets it validate", async () => {
  const response = await validate(withGroup);
  assert.equal(response.status, 200, await response.clone().text());
  await response.arrayBuffer();
});

test("answers 403 to a token whose groups map to no scope", async () => {
  assert.deepEqual(await problemOf(await validate(withoutGroup)), [403, "insufficient-scope"]);
});

test("answers 401 to a token with a changed signature", async () => {
  const [head, payload] = withGroup.split(".");
  const forged = `${String(head)}.${String(payload)}.${randomBytes(256).toString("base64url")}`;
  assert.deepEqual(await problemOf(await validate(forged)), [401, "sign-in-required"]);
});
