// How the REST server starts and stops. It reads its settings (the configuration file PAGESTONE_CONFIG
// names, then the PAGESTONE_ variables), its branding among them, the operator's templates in
// templates.dir, the reports in reports.dir and the logo the branding names, and does not start on a wrong one. It refuses an address beyond loopback without sign-in
// (auth.tokens or auth.issuers, auth/sign-in.ts), unless the operator set server.allowUnauthenticated, and then warns that
// it runs open; it warns of each configured token that has expired too. It listens first, so
// /healthz answers at once, then starts the browser, installed first with browser.autoInstall
// (browser.ts); /readyz says ready once that passed its check. A browser that does not start ends
// the server. With webhooks on, it does not start without signing keys it can read, nor without
// sign-in beyond loopback while they may reach any host (webhooks/start.ts), nor while its browser
// may print without its syscall filter (sandbox.ts). Stopping (stop.ts) lets the renders that run
// finish, ends the webhooks' deliveries, stops the jobs and removes their PDFs, then closes the
// browser. It serves the docs of the image under /docs/ while the operator wants them (docs.ts).
// How long it waits for a request and for its answer to be taken, and how many connections it
// holds: connections.ts. From the moment its settings are read, everything it says goes through its
// log (log.ts): the problems of a wrong setting come first, before there is a log, as plain lines.
import type { Server } from "node:http";
import {
  builtinTemplates,
  bundledVersions,
  BLOCK_LIMITS,
  BrandingError,
  chromiumOptionsOf,
  createChromiumEngine,
  readBrandingLogo,
  readSettings,
  renamed,
  type ChromiumEngine,
  type Picture,
  type Settings,
} from "../engine/index.ts";
import {
  type SignIn,
  authOf,
  callerOf,
  expiredTokens,
  ownerOf,
  readyOf,
  signInOf,
} from "./auth/sign-in.ts";
import { publicResourceOf } from "./auth/resource.ts";
import { DOCS_DIR, docsWanted, readDocsSite, type DocsSite } from "./docs.ts";
import { Examples } from "./examples.ts";
import { Jobs } from "./jobs/jobs.ts";
import { logJob } from "./jobs/log.ts";
import { FolderError, FolderStore } from "./jobs/store.ts";
import { createLog, type Log, type LogStream } from "./log.ts";
import { openApiDocument } from "./openapi.ts";
import { servedSchemas } from "./schemas.ts";
import { startBrowser, startingState, type ReadyState } from "./readiness.ts";
import { BROWSER_STEPS, gatedEngine, prepareBrowser, type BrowserSteps } from "./browser.ts";
import { handle, type Routes } from "./routes.ts";
import { SETTINGS_EXIT_CODE, settingsOrExit, warnBroken, warnUnread } from "./settings.ts";
import { stopper } from "./stop.ts";
import { slotLimitsOf, type SlotsSource } from "./capacity.ts";
import { connectionsProblem, createHttpServer } from "./connections.ts";
import { RenderTimes } from "./render-times.ts";
import { Slots, type SlotLimits } from "./slots.ts";
import type { SigningKey } from "./webhooks/keys.ts";
import type { SendMeans } from "./webhooks/send.ts";
import { webhookKeysOf, webhooksOf } from "./webhooks/start.ts";
import { openSandboxWarning, warnUnseenProxy, warnWhileRunning } from "./sandbox.ts";
import { openServer } from "./open.ts";

/** The exit code of a server that could not listen or start its browser. */
export const START_EXIT_CODE = 1;

/** What the server is started with: the process's, or a test's. */
export interface StartOptions {
  readonly env: NodeJS.ProcessEnv;
  /** Where the log goes: standard error. */
  readonly stderr: LogStream;
  /** The print engine; by default a Chromium engine of its own. */
  readonly engine?: ChromiumEngine;
  /** The folder of the docs site; by default DOCS_DIR, where the image puts it. */
  readonly docsDir?: string;
  /**
   * How the print browser is found and installed: by default the folder of this process and
   * Playwright's installer, for the server's own Chromium engine.
   * @internal a test seam: the tests' installer downloads nothing.
   */
  readonly browserSteps?: BrowserSteps;
  /**
   * How webhooks reach the network; by default Node's https and DNS.
   * @internal a test seam: the tests' receiver is on loopback and speaks plain http.
   */
  readonly webhookMeans?: SendMeans;
  /**
   * Called with what the routes share once they are made.
   * @internal a test seam: the tests wait until a request joined the wait list or is being read,
   * rather than for a guessed time.
   */
  readonly onRoutes?: (routes: Routes) => void;
}

