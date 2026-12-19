// The environment Chromium starts with. Playwright passes a launch's `env` to Chromium as it is, in
// place of the environment of Node.js, so the browser gets only the variables named here. The
// server's environment holds its configuration, and maybe secrets: a renderer or a crash dump would
// see them all. Other variables change how Chromium starts or what it loads, such as
// CHROME_DEVEL_SANDBOX, LD_PRELOAD, LD_LIBRARY_PATH or a proxy; none of them is named here.

/**
 * The variables Chromium takes from the environment of Node.js, each where it is set. Measured: the
 * headless shell starts and prints with none of them on macOS. Locale and time zone variables stay
 * out: Pagestone resolves a report's locale and time zone itself, never from the machine
 * (docs/concepts/locale.md).
 */
const INHERITED = [
  // fontconfig's cache and the user's fonts and font configuration, and NSS's database, are found
  // from the home folder; without it, Chromium falls back to the user's entry in the passwd file
  "HOME",
  // fontconfig's configuration, where the system keeps it outside /etc/fonts, as Nix does; without
  // it, fontconfig finds no fallback font there
  "FONTCONFIG_FILE",
  "FONTCONFIG_PATH",
  // fontconfig's cache, configuration and fonts of the user, where they are not under HOME
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  // Windows: system libraries such as Winsock fail in a process without it
  "SystemRoot",
] as const;

/**
 * The environment of a browser whose temporary folder is `temp`: the inherited variables of
 * `source` that are set, and TMPDIR. Chromium's own temporary files go into `temp`, so that the
 * removal of the browser's folder takes them too, also after a kill.
 */
export function browserEnvironment(source: NodeJS.ProcessEnv, temp: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of INHERITED) {
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  env.TMPDIR = temp;
  return env;
}
