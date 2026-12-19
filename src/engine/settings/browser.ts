// The print browser's settings: whether Pagestone installs a missing print browser by itself
// (decision 0007), and the layers of its sandbox it needs before it prints (decision 0008). The
// table of every setting is settings.ts.
import type { SandboxLevel } from "../pdf/chromium/sandbox-level.ts";

/** The print browser's settings. */
export interface BrowserSettings {
  /**
   * Whether a missing or outdated print browser is installed without asking: by the command line
   * at its first render, by the server at its start, before it reports ready.
   */
  readonly autoInstall: boolean;
  /**
   * `full`: the browser prints only with user namespaces and the seccomp-bpf filter of system
   * calls. `setuid`: also with its setuid helper, without that filter, on a host without them.
   */
  readonly sandbox: SandboxLevel;
}

/**
 * Nothing downloads unless the operator asks for it: in the terminal, or with this setting. The
 * whole sandbox unless the operator lowers it for a host that cannot give it.
 */
export const BROWSER_DEFAULTS: BrowserSettings = { autoInstall: false, sandbox: "full" };

/** Where the setting autoInstall is explained. */
export const BROWSER_DOCS = "reference/cli.md#the-print-browser";

/** Where the setting sandbox is explained. */
export const SANDBOX_DOCS = "concepts/printing.md#the-sandbox-level";
