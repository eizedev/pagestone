// Which layers of its sandbox the running Chromium has. On Linux, Chromium sandboxes a renderer in
// two layers. The first gives it namespaces of its own: with unprivileged user namespaces, or,
// where the kernel has none, with its setuid helper `chrome-sandbox`. The second is the seccomp-bpf
// filter of system calls. A kernel without seccomp-bpf leaves the second layer out, and Chromium
// says so only with --v=1.
//
// So the layers are read from a renderer's files in /proc, compared with the browser's:
// - a user namespace of its own shows in a uid_map that differs from the browser's. This is a
//   proxy: the namespace's link in /proc cannot be read, since Chromium makes a renderer
//   non-dumpable. Two namespaces with the same map count as one, which ends in unknown.
// - the setuid helper shows in a longer NSpid, a PID namespace in the browser's user namespace,
//   with the helper root-owned and setuid next to the browser's program, where Chromium looks.
// - a kernel without user namespaces has no uid_map for any process, Pagestone's own included.
//   Only a file that does not exist counts; one that cannot be read proves nothing.
// - on such a kernel, the helper is the only sandbox Chromium can start with. So a PID namespace
//   of its own is enough, and before Linux 4.1, which shows no NSpid, nothing more is asked.
// - once the helper is read, the first layer is its: `setuid+unknown` where the filter cannot be
//   told.
// - Chromium's filter shows in a renderer filter the browser does not have: Seccomp: 2 where the
//   browser has none, or more Seccomp_filters (Linux 5.9 and later). A container's seccomp
//   profile filters the browser too, so without Seccomp_filters the filter is not proven.
// What cannot be read or proven is unknown, never more than it is. On macOS and Windows,
// Chromium's sandbox is the platform's own, and no layers are read.
import { readFile, readlink, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Browser } from "playwright-core";

/**
 * The layers of Chromium's sandbox: on Linux, how a renderer got its namespaces and whether the
 * syscall filter is on; on macOS and Windows, the platform's sandbox, which is not read from the
 * processes; or `unknown` when the layers could not be read.
 */
export type SandboxLayers =
  | "namespaces+seccomp"
  | "namespaces"
  | "setuid+seccomp"
  | "setuid"
  | "setuid+unknown"
  | "seatbelt"
  | "windows"
  | "unknown";

/** What each value of the layers means, in the words of printing.md#which-layers-run. */
const LAYERS_TEXT: Readonly<Record<SandboxLayers, string>> = {
  "namespaces+seccomp": "user namespaces and the seccomp-bpf filter of system calls",
  namespaces: "user namespaces, without the seccomp-bpf filter of system calls",
  "setuid+seccomp": "the setuid helper and the seccomp-bpf filter of system calls",
  setuid: "the setuid helper, without the seccomp-bpf filter of system calls",
  "setuid+unknown": "the setuid helper, perhaps without the seccomp-bpf filter of system calls",
  seatbelt: "the macOS sandbox, not read from the processes",
  windows: "the Windows sandbox, not read from the processes",
  unknown: "its layers could not be read",
};

/** The layers in words, such as "the setuid helper, without the seccomp-bpf filter ...". */
export const describeLayers = (layers: SandboxLayers): string => LAYERS_TEXT[layers];

/** How the layers are read; a test passes its own files. @internal */
export interface ProcessReader {
  readonly platform: NodeJS.Platform;
  /** The text of a file under /proc: null when it does not exist, undefined when it cannot be read. */
  readonly read: (path: string) => Promise<string | null | undefined>;
  /** The target of a link under /proc, or undefined when it cannot be read. */
  readonly readLink: (path: string) => Promise<string | undefined>;
  /** Whether the file at `path` is owned by root and setuid. */
  readonly setuidRoot: (path: string) => Promise<boolean>;
}

const SETUID = 0o4000;

