// The layers of Chromium's sandbox, read from /proc as Linux kernels show them: a renderer with a
// user namespace of its own and the seccomp-bpf filter, one the setuid helper started on a kernel
// without user namespaces or without seccomp-bpf, and whatever cannot be read, which never counts
// as more than it is. The files are given by the tests; the real browser's layers are read at the end.
// first, so Playwright looks in the folder Pagestone chooses (decision 0007)
import "../../../src/engine/pdf/chromium/browsers-folder.ts";
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { layersFrom, type ProcessReader } from "../../../src/engine/pdf/chromium/sandbox-layers.ts";
import type { Browser } from "playwright-core";
import type { Launch } from "../../../src/engine/pdf/chromium/launch.ts";
import { waitFor } from "../../wait.ts";
import { launchInto, rejectsWith, testEngine } from "./trap.ts";

const DOCUMENT = "<!doctype html><html lang=en><title>Report</title><p>Text.";
const BROWSER = 100;
const RENDERER = 200;
const PROGRAM = "/opt/browsers/chrome-headless-shell-linux64/chrome-headless-shell";
const HELPER = "/opt/browsers/chrome-headless-shell-linux64/chrome-sandbox";
const PROCESSES = [
  { type: "browser", id: BROWSER },
  { type: "GPU", id: 150 },
  { type: "renderer", id: RENDERER },
];

