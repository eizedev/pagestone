// The monthly service reports (recipes/service-reports/): a customer reads them as a promise kept or
// broken, so wrong data has to stop the script, and the sentence has to fit the numbers. That the
// pages' commands work with the image is checked by service-reports-check.sh.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { portal } from "../../recipes/service-reports/portal.mts";
import { finishedMonths, requestsOf } from "../../recipes/service-reports/service-reports.mts";
import { checkRender } from "../../src/engine/render.ts";
import { validateRequest } from "../../src/engine/schema/validate.ts";
import { settingsFromObject } from "../../src/engine/settings/check.ts";
import { loadSettings } from "../../src/engine/settings/folders.ts";
import { renderOptionsOf } from "../../src/engine/settings/settings.ts";
import { jsonBlocks } from "../engine/docs-pages.ts";

const sample = fileURLToPath(new URL("../../recipes/service-reports", import.meta.url));
const MONTH = "2026-11";

/** A copy of the sample's data, with files changed. */
function dataWith(t: TestContext, changes: Record<string, (text: string) => string>): string {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-recipe-"));
  t.after(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  for (const file of ["customers.csv", "availability.csv"]) {
    cpSync(join(sample, file), join(folder, file));
    const change = changes[file];
    if (change) writeFileSync(join(folder, file), change(readFileSync(join(folder, file), "utf8")));
  }
  return folder;
}

async function listening(t: TestContext, listener: RequestListener): Promise<string> {
  const server = createServer(listener).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

suite("the requests of a month", () => {
  test("each is one the report on the server takes, without a warning", async () => {
    const loaded = await loadSettings([
      settingsFromObject({ reports: { dir: join(sample, "reports") } }, "the test"),
    ]);
    assert.ok("settings" in loaded, JSON.stringify(loaded));
    const { settings } = loaded;
    for (const month of finishedMonths(sample)) {
      for (const [id, request] of requestsOf(sample, month)) {
        const result = validateRequest(request, { reports: settings.reports.stored ?? {} });
        assert.ok(result.valid, `${id} ${JSON.stringify(result)}`);
        const checked = await checkRender(result.value, renderOptionsOf(settings));
        assert.deepEqual(checked, [], `${id}, ${month}`);
      }
    }
  });

  test("the page of the web application shows one of them", async () => {
    const [shown] = (await jsonBlocks("docs/recipes/web-application.md")) as {
      data: { content: string }[];
    }[];
    const sent = requestsOf(sample, MONTH).get("lakeside");
    const read = (request: typeof shown | typeof sent) => ({
      ...request,
      data: request?.data.map((set) => ({ ...set, content: JSON.parse(set.content) as unknown })),
    });
    assert.deepEqual(read(shown), read(sent));
  });
});

suite("whether the target was met", () => {
  test("one service below the target misses it, also when the average meets it", () => {
    const statuses = [...requestsOf(sample, MONTH)].map(([id, { values }]) => [
      id,
      values["status"],
      values["lowest"],
    ]);
    assert.deepEqual(statuses, [
      ["northwind", "met", "99.94"],
      ["harbour", "missed", "99.77"],
      ["lakeside", "met", "100"],
    ]);
  });

  test("spaces around the name of a service do not matter", (t) => {
    const folder = dataWith(t, {
      "customers.csv": (text) => text.replace("Web shop;Ordering", "Web shop; Ordering "),
      "availability.csv": (text) => text.replaceAll(",Web shop,", ", Web shop,"),
    });
    assert.deepEqual(requestsOf(folder, MONTH), requestsOf(sample, MONTH));
  });

  test("an availability equal to the target meets it, and one just below does not", (t) => {
    const status = (lowest: string) =>
      requestsOf(
        dataWith(t, { "availability.csv": (text) => text.replace("99.77", lowest) }),
        MONTH,
      ).get("harbour")?.values["status"];
    assert.deepEqual(["99.90", "99.9", "99.899", "99.89996"].map(status), [
      "met",
      "met",
      "missed",
      "missed",
    ]);
  });
});

const data = (change: (text: string) => string) => ({ "availability.csv": change });
const customers = (change: (text: string) => string) => ({ "customers.csv": change });
const wrongData: [string, Record<string, (text: string) => string>, RegExp][] = [
  ["a renamed column", data((text) => text.replace("downtime", "minutes")), /no column downtime/],
  ["an empty file", data(() => ""), /availability\.csv is empty/],
  ["an empty customer list", customers(() => ""), /customers\.csv is empty/],
  ["a list without customers", customers(() => "id,name,services,target\n"), /no customer/],
  ["semicolons", data((text) => text.replaceAll(",", ";")), /no column month/],
  ["a month without rows", data((text) => text.replaceAll(MONTH, "2026-09")), /no rows for/],
  [
    "a service without a row",
    data((text) => text.replace(/^2026-11,harbour,Mail.*\n/m, "")),
    /harbour, 2026-11: .*It has: Backup, Web site/,
  ],
  [
    "a service with two rows",
    data((text) => `${text}2026-11,harbour,Mail,100,0,0\n`),
    /It has: Backup, Mail, Mail, Web site/,
  ],
  ["an unknown customer", data((text) => `${text}2026-11,acme,Mail,100,0,0\n`), /"acme" is not/],
  ["a comma in a number", data((text) => text.replace("99.77", '"99,77"')), /no percentage/],
  [
    "a target of four digits",
    customers((text) => text.replace("99.95", "99.9501")),
    /three digits/,
  ],
  ["a blank availability", data((text) => text.replace("99.77", "")), /no percentage/],
  [
    "a blank downtime",
    data((text) => text.replace("99.77,2,99", "99.77,2,")),
    /^Error: harbour, 2026-11, Mail, downtime: "" is no number/,
  ],
  [
    "a negative number of outages",
    data((text) => text.replace("99.77,2,", "99.77,-2,")),
    /^Error: harbour, 2026-11, Mail, outages: "-2" is no number/,
  ],
  ["a blank name", customers((text) => text.replace("Lakeside Clinic", "")), /lakeside is blank/],
  ["a blank service", customers((text) => text.replace("Backup", "")), /harbour is blank/],
  ["a blank target", customers((text) => text.replace("99.95", "")), /lakeside, target/],
  ["a row that is cut off", data((text) => `${text}2026-11,harb`), /row 13/],
  ["an id that leaves the folder", customers((text) => text.replace("lakeside", "../x")), /id/],
  ["an id used twice", customers((text) => `${text}harbour,Again,Mail,99\n`), /twice/],
];

suite("wrong data stops the script", () => {
  for (const [name, changes, message] of wrongData)
    test(name, (t) => {
      const folder = dataWith(t, changes);
      assert.throws(() => requestsOf(folder, MONTH), message);
    });

  test("a file that is not UTF-8", (t) => {
    const folder = dataWith(t, {});
    writeFileSync(join(folder, "customers.csv"), Buffer.from("id,name\nm,M\xfcller", "latin1"));
    assert.throws(() => requestsOf(folder, MONTH), /customers\.csv cannot be read as UTF-8/);
  });

  test("a month that is not over, or none", () => {
    for (const month of ["2999-01", "2026-13", "last"])
      assert.throws(() => requestsOf(sample, month), /no month/);
  });
});

/** Runs the script over PDFs of an earlier run, with a stand-in for `pagestone`. */
function runAgain(t: TestContext, changes: Record<string, (text: string) => string>) {
  const folder = dataWith(t, changes);
  cpSync(join(sample, "service-reports.mts"), join(folder, "service-reports.mts"));
  // prints "new", and breaks off for an emoji, which no font of Pagestone has
  const stub =
    '#!/bin/sh\nprintf half > "$4"\nif grep -q "📧"; then exit 1; fi\nprintf new > "$4"\n';
  mkdirSync(join(folder, "bin"));
  writeFileSync(join(folder, "bin", "pagestone"), stub, { mode: 0o755 });
  const pdfs = join(folder, "pdfs", MONTH);
  mkdirSync(pdfs, { recursive: true });
  for (const file of ["harbour.pdf", "lakeside.pdf", "notes.txt"])
    writeFileSync(join(pdfs, file), "old");
  const { status, stderr } = spawnSync(
    process.execPath,
    [join(folder, "service-reports.mts"), MONTH],
    {
      encoding: "utf8",
      env: { ...process.env, PATH: `${join(folder, "bin")}:${process.env["PATH"] ?? ""}` },
    },
  );
  const files = readdirSync(pdfs).map((file) => [file, readFileSync(join(pdfs, file), "utf8")]);
  return { status, stderr, files: Object.fromEntries(files) as Record<string, string> };
}

test("replaces the PDFs and keeps a file it did not make", (t) => {
  const { status, files } = runAgain(t, {});
  assert.equal(status, 0);
  assert.deepEqual(files, {
    "harbour.pdf": "new",
    "lakeside.pdf": "new",
    "northwind.pdf": "new",
    "notes.txt": "old",
  });
});

test("touches nothing when the data is wrong", (t) => {
  const { status, stderr, files } = runAgain(t, { "availability.csv": () => "" });
  assert.equal(status, 1);
  assert.equal(stderr, "availability.csv is empty.\n");
  assert.deepEqual(files, { "harbour.pdf": "old", "lakeside.pdf": "old", "notes.txt": "old" });
});

test("keeps the earlier PDF of a report that fails, and says so", (t) => {
  const emoji = (service: string) => (text: string) => text.replaceAll(service, `${service} 📧`);
  const failing = (service: string) =>
    runAgain(t, { "customers.csv": emoji(service), "availability.csv": emoji(service) });
  const { status, stderr, files } = failing("Mail");
  assert.equal(status, 1);
  assert.equal(
    stderr,
    "pdfs/2026-11/harbour.pdf was not printed. The PDF there is from an earlier run.\n",
  );
  assert.deepEqual(files, {
    "harbour.pdf": "old",
    "lakeside.pdf": "new",
    "northwind.pdf": "new",
    "notes.txt": "old",
  });
  const first = failing("Ordering");
  assert.equal(first.stderr, "pdfs/2026-11/northwind.pdf was not printed.\n");
  assert.ok(!("northwind.pdf" in first.files));
});

suite("the web application", () => {
  test("sends the request of the customer who signed in, with the token, and passes the PDF on", async (t) => {
    let seen: { authorization: string | undefined; body: string } | undefined;
    const pagestone = await listening(t, (request, response) => {
      void (async () => {
        let body = "";
        for await (const part of request) body += String(part);
        seen = { authorization: request.headers.authorization, body };
        response.end("%PDF-");
      })();
    });
    const address = await listening(
      t,
      portal({ folder: sample, pagestone, token: "secret", customer: "harbour" }),
    );
    const page = await (await fetch(address)).text();
    const link = /href="([^"]+)"/.exec(page)?.[1] ?? "";
    assert.equal(link, `/report?month=${MONTH}`, "the newest month is first");
    const answer = await fetch(`${address}${link}&customer=northwind`);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get("content-type"), "application/pdf");
    assert.equal(await answer.text(), "%PDF-");
    assert.equal(seen?.authorization, "Bearer secret");
    assert.deepEqual(JSON.parse(seen.body), requestsOf(sample, MONTH).get("harbour"));
  });

  test("tells the customer to try again, and never the reason", async (t) => {
    t.mock.method(console, "error", () => undefined);
    let status = 429;
    const pagestone = await listening(t, (request, response) => {
      request.resume();
      response.writeHead(status, { "retry-after": "7" }).end("internal detail");
    });
    const settings = { folder: sample, pagestone, customer: "harbour" };
    const address = await listening(t, portal(settings));
    const report = `${address}/report?month=${MONTH}`;
    const busy = await fetch(report);
    assert.deepEqual([busy.status, busy.headers.get("retry-after")], [503, "7"]);
    status = 500;
    const failed = await fetch(report);
    assert.equal(failed.status, 502);
    for (const answer of [busy, failed]) assert.doesNotMatch(await answer.text(), /internal/);
    assert.equal((await fetch(`${address}/report?month=2026-01`)).status, 404);
  });
});

suite("the web application with wrong data", () => {
  test("wrong data of another customer stops no download", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const folder = dataWith(t, { "availability.csv": (text) => text.replace("99.77", "") });
    const pagestone = await listening(t, (request, response) => {
      request.resume();
      response.end("%PDF-");
    });
    const download = async (customer: string) => {
      const address = await listening(t, portal({ folder, pagestone, customer }));
      return (await fetch(`${address}/report?month=${MONTH}`)).status;
    };
    assert.deepEqual([await download("lakeside"), await download("harbour")], [200, 502]);
  });

  test("goes on after an error", async (t) => {
    t.mock.method(console, "error", () => undefined);
    const folder = dataWith(t, { "availability.csv": () => "" });
    const settings = { folder, pagestone: "http://127.0.0.1:9", customer: "harbour" };
    const address = await listening(t, portal(settings));
    assert.equal((await fetch(address)).status, 502);
    assert.equal((await fetch(address)).status, 502);
  });
});