/** A server that listens. */
export interface RunningServer {
  /** The address it listens on, such as `http://127.0.0.1:8080`. */
  readonly url: string;
  /** Settles once the browser started: rejects with what stopped it, and the server is closed. */
  readonly ready: Promise<void>;
  /** Stops taking requests, lets those that run finish, then closes the browser. */
  close(): Promise<void>;
}

/**
 * The operator's logo the setting branding.logo names, read once with the image limits the renders
 * use, or the problem line of a logo file that cannot be used.
 */
async function logoOf(settings: Settings): Promise<{ logo: Picture | undefined } | BrandingError> {
  try {
    const limits = { ...BLOCK_LIMITS, ...settings.blockLimits };
    return { logo: await readBrandingLogo(settings.branding, limits) };
  } catch (error) {
    if (error instanceof BrandingError) return error;
    throw error;
  }
}

/** Listens on `port` and `host`, or rejects with the reason it cannot, such as a port in use. */
function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

/** The address a caller reaches the listening server at. */
function urlOf(server: Server): string {
  const address = server.address();
  if (address === null || typeof address === "string") return String(address);
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;
  return `http://${host}:${String(address.port)}`;
}

/** What a server is configured with once it may start. */
interface Configured {
  readonly settings: Settings;
  readonly log: Log;
  /** The operator's logo, read from the file branding.logo names. */
  readonly logo: Picture | undefined;
  readonly signIn: SignIn | undefined;
  /** The docs to serve, if the operator wants them and the installation has them. */
  readonly docs: DocsSite | undefined;
  /** What the `started` line says of them: `served`, `off`, or `none` where the site is missing. */
  readonly docsState: "served" | "off" | "none";
  /** The keys that sign the webhooks; undefined while they are off. */
  readonly webhookKeys: readonly SigningKey[] | undefined;
  readonly webhookMeans: SendMeans | undefined;
  /** The warning of a server open to anyone with its sandbox lowered, repeated while it runs. */
  readonly openSetuid: string | undefined;
}

/**
 * The settings, log and branding to serve with, or the exit code 2 after writing why the server
 * does not start: a wrong setting, a logo file it cannot use, an address it refuses, webhooks
 * that anyone may send to any host, or a lowered sandbox open to anyone.
 */
async function configured(options: StartOptions): Promise<Configured | typeof SETTINGS_EXIT_CODE> {
  const layers = await readSettings(options.env);
  const settings = await settingsOrExit(layers, options.env, options.stderr);
  if (settings === SETTINGS_EXIT_CODE) return SETTINGS_EXIT_CODE;
  const log = createLog(settings.log, options.stderr);
  warnUnread(log, layers);
  // written at every level but off: an operator who sees nothing else must see why
  const refuse = (msg: string, code?: string, docs?: string): typeof SETTINGS_EXIT_CODE => {
    log.write("error", "error", `The server does not start: ${msg}`, { code, docs }, true);
    return SETTINGS_EXIT_CODE;
  };
  warnBroken(log, settings);
  const logo = await logoOf(settings);
  if (logo instanceof BrandingError) return refuse(logo.message, logo.code);
  const signIn = signInOf(settings.auth, log, publicResourceOf(settings.server));
  if (signIn !== undefined && "problem" in signIn)
    return refuse(signIn.problem, "settings-invalid");
  const { host } = settings.server;
  // without sign-in, beyond loopback: refused, or allowed with a warning (open.ts)
  const opened = openServer(settings, signIn !== undefined);
  const { open, reach, problem } = opened;
  if (problem !== undefined) return refuse(problem, undefined, opened.docs);
  for (const { name, expires } of expiredTokens(signIn, new Date())) {
    log.write(
      "warn",
      "token_expired",
      `The token "${name}" expired after ${String(expires)}; it gets 401 until its entry is removed or renewed.`,
      { token: name },
      false,
    );
  }
  const connections = connectionsProblem(settings.server);
  if (connections !== undefined) return refuse(connections, "settings-invalid");
  const webhookKeys = await webhookKeysOf(settings);
  if (typeof webhookKeys === "string") return refuse(webhookKeys, "webhook-keys");
  if (open) {
    // allowed, and still worth a line at every level
    log.write(
      "warn",
      "no_sign_in",
      `The server runs without sign-in on ${host}: whoever reaches it can render, and it tells callers apart only by their address.`,
      { host },
      true,
    );
  }
  const { webhookMeans } = options;
  const docs = await docsOf(options, settings);
  warnUnseenProxy(log, settings, { signedIn: signIn !== undefined, reach });
  const openSetuid = openSandboxWarning(settings, reach);
  return { settings, log, ...logo, signIn, webhookKeys, webhookMeans, openSetuid, ...docs };
}