/** A status file with the fields that count, as a kernel writes it, or without the absent ones. */
function status(seccomp: string | undefined, nspid: string | undefined, filters?: number): string {
  return [
    "Name:\tchrome-headless",
    "Uid:\t1000\t1000\t1000\t1000",
    nspid === undefined ? undefined : `NSpid:\t${nspid}`,
    seccomp === undefined ? undefined : `Seccomp:\t${seccomp}`,
    filters === undefined ? undefined : `Seccomp_filters:\t${String(filters)}`,
    "Cpus_allowed:\tff",
    "",
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

const INITIAL_MAP = "         0          0 4294967295\n";
const OWN_MAP = "      1000       1000          1\n";

/** A /proc of a browser and its renderers; a file left out, or given as null, cannot be read. */
function procOf(
  files: Record<string, string | null>,
  { platform = "linux", helper = true }: { platform?: NodeJS.Platform; helper?: boolean } = {},
): ProcessReader {
  const all: Record<string, string | null> = {
    [`/proc/${String(BROWSER)}/status`]: status("0", String(BROWSER)),
    [`/proc/${String(BROWSER)}/uid_map`]: INITIAL_MAP,
    [`/proc/${String(BROWSER)}/cmdline`]: `${PROGRAM}\0--headless\0--enable-automation\0`,
    [`/proc/${String(BROWSER)}/exe`]: PROGRAM,
    ...files,
  };
  const file = (path: string) =>
    Promise.resolve((Object.hasOwn(all, path) && all[path]) || undefined);
  return {
    platform,
    read: file,
    readLink: file,
    setuidRoot: (path) => Promise.resolve(helper && path === HELPER),
  };
}

/** The renderer's status and uid_map. */
const renderer = (seccomp: string | undefined, nspid: string | undefined, uidMap: string) => ({
  [`/proc/${String(RENDERER)}/status`]: status(seccomp, nspid),
  [`/proc/${String(RENDERER)}/uid_map`]: uidMap,
});

suite("the layers on Linux", () => {
  test("a renderer with a user namespace of its own and the filter has both layers", async () => {
    const proc = procOf(renderer("2", `${String(RENDERER)}\t1`, OWN_MAP));
    assert.equal(await layersFrom(PROCESSES, proc), "namespaces+seccomp");
  });

  test("a user namespace without the filter, on a kernel without seccomp, has one layer", async () => {
    // the field is missing where the kernel has no seccomp at all
    const proc = procOf(renderer(undefined, `${String(RENDERER)}\t1`, OWN_MAP));
    assert.equal(await layersFrom(PROCESSES, proc), "namespaces");
  });

  test("the setuid helper's PID namespace, with and without the filter", async () => {
    const withFilter = procOf(renderer("2", `${String(RENDERER)}\t1`, INITIAL_MAP));
    assert.equal(await layersFrom(PROCESSES, withFilter), "setuid+seccomp");
    // Linux 4.4 without seccomp-bpf: the renderer has a PID namespace, but no filter
    const without = procOf(renderer("0", `${String(RENDERER)}\t1`, INITIAL_MAP));
    assert.equal(await layersFrom(PROCESSES, without), "setuid");
  });

  test("a kernel without user namespaces shows no uid_map, and the helper's layer is read", async () => {
    // Linux 4.4 built without user namespaces and seccomp: no uid_map, no Seccomp field
    const proc = procOf({
      [`/proc/${String(BROWSER)}/status`]: status(undefined, String(BROWSER)),
      [`/proc/${String(BROWSER)}/uid_map`]: null,
      [`/proc/${String(RENDERER)}/status`]: status(undefined, `${String(RENDERER)}\t1`),
    });
    assert.equal(await layersFrom(PROCESSES, proc), "setuid");
    // without the helper next to the browser, the PID namespace proves nothing
    const noHelper = procOf(
      {
        [`/proc/${String(BROWSER)}/uid_map`]: null,
        [`/proc/${String(RENDERER)}/status`]: status("0", `${String(RENDERER)}\t1`),
      },
      { helper: false },
    );
    assert.equal(await layersFrom(PROCESSES, noHelper), "unknown");
  });

  test("a uid_map only one of the two processes shows is unknown", async () => {
    const rendererOnly = procOf({
      [`/proc/${String(BROWSER)}/uid_map`]: null,
      ...renderer("0", `${String(RENDERER)}\t1`, OWN_MAP),
    });
    assert.equal(await layersFrom(PROCESSES, rendererOnly), "unknown");
    const browserOnly = procOf({
      [`/proc/${String(RENDERER)}/status`]: status("0", `${String(RENDERER)}\t1`),
    });
    assert.equal(await layersFrom(PROCESSES, browserOnly), "unknown");
  });
});

suite("a filter the browser has from outside, such as a container's seccomp profile", () => {
  const browserFilters = (filters?: number) => ({
    [`/proc/${String(BROWSER)}/status`]: status("2", String(BROWSER), filters),
  });

  test("counts Chromium's filter only when the renderer has more filters", async () => {
    const more = procOf({
      ...browserFilters(1),
      ...renderer("2", `${String(RENDERER)}\t1`, OWN_MAP),
      [`/proc/${String(RENDERER)}/status`]: status("2", `${String(RENDERER)}\t1`, 2),
    });
    assert.equal(await layersFrom(PROCESSES, more), "namespaces+seccomp");
    const same = procOf({
      ...browserFilters(1),
      ...renderer("2", `${String(RENDERER)}\t1`, OWN_MAP),
      [`/proc/${String(RENDERER)}/status`]: status("2", `${String(RENDERER)}\t1`, 1),
    });
    assert.equal(await layersFrom(PROCESSES, same), "namespaces");
  });

  test("leaves the helper's layer read before Linux 5.9, which shows no count of filters", async () => {
    const proc = procOf({
      ...browserFilters(),
      ...renderer("2", `${String(RENDERER)}\t1`, INITIAL_MAP),
    });
    assert.equal(await layersFrom(PROCESSES, proc), "setuid+unknown");
  });

  test("is unknown before Linux 5.9 for user namespaces", async () => {
    const proc = procOf({
      ...browserFilters(),
      ...renderer("2", `${String(RENDERER)}\t1`, OWN_MAP),
    });
    assert.equal(await layersFrom(PROCESSES, proc), "unknown");
    // a count that is no whole number counts as none
    const garbled = procOf({
      [`/proc/${String(BROWSER)}/status`]: `${status("2", String(BROWSER))}Seccomp_filters:\tx\n`,
      ...renderer("2", `${String(RENDERER)}\t1`, OWN_MAP),
      [`/proc/${String(RENDERER)}/status`]: status("2", `${String(RENDERER)}\t1`, 2),
    });
    assert.equal(await layersFrom(PROCESSES, garbled), "unknown");
  });
});

suite("what stays unknown on Linux", () => {
  test("a PID namespace without the setuid helper next to the browser is unknown", async () => {
    const proc = procOf(renderer("2", `${String(RENDERER)}\t1`, INITIAL_MAP), { helper: false });
    assert.equal(await layersFrom(PROCESSES, proc), "unknown");
  });

  test("the helper is found from the program's link, else from the command line", async () => {
    const relative = { [`/proc/${String(BROWSER)}/cmdline`]: "chrome-headless-shell\0" };
    const setuid = renderer("0", `${String(RENDERER)}\t1`, INITIAL_MAP);
    // a program started by a relative path, or through a link, is found by /proc/<pid>/exe
    assert.equal(await layersFrom(PROCESSES, procOf({ ...setuid, ...relative })), "setuid");
    const unreadable = { [`/proc/${String(BROWSER)}/exe`]: null };
    // without the link, the command line names the program, when it is a whole path
    assert.equal(await layersFrom(PROCESSES, procOf({ ...setuid, ...unreadable })), "setuid");
    const neither = procOf({ ...setuid, ...relative, ...unreadable });
    assert.equal(await layersFrom(PROCESSES, neither), "unknown");
  });

  test("without NSpid, before Linux 4.1, the setuid helper cannot be told apart", async () => {
    const proc = procOf({
      ...renderer("0", undefined, INITIAL_MAP),
      [`/proc/${String(BROWSER)}/status`]: status("0", undefined),
    });
    assert.equal(await layersFrom(PROCESSES, proc), "unknown");
  });

  test("a renderer in the browser's namespaces is unknown, never a sandbox", async () => {
    const proc = procOf(renderer("2", String(RENDERER), INITIAL_MAP));
    assert.equal(await layersFrom(PROCESSES, proc), "unknown");
  });

  test("the same map in other white space is the browser's map", async () => {
    const proc = procOf(renderer("2", `${String(RENDERER)}\t1`, "0 0 4294967295"), {
      helper: false,
    });
    assert.equal(await layersFrom(PROCESSES, proc), "unknown");
  });

  test("files that cannot be read, no renderer or no browser are unknown", async () => {
    assert.equal(await layersFrom(PROCESSES, procOf({})), "unknown");
    const full = procOf(renderer("2", `${String(RENDERER)}\t1`, OWN_MAP));
    assert.equal(await layersFrom(PROCESSES.slice(0, 2), full), "unknown");
    assert.equal(await layersFrom(PROCESSES.slice(1), full), "unknown");
  });

  test("renderers that disagree are unknown, so the weaker one is not hidden", async () => {
    const other = 300;
    const proc = procOf({
      ...renderer("2", `${String(RENDERER)}\t1`, OWN_MAP),
      [`/proc/${String(other)}/status`]: status("0", `${String(other)}\t1`),
      [`/proc/${String(other)}/uid_map`]: OWN_MAP,
    });
    const processes = [...PROCESSES, { type: "renderer", id: other }];
    assert.equal(await layersFrom(processes, proc), "unknown");
  });
});

test("macOS and Windows report their platform's sandbox, and other systems unknown", async () => {
  const full = renderer("2", `${String(RENDERER)}\t1`, OWN_MAP);
  assert.equal(await layersFrom(PROCESSES, procOf(full, { platform: "darwin" })), "seatbelt");
  assert.equal(await layersFrom(PROCESSES, procOf(full, { platform: "win32" })), "windows");
  assert.equal(await layersFrom(PROCESSES, procOf(full, { platform: "freebsd" })), "unknown");
});

test("the engine reads the layers of its running browser", async () => {
  const engine = testEngine();
  try {
    const layers = await engine.sandboxLayers();
    const expected: Partial<Record<NodeJS.Platform, string>> = {
      darwin: "seatbelt",
      win32: "windows",
      // CI's runners and the container allow user namespaces, and their kernels have seccomp-bpf
      linux: "namespaces+seccomp",
    };
    assert.equal(layers, expected[process.platform] ?? "unknown");
  } finally {
    await engine.close();
  }
});

test("a reading that hangs ends the start at its limit, and the engine is stuck until it ends", async () => {
  const held = Promise.withResolvers<undefined>();
  const launched: Browser[] = [];
  const real = launchInto(undefined, launched);
  // the browser starts, but the reading's context opens only once the test lets it
  const launch: Launch = async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1);
    if (browser !== undefined) {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (contextOptions) => {
        await held.promise;
        return newContext(contextOptions);
      };
    }
    return context;
  };
  // room for a start on a loaded runner
  const engine = testEngine({ launch, startTimeoutMs: 10_000, graceMs: 100 });
  try {
    await rejectsWith(engine.start(), "launch");
    assert.equal(engine.stuck(), true);
    held.resolve(undefined);
    await waitFor("not stuck once the reading ended", () => !engine.stuck());
  } finally {
    await engine.close();
  }
});

