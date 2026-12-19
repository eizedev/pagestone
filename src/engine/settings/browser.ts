// The print browser's settings: whether Pagestone installs a missing print browser by itself
// (decision 0007). The table of every setting is settings.ts.

/** The print browser's settings. */
export interface BrowserSettings {
  /**
   * Whether a missing or outdated print browser is installed without asking: by the command line
   * at its first render, by the server at its start, before it reports ready.
   */
  readonly autoInstall: boolean;
}

/** Nothing downloads unless the operator asks for it: in the terminal, or with this setting. */
export const BROWSER_DEFAULTS: BrowserSettings = { autoInstall: false };

/** Where the setting is explained. */
export const BROWSER_DOCS = "reference/cli.md#the-print-browser";
