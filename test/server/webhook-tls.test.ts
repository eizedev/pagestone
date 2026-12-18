// A webhook over real TLS (#350): the other webhook tests send plain http, as they have no
// certificate. Here a local https receiver has a certificate made for the test with the openssl
// command, and the attempt goes through Node's https with send.ts's own lookup and checks.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request as httpsRequest, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { send, type SendMeans } from "../../src/server/webhooks/send.ts";
import { lookupOf } from "./webhook-helpers.ts";

/** The name the certificate is made for; .test never resolves in real DNS. */
const NAME = "receiver.test";

// CI has openssl and must run these tests; elsewhere they are skipped without it
const openssl = spawnSync("openssl", ["version"]).status === 0;
const skip =
  !openssl &&
  !process.env.CI &&
  "the openssl command makes this test's certificate and is not installed; CI runs this test";

let dir = "";
let cert = "";
let server: Server | undefined;
let port = 0;
/** The name each connection asked for in its TLS handshake (SNI). */
const servernames: string[] = [];
/** How many connections reached the receiver. */
let connections = 0;

before(() => {
  if (skip !== false) return;
  dir = mkdtempSync(join(tmpdir(), "pagestone-webhook-tls-"));
  const made = spawnSync(
    "openssl",
    // a self-signed certificate for NAME, valid for a day
    ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"]
      .concat(["-days", "1", "-subj", `/CN=${NAME}`, "-addext", `subjectAltName=DNS:${NAME}`])
      .concat(["-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")]),
    { encoding: "utf8" },
  );
  assert.equal(made.status, 0, made.stderr);
  cert = readFileSync(join(dir, "cert.pem"), "utf8");
  const key = readFileSync(join(dir, "key.pem"), "utf8");
  server = createServer({ key, cert }, (message, response) => {
    message.resume();
    message.on("end", () => response.writeHead(204).end());
  });
  server.on("connection", () => {
    connections += 1;
  });
  server.on("secureConnection", (socket) => {
    servernames.push(String(socket.servername));
  });
  const listening = server;
  return new Promise<void>((resolve) => {
    listening.listen(0, "127.0.0.1", () => {
      port = (listening.address() as AddressInfo).port;
      resolve();
    });
  });
});

after(() => {
  server?.closeAllConnections();
  server?.close();
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

/**
 * Every name resolves to loopback, which the test allows unless `strict`; `trusted` adds the test
 * certificate to the authorities Node trusts for this attempt, and leaves Node's request otherwise
 * as it is.
 */
function tlsMeans({ trusted, strict = false }: { trusted: boolean; strict?: boolean }): SendMeans {
  return {
    lookup: lookupOf(["127.0.0.1"]),
    ...(strict ? {} : { allowed: () => true }),
    ...(trusted
      ? { request: (url, options, answer) => httpsRequest(url, { ...options, ca: cert }, answer) }
      : {}),
  };
}

const at = (name: string) => new URL(`https://${name}:${String(port)}/hooks/pdf`);
const HEADERS = { "content-type": "application/json" };

test(
  "a receiver whose certificate is trusted for its name gets the webhook",
  { skip },
  async () => {
    servernames.length = 0;
    const attempt = await send(at(NAME), HEADERS, "{}", tlsMeans({ trusted: true }));
    assert.deepEqual(attempt, { outcome: "delivered", status: 204 });
    // the handshake named the host of the address, though the socket reached the looked-up one
    assert.deepEqual(servernames, [NAME]);
  },
);

test("a certificate no authority vouches for is not trusted", { skip }, async () => {
  const attempt = await send(at(NAME), HEADERS, "{}", tlsMeans({ trusted: false }));
  assert.equal(attempt.outcome, "retry");
  assert.equal(attempt.reason, "the receiver's certificate is not trusted");
  assert.match(attempt.code ?? "", /SELF_SIGNED|UNABLE_TO_VERIFY/);
});

test("a certificate made for another name is not trusted", { skip }, async () => {
  const attempt = await send(at("other.test"), HEADERS, "{}", tlsMeans({ trusted: true }));
  assert.equal(attempt.outcome, "retry");
  assert.equal(attempt.reason, "the receiver's certificate is not trusted");
  assert.equal(attempt.code, "ERR_TLS_CERT_ALTNAME_INVALID");
});

test(
  "a name that resolves to an address a webhook never reaches has no handshake",
  { skip },
  async () => {
    const before = connections;
    const attempt = await send(at(NAME), HEADERS, "{}", tlsMeans({ trusted: true, strict: true }));
    assert.deepEqual([attempt.outcome, attempt.code], ["failed", "WEBHOOK_REFUSED_ADDRESS"]);
    // the lookup refused loopback, so no connection reached the receiver
    assert.equal(connections, before);
  },
);