/**
 * A launcher into `launched` whose browsers tell the engine of no renderer, so the reading of their
 * layers is unknown.
 */
function launchWithoutRenderers(launched: Browser[]): Launch {
  const real = launchInto(undefined, launched);
  // Chromium names no renderer, so the reading is unknown
  return async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1);
    if (browser !== undefined) {
      const open = browser.newBrowserCDPSession.bind(browser);
      browser.newBrowserCDPSession = async () => {
        const session = await open();
        const send = session.send.bind(session);
        session.send = ((method: string, params?: object) =>
          method === "SystemInfo.getProcessInfo"
            ? Promise.resolve({ processInfo: [] })
            : send(method as never, params as never)) as typeof session.send;
        return session;
      };
    }
    return context;
  };
}

test(
  "layers that cannot be read reach onSandboxWarning once for each warning, for a caller without a ready line",
  // other systems report their own sandbox, which needs no warning
  { skip: process.platform !== "linux" && "the reading is Linux's" },
  async () => {
    const launched: Browser[] = [];
    const launch = launchWithoutRenderers(launched);
    const warnings: string[] = [];
    // one job per browser: the second job starts a fresh browser, whose same warning is not repeated
    const engine = testEngine({
      launch,
      jobsPerBrowser: 1,
      onSandboxWarning: (warning) => warnings.push(warning),
    });
    // a callback that throws, as a write to a closed pipe does, leaves the print alone
    const throwing = testEngine({
      launch,
      onSandboxWarning: () => {
        throw new Error("EPIPE");
      },
    });
    try {
      await engine.print(DOCUMENT);
      await engine.print(DOCUMENT);
      assert.equal(launched.length, 2);
      assert.equal(await engine.sandboxLayers(), "unknown");
      assert.equal(warnings.length, 1);
      assert.match(
        warnings[0] ?? "",
        /could not be read, so the sandbox level full could not check them/,
      );
      assert.equal(
        Buffer.from((await throwing.print(DOCUMENT)).subarray(0, 5)).toString(),
        "%PDF-",
      );
    } finally {
      await engine.close();
      await throwing.close();
    }
  },
);