/**
 * The docs to serve: none while the operator does not want them, and none in an installation
 * without a site, such as one from npm.
 */
async function docsOf(
  options: StartOptions,
  settings: Settings,
): Promise<Pick<Configured, "docs" | "docsState">> {
  if (!docsWanted(settings.docs, renamed(settings.branding)))
    return { docs: undefined, docsState: "off" };
  const docs = await readDocsSite(options.docsDir ?? DOCS_DIR);
  return { docs, docsState: docs === undefined ? "none" : "served" };
}

/** The store of the jobs in jobs.dir, or the exit code after it logged why it cannot use it. */
async function openStore(
  settings: Settings,
  log: Log,
): Promise<FolderStore | typeof START_EXIT_CODE> {
  try {
    return await FolderStore.open(settings.jobs.dir === "" ? undefined : settings.jobs.dir);
  } catch (error) {
    return folderTrouble(error, log);
  }
}

/** Logs why the folder of jobs.dir cannot be used, and returns the exit code. */
function folderTrouble(error: unknown, log: Log): typeof START_EXIT_CODE {
  const reason =
    error instanceof FolderError
      ? error.message
      : `${(error as NodeJS.ErrnoException).code ?? "an error"}.`;
  log.write("error", "error", `The server cannot use the folder of jobs.dir: ${reason}`, {}, true);
  return START_EXIT_CODE;
}

/** What the routes of a server share, with its jobs in `store`. */
function routesOf(
  { settings, log, logo, signIn, docs, webhookKeys, webhookMeans }: Configured,
  store: FolderStore,
  engine: ChromiumEngine,
  ready: Readonly<ReadyState>,
  slots: SlotLimits,
): Routes {
  const { branding } = settings;
  const renderer = {
    engine,
    settings,
    logo,
    slots: new Slots(slots),
    times: new RenderTimes(),
  };
  const using = { settings, log, means: webhookMeans };
  const webhooks = webhooksOf(webhookKeys, using, (id, webhook) => {
    jobs.recordWebhook(id, webhook).catch(() => undefined);
  });
  const onFinished = (record: Parameters<typeof logJob>[1]) => {
    logJob(log, record);
    webhooks?.enqueue(record);
  };
  const onRemoved = (id: string) => {
    webhooks?.drop(id);
  };
  const startPage = settings.server.startPage === "on";
  // whoever opens the page may print them, so only where whoever reaches the server may render
  const offered = startPage && settings.server.examples === "on" && signIn === undefined;
  const examples = offered ? new Examples(renderer) : undefined;
  const jobs = new Jobs({ store, settings: settings.jobs, renderer, onFinished, onRemoved });
  return {
    ...renderer,
    jobs,
    webhooks,
    ownerOf,
    callerOf,
    ready,
    openapi: openApiDocument(branding, signIn && { issuers: signIn.issuers !== undefined }, {
      docs: docs !== undefined,
      startPage,
      examples: examples !== undefined,
      webhooks: webhooks !== undefined,
    }),
    schemas: servedSchemas(branding.schemaBaseUrl),
    docs,
    examples,
    log,
    signIn,
  };
}

