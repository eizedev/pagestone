// Where the print browser lives, and whether the build this version needs is there. Pagestone keeps
// its browsers in a folder of its own, so that its install and its clean-up never touch the
// browsers of other tools (decision 0007). An operator who sets PLAYWRIGHT_BROWSERS_PATH names the
// folder instead, as the container image does. Playwright reads that variable once, when
// playwright-core is loaded, so this module sets it on import: every module that imports
// playwright-core imports this one first (test/engine/pdf/browsers-folder.test.ts checks it).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { COMMAND } from "../../branding.ts";

/** Playwright's name of the browser the engine starts. */
export const BROWSER = "chromium-headless-shell";

/** The file Playwright writes into a browser's folder once its install is complete. */
const COMPLETE = "INSTALLATION_COMPLETE";

/**
 * The folder for caches, as Playwright finds its own: under it, Playwright keeps `ms-playwright`,
 * and Pagestone `pagestone/browsers`.
 */
function cacheFolder(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  if (platform === "darwin") return join(homedir(), "Library", "Caches");
  if (platform === "win32") return env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
  return env.XDG_CACHE_HOME || join(homedir(), ".cache");
}

/** The folder of the print browser, and whether it is Pagestone's own. */
export interface BrowsersFolder {
  readonly path: string;
  /** True for Pagestone's own folder; false when PLAYWRIGHT_BROWSERS_PATH names one. */
  readonly own: boolean;
}

/**
 * The folder of the print browser by `env`: the one PLAYWRIGHT_BROWSERS_PATH names, else
 * Pagestone's own. A relative path is taken from where Playwright takes it, the folder npm started
 * in or the current one; `0` is Playwright's folder inside its package.
 * @internal exported for its tests, which give each platform
 */
export function browsersFolderOf(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): BrowsersFolder {
  const given = env.PLAYWRIGHT_BROWSERS_PATH;
  if (given === undefined || given === "") {
    // named after the command, which stays the same on every installation (decision 0002)
    return { path: join(cacheFolder(env, platform), COMMAND, "browsers"), own: true };
  }
  if (given === "0") return { path: join(playwrightFolder(), ".local-browsers"), own: false };
  const path = isAbsolute(given) ? given : resolve(env.INIT_CWD || process.cwd(), given);
  return { path, own: false };
}

/** The folder of this process, chosen once, before playwright-core is loaded. */
const FOLDER = browsersFolderOf(process.env);
if (FOLDER.own) process.env.PLAYWRIGHT_BROWSERS_PATH = FOLDER.path;

/** The folder the print browser of this process is in. */
export const browsersFolder = (): BrowsersFolder => FOLDER;

/** The folder of the playwright-core package Pagestone pins. */
function playwrightFolder(): string {
  return dirname(createRequire(import.meta.url).resolve("playwright-core/package.json"));
}

/** The build of the print browser that the pinned Playwright starts. */
export interface BrowserBuild {
  /** Such as `Chrome Headless Shell`. */
  readonly title: string;
  /** The browser's version, such as `159.0.8154.6`. */
  readonly version: string;
  /** Playwright's build number, which names its folder, such as `1255`. */
  readonly revision: string;
}

/**
 * The build the pinned Playwright names in its browsers.json.
 * @internal exported for its tests, which make folders with older builds of it
 */
export function browserBuild(): BrowserBuild {
  const list = JSON.parse(readFileSync(join(playwrightFolder(), "browsers.json"), "utf8")) as {
    browsers: { name: string; revision: string; browserVersion?: string; title?: string }[];
  };
  const found = list.browsers.find((browser) => browser.name === BROWSER);
  if (found === undefined) throw new Error(`playwright-core names no ${BROWSER}.`);
  return {
    title: found.title ?? BROWSER,
    version: found.browserVersion ?? "",
    revision: found.revision,
  };
}

/** The build as a reader sees it, such as `Chrome Headless Shell 159.0.8154.6 (build 1255)`. */
export const buildName = ({ title, version, revision }: BrowserBuild) =>
  `${title}${version === "" ? "" : ` ${version}`} (build ${revision})`;

/** Whether the build is there: `outdated` when only older builds of the print browser are. */
export type BrowserState = "installed" | "missing" | "outdated";

/** The print browser this version needs, where it is looked for, and whether it is there. */
export interface PrintBrowser {
  readonly build: BrowserBuild;
  readonly folder: BrowsersFolder;
  readonly state: BrowserState;
  /** The build numbers of older print browsers in the folder, newest first. */
  readonly older: readonly string[];
}

/** The start of the folder of each build of the print browser, as Playwright names them. */
const PREFIX = `${BROWSER.replaceAll("-", "_")}-`;

/** The print browser in `folder`, by default this process's. */
export function printBrowser(folder: BrowsersFolder = FOLDER): PrintBrowser {
  const build = browserBuild();
  const complete = (revision: string) =>
    existsSync(join(folder.path, `${PREFIX}${revision}`, COMPLETE));
  let names: string[] = [];
  try {
    names = readdirSync(folder.path);
  } catch {
    // a folder that does not exist yet holds no browser
  }
  const older = names
    .filter((name) => name.startsWith(PREFIX))
    .map((name) => name.slice(PREFIX.length))
    .filter((revision) => /^\d+$/.test(revision) && Number(revision) < Number(build.revision))
    .filter(complete)
    .sort((a, b) => Number(b) - Number(a));
  const state = complete(build.revision) ? "installed" : older.length > 0 ? "outdated" : "missing";
  return { build, folder, state, older };
}

/**
 * What a reader is told about a print browser that is not there, without the folder: an engine
 * message may reach a caller of the REST API, who must not learn the server's paths.
 */
export function missingMessage({ build, state, older }: PrintBrowser): string {
  const missing = `The print browser ${buildName(build)} is not installed.`;
  if (state !== "outdated") return missing;
  return `${missing} Only an older build (${older[0] ?? ""}) is there, from an earlier version.`;
}
