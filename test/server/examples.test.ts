// The examples of the start page (src/server/examples.ts): each link prints or gives a request, one
// render per example whoever asks, only on a server without sign-in that shows its start page, and
// for no page of another site.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mock, suite, test } from "node:test";
import {
  EXAMPLES,
  exampleRequest,
  JobTimeoutError,
  newToken,
  tokenHash,
} from "../../src/engine/index.ts";
import {
  FAKE_PDF,
  fakeEngine,
  lineOf,
  linesOf,
  postJson,
  problemOf,
  started,
  type Started,
} from "./helpers.ts";
import { until } from "./jobs-helpers.ts";

/** Runs `check` against a server with `env` and `engine`, and closes it. */
async function onServer(
  check: (running: Started) => Promise<void>,
  env: NodeJS.ProcessEnv = {},
  engine = fakeEngine(),
): Promise<void> {
  const running = await started(env, engine);
  try {
    await check(running);
  } finally {
    await running.server.close();
  }
}

const get = ({ server }: Started, path: string, headers: Record<string, string> = {}) =>
  fetch(new URL(path, server.url), { headers });

/** An engine that counts its prints. */
function counting() {
  const engine = fakeEngine();
  const count = { prints: 0 };
  engine.print = () => {
    count.prints += 1;
    return Promise.resolve(FAKE_PDF);
  };
  return { engine, count };
}

test("the start page offers every example first, and each link answers", async () => {
  await onServer(async (running) => {
    const page = await (await get(running, "/")).text();
    assert.ok(page.indexOf("Try it") < page.indexOf("For an AI assistant"), page);
    const links = [...page.matchAll(/href="(\/examples\/[^"]+)"/g)].map(([, path = ""]) => path);
    assert.deepEqual(
      links,
      EXAMPLES.flatMap(({ name }) => [`/examples/${name}.pdf`, `/examples/${name}.json`]),
    );
    for (const path of links) {
      const answer = await get(running, path);
      assert.equal(answer.status, 200, path);
      const pdf = path.endsWith(".pdf");
      assert.equal(
        answer.headers.get("content-type"),
        pdf ? "application/pdf" : "application/json; charset=utf-8",
      );
      if (pdf) assert.deepEqual(new Uint8Array(await answer.arrayBuffer()), FAKE_PDF);
      else await answer.arrayBuffer();
    }
  });
});

test("the request of an example renders as it is, and names the server's own schema", async () => {
  const env = { PAGESTONE_BRANDING_SCHEMA_BASE_URL: "https://reports.example/schemas/" };
  await onServer(async (running) => {
    const request = await (await get(running, "/examples/showcase.json")).text();
    assert.match(
      request,
      /^ {2}"\$schema": "https:\/\/reports\.example\/schemas\/request-1\.json"/m,
    );
    assert.doesNotMatch(request, /pagestone/i);
    assert.equal((await postJson(running.server, "/v1/render", request)).status, 200);
  }, env);
});

test("an example is printed once, also for callers that ask at the same time", async () => {
  const { engine, count } = counting();
  await onServer(
    async (running) => {
      const ask = () => get(running, "/examples/showcase.pdf");
      const answers = await Promise.all([ask(), ask(), ask(), ask(), ask(), ask(), ask(), ask()]);
      for (const answer of [...answers, await ask()]) assert.equal(answer.status, 200);
      assert.equal(count.prints, 1);
    },
    {},
    engine,
  );
});

test("a failed example answers for a minute, then prints again", async () => {
  const engine = fakeEngine();
  let prints = 0;
  engine.print = () => {
    prints += 1;
    return prints === 1 ? Promise.reject(new Error("broken")) : Promise.resolve(FAKE_PDF);
  };
  await onServer(
    async (running) => {
      const ask = async () => (await get(running, "/examples/invoice.pdf")).status;
      mock.timers.enable({ apis: ["Date"], now: Date.now() });
      try {
        assert.equal(await ask(), 500);
        mock.timers.setTime(Date.now() + 59_000);
        assert.equal(await ask(), 500);
        assert.equal(prints, 1);
        mock.timers.setTime(Date.now() + 1_000);
        assert.equal(await ask(), 200);
      } finally {
        mock.timers.reset();
      }
    },
    {},
    engine,
  );
});

test("an example past the time limit says to open it again, not to make it smaller", async () => {
  const engine = fakeEngine();
  engine.print = () => Promise.reject(new JobTimeoutError("print", 1000));
  await onServer(
    async (running) => {
      const answer = await get(running, "/examples/sla.pdf");
      const { code, hint } = (await answer.json()) as { code: string; hint: string };
      assert.equal(code, "job-timeout");
      assert.match(hint, /^Open the example again/);
      assert.match(hint, /limits\.jobTimeoutMs/);
    },
    {},
    engine,
  );
});

