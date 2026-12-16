// What a template cannot reach: files, names on Object.prototype, inherited properties, the
// prototypes themselves and the environment; and the layers that end a render that runs away:
// the worker's heap, the hard timeout and the output cap. Each test fails without its layer.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { after, suite, test } from "node:test";
import { runTemplate } from "../../../src/engine/templates/host.ts";
import { TEMPLATE_LIMITS } from "../../../src/engine/templates/limits.ts";
import { rejects, render, TEST_WORKER } from "./helpers.ts";

// inside the working folder, where a file-based lookup would find it without the template map
const folder = mkdtempSync(join(process.cwd(), ".template-test-"));
const MARKER = "marker-that-must-not-print";
const file = join(folder, "secret.liquid");
writeFileSync(file, MARKER);
// Removed after the tests, and also when the run is interrupted (SIGINT, SIGTERM), where neither
// after() nor the exit event comes: once the folder is gone, the signal is raised again, so the run
// still ends as interrupted. A killed process (SIGKILL, out of memory) cannot clean up: .gitignore
// keeps its folder out of git.
const removeFolder = (): void => {
  rmSync(folder, { recursive: true, force: true });
};
after(removeFolder);
process.once("exit", removeFolder);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    removeFolder();
    process.kill(process.pid, signal);
  });
}

suite("a template reaches no file", () => {
  const fromHere = relative(process.cwd(), file);
  const names = {
    "an absolute path": file,
    "a path with ../": `../${"../".repeat(12)}${file.slice(1)}`,
    "a path from the working folder": fromHere,
    "a path from the working folder without its extension": fromHere.replace(/\.liquid$/, ""),
  };
  for (const tag of ["include", "render", "layout"]) {
    for (const [what, path] of Object.entries(names)) {
      for (const [quoting, name] of [
        ["unquoted", path],
        ["quoted", `'${path}'`],
      ] as const) {
        test(`${tag} with ${what}, ${quoting}`, async () => {
          const error = await rejects(render({ main: `{% ${tag} ${name} %}x` }), "template-render");
          assert.ok(!error.message.includes(folder), "the message holds a path");
          assert.ok(!error.message.includes("secret"), "the message holds the file name");
        });
      }
    }
  }

  test("a partial name from data is the literal name, never the data's value", async () => {
    const files = { main: "{% include name %}", part: MARKER };
    await rejects(render(files, { name: "part" }), "template-render");
    await rejects(render({ main: "{% include name %}" }, { name: file }), "template-render");
  });

  test("a partial of the template is found by its name", async () => {
    assert.equal(await render({ main: "<{% include part %}>", part: "p" }), "<p>");
  });
});

suite("names on Object.prototype are no templates", () => {
  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    test(`include and render of ${name} find nothing`, async () => {
      await rejects(render({ main: `{% include ${name} %}` }), "template-render");
      await rejects(render({ main: `{% render ${name} %}` }), "template-render");
    });
  }
});

suite("filters and data", () => {
  for (const name of ["valueOf", "constructor", "toString", "__proto__"]) {
    test(`${name} as a filter is an error`, async () => {
      await rejects(render({ main: `{{ 1 | ${name} }}` }), "template-syntax");
    });
  }

  test("inherited properties of data are not shown", async () => {
    // the structured clone drops an object's own prototype; ownPropertyOnly hides the built-in ones
    const data = { item: Object.create({ inherited: MARKER }) as object, list: [1] };
    for (const main of [
      "{{ item.inherited }}",
      "{{ item.constructor }}",
      "{{ item.toString }}",
      "{{ list.constructor }}",
    ]) {
      await rejects(render({ main }, data), "template-render");
    }
  });

  test("echo and cycle are escaped like any output", async () => {
    const html = await render(
      { main: "{% echo '<b>' %}{% cycle '<i>', 'x' %}{{ v }}" },
      {
        v: "<s>",
      },
    );
    assert.equal(html, "&lt;b&gt;&lt;i&gt;&lt;s&gt;");
  });

  test("raw places a value as it is", async () => {
    assert.equal(await render({ main: "{{ v | raw }}" }, { v: "<p>x</p>" }), "<p>x</p>");
  });

  test("a missing variable is an error, and if tests it without one", async () => {
    await rejects(render({ main: "{{ missing }}" }), "template-render");
    assert.equal(await render({ main: "{% if missing %}x{% endif %}y" }), "y");
  });

  test("the prototypes are frozen before the render", async () => {
    await rejects(render({ main: "{{ 1 | pollute }}" }), "template-render");
    await rejects(render({ main: "{{ 1 | pollute_array }}" }), "template-render");
  });

  test("the worker sees no environment variable", async () => {
    assert.equal(await render({ main: "{{ 1 | environment }}" }), "0");
  });

  test("an error holds the position in the template, and no text of the template engine", async () => {
    const error = await rejects(render({ main: "a\n  {{ nothing }}" }), "template-render");
    assert.deepEqual(error.position, { file: "main", line: 2, column: 6 });
    assert.doesNotMatch(error.message, /nothing|undefined variable/);
  });
});