/**
 * Starts the server, or writes why it does not to `stderr` and returns the exit code: 2 for a
 * wrong setting or an address it refuses, 1 when it cannot listen.
 */
export async function startServer(options: StartOptions): Promise<RunningServer | number> {
  const config = await configured(options);
  if (config === SETTINGS_EXIT_CODE) return SETTINGS_EXIT_CODE;
  const { settings, log } = config;
  // read before the server listens: a package without its manifests fails here, as it would without the builds
  const bundled = bundledVersions();
  const store = await openStore(settings, log);
  if (store === START_EXIT_CODE) return START_EXIT_CODE;
  // the server installs only the browser of its own Chromium engine; an engine given from
  // outside, such as a test's, brings its own
  const steps = options.browserSteps ?? (options.engine === undefined ? BROWSER_STEPS : undefined);
  const own = options.engine ?? createChromiumEngine(chromiumOptionsOf(settings));
  // requests wait behind the gate until the browser is prepared (browser.ts)
  const gate = steps === undefined ? undefined : gatedEngine(own);
  const engine = gate?.engine ?? own;
  const ready = startingState(engine, readyOf(config.signIn));
  const capacity = await slotLimitsOf(settings);
  const routes = routesOf(config, store, engine, ready, capacity.limits);
  options.onRoutes?.(routes);
  const server = createHttpServer(settings.server, log, (message, response) => {
    // a failure while answering a failure leaves nothing to tell: the connection ends
    handle(message, response, routes).catch(() => response.destroy());
  });
  const { port, host } = settings.server;
  try {
    await listen(server, port, host);
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? "an error";
    const msg = `The server cannot listen on ${host} port ${String(port)}: ${reason}.`;
    log.write("error", "error", msg, {}, true);
    await routes.jobs.close();
    await engine.close();
    return START_EXIT_CODE;
  }
  const stop = stopper(server, routes, settings.jobTimeoutMs);
  try {
    await store.claim();
  } catch (error) {
    // the reason first, then the stop's own line; a stop that fails as well changes no exit code
    const code = folderTrouble(error, log);
    await stop().catch(() => undefined);
    return code;
  }
  // the issuers are read once the server listens, so a server that cannot start asks none
  config.signIn?.issuers?.start();
  const url = urlOf(server);
  log.write("info", "started", "started", startedFields(url, config, capacity, bundled), true);
  const stopAll = warnWhileRunning(config.openSetuid, log, settings.server.host, stop);
  const prepare =
    steps &&
    (() => prepareBrowser({ settings, log, env: options.env }, steps).finally(() => gate?.open()));
  return { url, ...startBrowser(routes, ready, stopAll, prepare) };
}

/** The fields of the line that says the server started, at `url` (operations.md#events). */
function startedFields(
  url: string,
  { settings, log, docsState }: Configured,
  capacity: { limits: SlotLimits; source: SlotsSource },
  bundled: ReturnType<typeof bundledVersions>,
) {
  return {
    url,
    logLevel: settings.log.level,
    logFormat: log.format,
    logAddress: settings.log.address,
    auth: authOf(settings.auth),
    docs: docsState,
    webhooks: settings.webhooks.enabled ? "on" : "off",
    // the level browser.sandbox sets; the ready line names the layers the browser runs with
    sandboxLevel: settings.browser.sandbox,
    templates: ownTemplates(settings),
    reports: Object.keys(settings.reports.stored ?? {}).join(",") || "none",
    ...slotFields(capacity),
    // the libraries the package carries, which npm ls and npm audit cannot see
    ...bundled,
  };
}

/** The operator's own templates from templates.dir, as the start line names them: "none" without. */
function ownTemplates(settings: Settings): string {
  const builtin = builtinTemplates();
  const own = Object.keys(settings.templates.catalogue ?? builtin).filter(
    (name) => !Object.hasOwn(builtin, name),
  );
  return own.length === 0 ? "none" : own.join(",");
}

/** The start line's fields on the slots: how many, where the number came from, the wait list. */
function slotFields({ limits, source }: { limits: SlotLimits; source: SlotsSource }) {
  return { slots: limits.count, slotsFrom: source, waitList: limits.waitList };
}