test("an example the server has no room for starts anew, and says when to open it again", async () => {
  const engine = fakeEngine();
  const printing = Promise.withResolvers<undefined>();
  const finished = Promise.withResolvers<Uint8Array>();
  engine.print = () => {
    printing.resolve(undefined);
    return finished.promise;
  };
  await onServer(
    async (running) => {
      const first = get(running, "/examples/invoice.pdf");
      await printing.promise;
      const busy = await get(running, "/examples/sla.pdf");
      assert.equal(busy.status, 429);
      assert.equal(
        ((await busy.json()) as { hint: string }).hint,
        "Open the example again in a few seconds.",
      );
      finished.resolve(FAKE_PDF);
      assert.equal((await first).status, 200);
      assert.equal((await get(running, "/examples/sla.pdf")).status, 200);
    },
    { PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1", PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" },
    engine,
  );
});

test("an example that got no turn in time prints for the next caller", async () => {
  const { engine, count } = counting();
  const print = engine.print.bind(engine);
  const printing = Promise.withResolvers<undefined>();
  const finished = Promise.withResolvers<undefined>();
  engine.print = async (...given) => {
    const pdf = await print(...given);
    printing.resolve(undefined);
    await finished.promise;
    return pdf;
  };
  await onServer(
    async (running) => {
      // a job holds the one slot: its own time limit is longer
      const job = await postJson(
        running.server,
        "/v1/jobs",
        JSON.stringify(exampleRequest(EXAMPLES[0])),
      );
      assert.equal(job.status, 202);
      await printing.promise;
      const late = await get(running, "/examples/sla.pdf");
      const { code, hint } = (await late.json()) as { code: string; hint: string };
      assert.equal(code, "job-timeout");
      assert.equal(hint, "Open the example again in a few seconds.");
      finished.resolve(undefined);
      // the slot is free only once the job has ended
      const { id } = (await job.json()) as { id: string };
      await until(running, id, "succeeded");
      assert.equal((await get(running, "/examples/sla.pdf")).status, 200);
      assert.equal(count.prints, 2);
    },
    { PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1", PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "3000" },
    engine,
  );
});

test("a page of another site gets nothing and starts no render", async () => {
  const { engine, count } = counting();
  await onServer(
    async (running) => {
      for (const site of ["cross-site", "same-site"]) {
        for (const file of ["showcase.pdf", "showcase.json"]) {
          const answer = await get(running, `/examples/${file}`, { "sec-fetch-site": site });
          assert.deepEqual(await problemOf(answer), [403, "origin-refused"], `${site} ${file}`);
        }
      }
      // what a page of another site has a browser fetch ahead names no site
      const ahead = { "sec-fetch-site": "none", "sec-purpose": "prefetch;prerender" };
      const answer = await get(running, "/examples/showcase.pdf", ahead);
      assert.deepEqual(await problemOf(answer), [403, "origin-refused"]);
      assert.equal(count.prints, 0);
      for (const site of ["same-origin", "none"]) {
        const answer = await get(running, "/examples/showcase.pdf", { "sec-fetch-site": site });
        assert.equal(answer.status, 200, site);
        assert.equal(answer.headers.get("cross-origin-resource-policy"), "same-origin");
      }
    },
    {},
    engine,
  );
});

test("a name that is no example answers 404, and the log never holds it", async () => {
  await onServer(async (running) => {
    const names = ["secret.pdf", "showcase.csv", "showcase", "", "..%2Fpackage.json", "x/a.json"];
    for (const name of names) {
      const answer = await get(running, `/examples/${name}`);
      assert.deepEqual(await problemOf(answer.clone()), [404, "not-found"], name);
      assert.equal((await lineOf(running, answer)).route, "GET /examples/{file}");
    }
    assert.ok(!JSON.stringify(linesOf(running)).includes("secret"));
  });
});

suite("a server that does not offer the examples answers 404 and links none", () => {
  const none = async (running: Started) => {
    assert.equal((await get(running, "/examples/showcase.pdf")).status, 404);
    assert.equal((await get(running, "/examples/showcase.json")).status, 404);
    assert.doesNotMatch(await (await get(running, "/")).text(), /\/examples\//);
    const { paths } = (await (await get(running, "/v1/openapi.json")).json()) as { paths: object };
    assert.ok(!("/examples/{file}" in paths));
  };

  test("with sign-in", async () => {
    const config = join(mkdtempSync(join(tmpdir(), "pagestone-examples-")), "auth.json");
    const sha256 = tokenHash(newToken()).toString("base64url");
    const auth = { tokens: [{ name: "x", sha256, scopes: ["render"] }] };
    writeFileSync(config, JSON.stringify({ auth }));
    try {
      await onServer(none, { PAGESTONE_CONFIG: config });
    } finally {
      rmSync(dirname(config), { recursive: true, force: true });
    }
  });

  test("with server.examples off", () => onServer(none, { PAGESTONE_SERVER_EXAMPLES: "off" }));

  test("without its start page", () => onServer(none, { PAGESTONE_SERVER_START_PAGE: "off" }));
});