/** The reader of the running system. @internal exported for its tests */
export const SYSTEM: ProcessReader = {
  platform: process.platform,
  // only a file that does not exist is null: any other failure leaves the reading unknown
  read: (path) =>
    readFile(path, "utf8").catch((error: unknown) =>
      (error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined,
    ),
  readLink: (path) => readlink(path).catch(() => undefined),
  setuidRoot: (path) =>
    stat(path).then(
      (file) => file.uid === 0 && (file.mode & SETUID) !== 0,
      () => false,
    ),
};

/** What one process's files in /proc say about its sandbox. */
interface ProcessView {
  /** The `Seccomp:` field of its status: 2 is a filter; absent on a kernel without seccomp. */
  readonly seccomp: string | undefined;
  /** How many filters it has, from `Seccomp_filters:`; absent before Linux 5.9. */
  readonly filters: number | undefined;
  /** How many PID namespaces it is in, from `NSpid:`; absent before Linux 4.1. */
  readonly pidDepth: number | undefined;
  /**
   * Its uid_map, which differs from the browser's when it has a user namespace of its own; null
   * when the file does not exist, as on a kernel without user namespaces, and undefined when it
   * cannot be read.
   */
  readonly uidMap: string | null | undefined;
}

/** A field of a status file, such as `Seccomp:\t2`. */
function field(status: string, name: string): string | undefined {
  const line = status.split("\n").find((l) => l.startsWith(`${name}:`));
  return line?.slice(name.length + 1).trim();
}

/** What /proc says about process `pid`, or undefined when its files cannot be read. */
async function viewOf(pid: number, reader: ProcessReader): Promise<ProcessView | undefined> {
  const [status, uidMap] = await Promise.all([
    reader.read(`/proc/${String(pid)}/status`),
    reader.read(`/proc/${String(pid)}/uid_map`),
  ]);
  if (status === undefined || status === null) return undefined;
  const nspid = field(status, "NSpid");
  const filters = field(status, "Seccomp_filters");
  return {
    seccomp: field(status, "Seccomp"),
    // a count that is no whole number is as good as none: the filter stays unproven
    filters: filters !== undefined && /^\d+$/.test(filters) ? Number(filters) : undefined,
    pidDepth: nspid === undefined ? undefined : nspid.split(/\s+/).length,
    // the same map in other white space is the same map
    uidMap: typeof uidMap === "string" ? uidMap.trim().split(/\s+/).join(" ") : uidMap,
  };
}

/**
 * Whether the setuid helper is where Chromium looks for it: `chrome-sandbox` next to the program
 * the browser runs, its /proc link or else the first word of its command line.
 */
async function hasHelper(browserPid: number, reader: ProcessReader): Promise<boolean> {
  const cmdline = await reader.read(`/proc/${String(browserPid)}/cmdline`);
  const program =
    (await reader.readLink(`/proc/${String(browserPid)}/exe`)) ?? cmdline?.split("\0", 1)[0] ?? "";
  if (!program.startsWith("/")) return false;
  return reader.setuidRoot(join(dirname(program), "chrome-sandbox"));
}

/**
 * Whether the renderer has a filter of Chromium's own, beyond any the browser has from outside,
 * such as a container's seccomp profile; undefined when that cannot be told.
 */
function ownFilter(renderer: ProcessView, browser: ProcessView): boolean | undefined {
  if (renderer.seccomp !== "2") return false;
  if (browser.seccomp !== "2") return true;
  if (renderer.filters === undefined || browser.filters === undefined) return undefined;
  return renderer.filters > browser.filters;
}

/** What is read once for every renderer of a browser. */
interface Host {
  /** Whether the setuid helper is next to the browser's program (hasHelper). */
  readonly helper: boolean;
  /** Whether Pagestone's own process has no uid_map, as on a kernel without user namespaces. */
  readonly noOwnUidMap: boolean;
}

/**
 * A kernel without user namespaces has no uid_map for any process. Pagestone's own is read too,
 * so a browser and a renderer that both end during the reading are not taken for such a kernel.
 */
const kernelWithoutUserNamespaces = (renderer: ProcessView, browser: ProcessView, host: Host) =>
  host.noOwnUidMap && renderer.uidMap === null && browser.uidMap === null;

/** Whether the renderer has a user namespace of its own, or undefined when that cannot be told. */
function ownUserNamespace(
  renderer: ProcessView,
  browser: ProcessView,
  host: Host,
): boolean | undefined {
  if (kernelWithoutUserNamespaces(renderer, browser, host)) return false;
  if (typeof renderer.uidMap !== "string" || typeof browser.uidMap !== "string") return undefined;
  return renderer.uidMap !== browser.uidMap;
}

/**
 * Whether the renderer's namespaces are the setuid helper's: a PID namespace of its own in the
 * browser's user namespace, with the helper next to the browser. On a kernel without user
 * namespaces, the helper is the only way Chromium sets up its sandbox, and Chromium does not start
 * without one (launch.ts refuses every switch that turns it off): there the PID namespace is
 * enough, and before Linux 4.1, which shows no NSpid, nothing more is asked.
 */
function underHelper(renderer: ProcessView, browser: ProcessView, host: Host): boolean {
  const { pidDepth: own } = renderer;
  const { pidDepth: outer } = browser;
  // a PID namespace of its own: true or false where both depths are read, else undefined
  const ownPids = own === undefined || outer === undefined ? undefined : own > outer;
  if (kernelWithoutUserNamespaces(renderer, browser, host)) return ownPids ?? true;
  return host.helper && ownPids === true;
}

/** The layers of one renderer, read against the browser that started it. */
function layersOf(renderer: ProcessView, browser: ProcessView, host: Host): SandboxLayers {
  const userNamespace = ownUserNamespace(renderer, browser, host);
  if (userNamespace === undefined) return "unknown";
  const own = ownFilter(renderer, browser);
  if (userNamespace) {
    if (own === undefined) return "unknown";
    return own ? "namespaces+seccomp" : "namespaces";
  }
  if (!underHelper(renderer, browser, host)) return "unknown";
  // the first layer is read as the helper's, whatever can be told of the filter
  if (own === undefined) return "setuid+unknown";
  return own ? "setuid+seccomp" : "setuid";
}

/**
 * The layers from the processes Chromium names: those of every renderer, when they agree, else
 * unknown.
 * @internal exported for its tests
 */
export async function layersFrom(
  processes: readonly { type: string; id: number }[],
  reader: ProcessReader = SYSTEM,
): Promise<SandboxLayers> {
  if (reader.platform === "darwin") return "seatbelt";
  if (reader.platform === "win32") return "windows";
  if (reader.platform !== "linux") return "unknown";
  const browserPid = processes.find((p) => p.type === "browser")?.id;
  const rendererPids = processes.filter((p) => p.type === "renderer").map((p) => p.id);
  if (browserPid === undefined || rendererPids.length === 0) return "unknown";
  const browser = await viewOf(browserPid, reader);
  if (browser === undefined) return "unknown";
  const host: Host = {
    helper: await hasHelper(browserPid, reader),
    noOwnUidMap: (await reader.read("/proc/self/uid_map")) === null,
  };
  const found = new Set<SandboxLayers>();
  for (const pid of rendererPids) {
    const renderer = await viewOf(pid, reader);
    found.add(renderer === undefined ? "unknown" : layersOf(renderer, browser, host));
  }
  const [only] = found;
  return found.size === 1 && only !== undefined ? only : "unknown";
}

/**
 * Reads the layers of `browser`'s sandbox from a renderer of its own: a blank page in a fresh
 * context, with JavaScript off, closed again.
 */
export async function sandboxLayers(
  browser: Browser,
  reader: ProcessReader = SYSTEM,
): Promise<SandboxLayers> {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const session = await browser.newBrowserCDPSession();
  try {
    await context.newPage();
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    return await layersFrom(processInfo, reader);
  } finally {
    await session.detach().catch(() => undefined);
    await context.close();
  }
}