suite("the worker's heap ends a render", () => {
  for (const tag of ["include", "render"]) {
    test(`${tag} of itself ends at the worker's heap, and the next render works`, async () => {
      // LiquidJS's own render limit is out of the way, so only the heap can end it
      const limits = {
        ...{ heapMiB: 64, outputBytes: 1024 * 1024, timeoutMs: 30_000 },
        ...{ renderMs: Infinity, memory: Infinity },
      };
      await rejects(render({ main: `a{% ${tag} main %}` }, {}, limits), "template-memory");
      assert.equal(await render({ main: "next" }), "next");
    });
  }

  test("the worker runs with the heap limit", async () => {
    const heap = Number(
      await render({ main: "{{ 1 | heap }}" }, {}, { heapMiB: 96, outputBytes: 2 ** 20 }),
    );
    // V8 adds the young generation and some room to the old generation's size
    assert.ok(heap >= 96 && heap <= 1024, `a heap of ${String(heap)} MiB`);
  });

  test("a heap too small for the output cap is refused before a worker starts", () => {
    assert.throws(
      () => render({ main: "x" }, {}, { heapMiB: 64, outputBytes: 64 * 2 ** 20 }),
      RangeError,
    );
  });

  test("a timeout Node.js cannot keep is refused, since its timer would fire at once", () => {
    for (const timeoutMs of [0, Infinity, 2 ** 31]) {
      assert.throws(() => render({ main: "x" }, {}, { timeoutMs }), RangeError);
    }
  });
});

suite("the timeout, the output cap and an abort end a render", () => {
  test("a slow filter ends at the hard timeout", async () => {
    const started = performance.now();
    await rejects(render({ main: "{{ 1 | slow }}" }, {}, { timeoutMs: 300 }), "template-timeout");
    assert.ok(performance.now() - started < 3_000);
  });

  test("output through raw past the cap is refused while it renders", async () => {
    const main = "{% for i in (1..1000) %}{{ big | raw }}{% endfor %}";
    const big = "x".repeat(1024 * 1024);
    // without the cap, 1 GiB of output would run out of the heap instead
    await rejects(render({ main }, { big }, { outputBytes: 4 * 1024 * 1024 }), "template-output");
  });

  test("output captured into a variable cannot grow past the limits", async () => {
    const big = "x".repeat(4 * 2 ** 20);
    const capture = (times: number, tail: string) =>
      `{% capture c %}{% for i in (1..${String(times)}) %}{{ big | raw }}{% endfor %}{% endcapture %}${tail}`;
    // past the longest string JavaScript holds
    await rejects(render({ main: capture(1000, "{{ c | raw }}") }, { big }), "template-limit");
    // 440 MiB, below that: the cap ends it as it streams, a filter's copy at the memory limit
    await rejects(render({ main: capture(110, "{{ c | raw }}") }, { big }), "template-output");
    await rejects(render({ main: capture(110, "{{ c | upcase }}") }, { big }), "template-limit");
  });

  test("a loop that runs long ends at the render limit, before the hard timeout", async () => {
    const main = "{% for i in (1..5000) %}{% for j in (1..5000) %}{% endfor %}{% endfor %}";
    await rejects(render({ main }, {}, { renderMs: 200, timeoutMs: 5000 }), "template-limit");
  });

  test("template source past the parse limit is refused", async () => {
    await rejects(render({ main: "x".repeat(2000) }, {}, { parseChars: 1000 }), "template-limit");
    assert.equal(
      await render({ main: "x".repeat(900) }, {}, { parseChars: 1000 }),
      "x".repeat(900),
    );
  });

  test("the cap counts UTF-8 bytes", async () => {
    const limits = { outputBytes: 4 };
    assert.equal(await render({ main: "{{ v | raw }}" }, { v: "äb" }, limits), "äb");
    await rejects(render({ main: "{{ v | raw }}" }, { v: "äöü" }, limits), "template-output");
  });

  test("an abort ends the render with the signal's reason", async () => {
    const controller = new AbortController();
    const job = {
      files: { main: "{{ 1 | slow }}" },
      entry: "main",
      data: {},
      limits: TEMPLATE_LIMITS,
    };
    const rendering = runTemplate(job, { signal: controller.signal, worker: TEST_WORKER });
    controller.abort(new Error("stopped"));
    await assert.rejects(rendering, { message: "stopped" });
  });
});
