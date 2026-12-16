// One time limit around the whole render (job.ts): a job that runs past it ends on time, names the
// step that was running, and leaves no template worker, browser context or page behind. The
// engine's shared browser stays and prints the next job. Workers are counted with Node.js's
// `worker_threads` diagnostics channel; contexts and pages in the browser the engine started.
import assert from "node:assert/strict";
import { subscribe } from "node:diagnostics_channel";
import type { Worker } from "node:worker_threads";
import { after, before, suite, test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import {
  createChromiumEngine,
  DiagramError,
  JobTimeoutError,
  renderDiagramBlock,
  renderPdf,
  runJob,
  resolveLocale,
  validateRequest,
  type ChromiumEngine,
  type JobStep,
  type RenderRequest,
  type Report,
} from "../../src/engine/index.ts";

import { finished } from "../../src/engine/pdf/finished-engine.ts";
import { LAUNCH_TIMEOUT_MS } from "../../src/engine/pdf/chromium/launch.ts";
import { inIsolatedPage } from "../../src/engine/pdf/chromium/isolated-page.ts";
import { createCatalogue } from "../../src/engine/templates/catalogue.ts";
import { renderDocument } from "../../src/engine/templates/document.ts";
import { LARGE, launchInto, startTrap, until, type Trap } from "./pdf/trap.ts";

/** The template workers that run now, and how many ever started. */
const workers = { live: 0, started: 0 };
subscribe("worker_threads", (message) => {
  const { worker } = message as { worker: Worker };
  workers.live += 1;
  workers.started += 1;
  worker.once("exit", () => {
    workers.live -= 1;
  });
});

/** Expects a JobTimeoutError for `step`, and that the job ended within `limit` and a margin. */
async function timesOut(job: Promise<unknown>, step: JobStep, limit: number): Promise<void> {
  const started = performance.now();
  await assert.rejects(job, (error: unknown) => {
    assert.ok(error instanceof JobTimeoutError, String(error));
    assert.deepEqual([error.code, error.step, error.limit], ["job-timeout", step, limit]);
    return true;
  });
  // the margin covers ending the worker or closing the context, on a slow machine
  assert.ok(performance.now() - started < limit + 2_000, "the job ended late");
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

suite("a job's steps", () => {
  test("a step that holds the thread past the limit fails with its name when it returns", async () => {
    const job = runJob(
      async (job) => {
        await job.step("data", () => {
          const end = performance.now() + 100;
          while (performance.now() < end);
        });
        return job.step("blocks", () => "never");
      },
      { timeoutMs: 20 },
    );
    await timesOut(job, "data", 20);
  });

  test("a step's own error after the time ran out gives way to the timeout", async () => {
    const job = runJob(
      (job) =>
        job.step("print", async () => {
          await wait(80);
          throw new Error("the page was closed");
        }),
      { timeoutMs: 20 },
    );
    await timesOut(job, "print", 20);
  });

  test("a job within its limit returns its result", async () => {
    const result = await runJob((job) => job.step("data", () => 42), { timeoutMs: 1_000 });
    assert.equal(result, 42);
  });

  test("a limit a timer cannot keep is refused", async () => {
    for (const timeoutMs of [0, -1, 1.5, 2 ** 31, Number.NaN]) {
      await assert.rejects(
        runJob(() => Promise.resolve(1), { timeoutMs }),
        RangeError,
      );
    }
  });
});

suite("a slow template", () => {
  // loops LiquidJS would stop only at its own limit of 5 s
  const catalogue = createCatalogue([
    {
      name: "slow",
      version: "1.0.0",
      fields: { title: "optional" },
      entry: "main",
      files: {
        main: "{% for a in (1..100000) %}{% for b in (1..100000) %}{% endfor %}{% endfor %}",
      },
    },
  ]);

  test("ends at the job's limit with its worker", async () => {
    const startedBefore = workers.started;
    const report: Report = { schemaVersion: 1, sections: [] };
    const context = { locale: resolveLocale(), data: () => undefined };
    const job = runJob(
      (job) => renderDocument({ report, template: "slow" }, context, { catalogue, job }),
      { timeoutMs: 500 },
    );
    await until(() => (workers.live === 1 ? true : undefined), "the template's worker");
    await timesOut(job, "template", 500);
    assert.equal(workers.started, startedBefore + 1);
    assert.equal(workers.live, 0);
  });
});

/** A request with one table of `rows` rows, whose content comes beside it. */
function tableRequest(rows: number): { request: RenderRequest; contents: Map<string, Uint8Array> } {
  const checked = validateRequest({
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Rows",
      sections: [{ blocks: [{ type: "table", data: "rows" }] }],
    },
    data: [{ name: "rows", format: "csv" }],
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  const csv = `row,value\n${"row,1\n".repeat(rows)}`;
  return { request: checked.value, contents: new Map([["rows", new TextEncoder().encode(csv)]]) };
}

let trap: Trap;
let engine: ChromiumEngine;
const launched: Browser[] = [];

/** The one browser the engine started. */
function browser(): Browser {
  assert.equal(launched.length, 1, "the shared browser was replaced");
  return launched[0] as Browser;
}
const contexts = () => browser().contexts().length;
const pages = () =>
  browser()
    .contexts()
    .flatMap((context) => context.pages()).length;

/** After a job ended: nothing of it is left, and the same browser prints the next job. */
async function browserPrintsOn(): Promise<void> {
  assert.deepEqual([contexts(), pages(), workers.live], [0, 0, 0]);
  assert.ok(browser().isConnected());
  const pdf = await engine.print("<!doctype html><title>T</title><p>Next");
  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), "%PDF-");
}

before(async () => {
  trap = await startTrap();
  engine = createChromiumEngine({ launch: launchInto(trap, launched) });
  await engine.start();
});
after(async () => {
  await engine.close();
  await trap.close();
});

suite("a slow print", () => {
  test("a render within its limit returns the checked PDF with the report's title", async () => {
    const { request, contents } = tableRequest(3);
    const pdf = await renderPdf(request, { engine, contents, timeoutMs: 30_000 });
    assert.equal((await PDFDocument.load(pdf)).getTitle(), "Rows");
    await browserPrintsOn();
  });

  test("a whole render ends in the print, with its context and page", async () => {
    // measured on a laptop: the print page opens after about 0.2 s, and the print takes about 5 s,
    // so the limit falls in the print with room both ways on a slower machine
    const { request, contents } = tableRequest(100_000);
    // a print far past the default limits, which bound what one report prints, not how long
    const limits = {
      budget: { printedCells: 250_000, pages: 5_000 },
      blockLimits: { tableRows: 100_000 },
    };
    const job = renderPdf(request, { engine, contents, timeoutMs: 2_000, ...limits });
    await until(() => (pages() === 1 ? true : undefined), "the print page");
    assert.equal(contexts(), 1);
    await timesOut(job, "print", 2_000);
    await browserPrintsOn();
  });

  test("a print aborted before its page opens leaves no context", async () => {
    const controller = new AbortController();
    const job = engine.print(LARGE, { signal: controller.signal });
    controller.abort(new JobTimeoutError("print", 1));
    await assert.rejects(job, JobTimeoutError);
    await browserPrintsOn();
  });
});

suite("an abort at the end of a page's work", () => {
  test("a page's work that ends just after the abort still fails with the job's reason", async () => {
    const controller = new AbortController();
    const reason = new JobTimeoutError("print", 1);
    const work = inIsolatedPage(
      browser(),
      {},
      "printing",
      () => {
        controller.abort(reason);
        return Promise.resolve("done");
      },
      controller.signal,
    );
    await assert.rejects(work, (error) => error === reason);
    await browserPrintsOn();
  });

  test("a diagram's drawing ends with the job's reason, not a diagram error", async () => {
    const controller = new AbortController();
    const reason = new JobTimeoutError("blocks", 1);
    const block = { type: "diagram", format: "mermaid", content: "graph TD\nA-->B" } as const;
    const drawing = renderDiagramBlock(engine, block, { signal: controller.signal });
    await until(() => (pages() === 1 ? true : undefined), "the drawing page");
    controller.abort(reason);
    await assert.rejects(drawing, (error: unknown) => {
      assert.ok(!(error instanceof DiagramError));
      assert.equal(error, reason);
      return true;
    });
    await browserPrintsOn();
  });
});

/** An engine whose browser starts only when `release` is called, and how often it started. */
function heldEngine() {
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  const browsers: Browser[] = [];
  const launch = async (options: LaunchOptions): Promise<Browser> => {
    await held;
    const started = await chromium.launch(options);
    browsers.push(started);
    return started;
  };
  return {
    engine: createChromiumEngine({ launch }),
    browsers,
    release: () => {
      release(undefined);
    },
  };
}

suite("a print checked after the abort", () => {
  test("a print that ends while its PDF is checked after the abort fails with the job's reason", async () => {
    const controller = new AbortController();
    const reason = new JobTimeoutError("print", 1);
    // an engine whose print returns a real PDF and aborts the job as it does
    const printing = finished({
      start: () => Promise.resolve(),
      close: () => Promise.resolve(),
      print: async () => {
        const pdf = await PDFDocument.create();
        pdf.addPage();
        controller.abort(reason);
        return pdf.save();
      },
    });
    await assert.rejects(
      printing.print("<p>x", { signal: controller.signal }),
      (error) => error === reason,
    );
  });
});

suite("an engine and a job that ended", () => {
  test("Chromium starts with the engine's launch limit, not Playwright's 180 s", async () => {
    const asked: LaunchOptions[] = [];
    const starting = createChromiumEngine({
      launch: (options) => {
        asked.push(options);
        return chromium.launch(options);
      },
    });
    await starting.start();
    await starting.close();
    assert.equal(asked[0]?.timeout, LAUNCH_TIMEOUT_MS);
  });

  test("a signal that aborted already starts no browser", async () => {
    const { engine: idle, browsers, release } = heldEngine();
    release();
    const reason = new JobTimeoutError("print", 1);
    await assert.rejects(idle.print(LARGE, { signal: AbortSignal.abort(reason) }), (error) => {
      assert.equal(error, reason);
      return true;
    });
    await idle.close();
    assert.equal(browsers.length, 0);
  });

  test("a job aborted while the browser starts stops waiting; the browser closes with the engine", async () => {
    const { engine: starting, browsers, release } = heldEngine();
    const controller = new AbortController();
    const job = starting.print(LARGE, { signal: controller.signal });
    controller.abort(new JobTimeoutError("print", 1));
    await assert.rejects(job, JobTimeoutError);
    release();
    await starting.close();
    assert.ok(browsers.every((started) => !started.isConnected()));
  });

  test("an aborted job keeps its reason when the engine closes at the same time", async () => {
    const { engine: closing, browsers, release } = heldEngine();
    release();
    const controller = new AbortController();
    const job = closing.print(LARGE, { signal: controller.signal });
    await until(() => browsers[0]?.contexts()[0]?.pages()[0], "the print page");
    controller.abort(new JobTimeoutError("print", 1));
    const closed = closing.close();
    await assert.rejects(job, JobTimeoutError);
    await closed;
  });
});
