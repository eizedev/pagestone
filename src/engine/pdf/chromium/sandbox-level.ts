// The layers of its sandbox Chromium must have before Pagestone prints, as the operator's setting
// browser.sandbox says (decision 0008). `full`, the default, refuses a browser that is read to lack
// user namespaces or the seccomp-bpf filter of system calls. A browser that runs with the setuid
// helper lacks user namespaces, so full refuses it too. `setuid` lets Chromium print with its
// setuid helper on a host whose kernel offers neither, without that filter, and is never the
// default. Neither level runs Chromium without a sandbox: Chromium refuses to start without one,
// and launch.ts refuses every switch that turns it off.
import { describeLayers, type SandboxLayers } from "./sandbox-layers.ts";

/** The values of browser.sandbox, the default first. */
export const SANDBOX_LEVELS = ["full", "setuid"] as const;

/** How much of its sandbox Chromium must have before Pagestone prints. */
export type SandboxLevel = (typeof SANDBOX_LEVELS)[number];

/**
 * The layers `full` refuses: those read to lack user namespaces or Chromium's filter. The setuid
 * helper replaces user namespaces, which full needs, so full refuses it whether or not the filter
 * could be read. Layers that cannot be read (`unknown`, such as a browser with user namespaces
 * whose filter cannot be told: before Linux 5.9, a container's seccomp profile hides it) are not
 * refused: Pagestone refuses what it has read, and reports `unknown` where it read nothing.
 */
const NOT_FULL: ReadonlySet<SandboxLayers> = new Set([
  "namespaces",
  "setuid",
  "setuid+seccomp",
  "setuid+unknown",
]);

/** The layers that are read to have Chromium's syscall filter, or the platform's own sandbox. */
const WITH_FILTER: ReadonlySet<SandboxLayers> = new Set([
  "namespaces+seccomp",
  "setuid+seccomp",
  "seatbelt",
  "windows",
]);

/** Why a browser with `layers` may not print at `level`, or undefined when it may. */
export function sandboxRefusal(layers: SandboxLayers, level: SandboxLevel): string | undefined {
  if (level !== "full" || !NOT_FULL.has(layers)) return undefined;
  return (
    `Chromium runs with ${describeLayers(layers)}, and the sandbox level full needs user ` +
    "namespaces and the seccomp-bpf filter of system calls. Allow both on the host. On a host " +
    "that cannot give Chromium user namespaces, set browser.sandbox to setuid " +
    "(PAGESTONE_BROWSER_SANDBOX=setuid) to print with its setuid helper, also where the kernel " +
    "has no seccomp-bpf filter. In a container, the helper also needs the capabilities " +
    "SYS_ADMIN and SYS_CHROOT and no no-new-privileges."
  );
}

/**
 * What an operator is warned of when the browser prints with `layers` the level cannot vouch for, or
 * undefined. At full: layers that could not be read, so full could not check them. At setuid: layers
 * that lack the syscall filter, or may lack it.
 */
export function sandboxWarning(layers: SandboxLayers, level: SandboxLevel): string | undefined {
  if (level === "full") {
    if (layers !== "unknown") return undefined;
    return (
      "The layers of the print browser's sandbox could not be read, so the sandbox level full " +
      "could not check them: it may run without user namespaces or without the seccomp-bpf " +
      "filter of system calls."
    );
  }
  if (WITH_FILTER.has(layers)) return undefined;
  const runs =
    layers === "unknown"
      ? "The layers of the print browser's sandbox could not be read, so it may run without the seccomp-bpf filter of system calls"
      : `The print browser runs with ${describeLayers(layers)}`;
  return (
    `${runs}, as browser.sandbox setuid allows. Without that filter, code that takes over a ` +
    "page can make every system call the kernel offers."
  );
}
