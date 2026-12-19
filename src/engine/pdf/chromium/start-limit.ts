// How long a browser may take to start and pass its check, by default: the engine's
// startTimeoutMs and the setting limits.browserStartMs. A start takes well under a second on a
// warm host; the default leaves room for a cold container on a slow disk. A module of its own, so
// the settings read it without loading Playwright.

/** The default of startTimeoutMs and limits.browserStartMs, in milliseconds. */
export const BROWSER_START_TIMEOUT_MS = 30_000;
