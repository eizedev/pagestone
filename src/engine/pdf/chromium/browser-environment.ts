// The environment Chromium starts with. Playwright passes a launch's `env` to Chromium as it is, in
// place of the environment of Node.js, so the browser gets only the variables named here. The
// server's environment holds its configuration, and maybe secrets: a renderer or a crash dump would
// see them all. No variable that names a library, a hook, a sandbox helper or a proxy is named
// here, such as LD_PRELOAD, LD_LIBRARY_PATH, CHROME_DEVEL_SANDBOX or HTTPS_PROXY. The ones named
// here point at data Chromium reads: fonts, font configuration and its certificate database.

/**
 * The variables Chromium takes from the environment of Node.js, each where it is set. Measured: the
 * headless shell starts and prints with none of them on macOS, and the golden tests pass with this
 * list on Linux. Locale and time zone variables stay out: Pagestone resolves a
 * report's locale and time zone itself, never from the machine (docs/concepts/locale.md). Chromium
 * still reads the system's zone; the drawing page, the one page that runs script, sets its own
 * (mermaid-page.ts).
 */
const INHERITED = [
  // fontconfig finds its cache and the user's fonts and font configuration from the home folder,
  // and NSS its certificate database
  "HOME",
  // fontconfig's configuration, for systems that keep it outside /etc/fonts, as Nix does
  "FONTCONFIG_FILE",
  "FONTCONFIG_PATH",
  // fontconfig's cache, configuration and fonts of the user, where they are not under HOME
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  // Windows, not measured: system libraries such as Winsock expect it in every process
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
