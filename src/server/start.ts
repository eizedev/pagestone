// How the REST server starts and stops. It reads its settings (the configuration file PAGESTONE_CONFIG
// names, then the PAGESTONE_ variables) and its branding, and does not start on a wrong one. It
// refuses an address beyond loopback without sign-in (auth.tokens, auth.ts), unless the operator
// set server.allowUnauthenticated, and warns of each configured token that has expired. It listens
// first, so /healthz answers at once, then starts the browser; /readyz says ready once that passed
// its check. A browser that does not start ends the
// server. Stopping lets the renders that run finish, stops the jobs and removes their PDFs, then
// closes the browser. It serves the docs of the image under /docs/ while the operator wants them
// (docs.ts). From the moment its settings are read, everything it says goes through its
// log (log.ts): the problems of a wrong setting come first, before there is a log, as plain lines.
import { createServer, type Server } from "node:http";
import { isIP } from "node:net";
import {
  bundledVersions,
  BLOCK_LIMITS,
  BrandingError,
  brandingFromEnvironment,
  createChromiumEngine,
  describeError,
  readBrandingLogo,
  readSettings,
  resolveBranding,
  type Branding,
  type ChromiumEngine,
  type Picture,
  type Settings,
} from "../engine/index.ts";
import { expiredTokens, signInOf, type SignIn } from "./auth.ts";
import { DOCS_DIR, docsWanted, readDocsSite, type DocsSite } from "./docs.ts";
import { Jobs } from "./jobs/jobs.ts";
import { logJob } from "./jobs/log.ts";
import { FolderError, FolderStore } from "./jobs/store.ts";
import { createLog, type Log, type LogStream } from "./log.ts";
import { openApiDocument } from "./openapi.ts";
import { servedSchemas } from "./schemas.ts";
import type { ReadyState } from "./readiness.ts";
import type { Said } from "./requests.ts";
import { handle, type Routes } from "./routes.ts";
import { SETTINGS_EXIT_CODE, settingsOrExit } from "./settings.ts";
import { slotLimitsOf, type SlotsSource } from "./capacity.ts";
import { RenderTimes } from "./render-times.ts";
import { Slots, type SlotLimits } from "./slots.ts";

/** The exit code of a server that could not listen or start its browser. */
export const START_EXIT_CODE = 1;

/** The owner of every job on a server without sign-in: the job id is the secret. */
const ANYONE = "anyone";

/** The owner of a request's jobs: the name of the token it signed in with, or without sign-in ANYONE. */
const ownerOf = (said: Said) => (said.caller === undefined ? ANYONE : `token:${said.caller}`);

/** What the server is started with: the process's, or a test's. */
export interface StartOptions {
  readonly env: NodeJS.ProcessEnv;
  /** Where the log goes: standard error. */
  readonly stderr: LogStream;
  /** The print engine; by default a Chromium engine of its own. */
  readonly engine?: ChromiumEngine;
  /** The folder of the docs site; by default DOCS_DIR, where the image puts it. */
  readonly docsDir?: string;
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
 * Whether `host` is reached only from this machine.
 * @internal exported for its test, which checks addresses a test machine cannot listen on.
 */
export function isLoopback(host: string): boolean {
  if (host.toLowerCase() === "localhost") return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  return isIP(host) === 6 && /^(::1|::ffff:127\.[\d.]+)$/i.test(host);
}

/**
 * The branding and the operator's logo, read once with the image limits the renders use, or the
 * problem line of a wrong branding variable or logo file.
 */
async function brandingOf(
  env: NodeJS.ProcessEnv,
  settings: Settings,
): Promise<{ branding: Branding; logo: Picture | undefined } | string> {
  try {
    const branding = resolveBranding(brandingFromEnvironment(env));
    const limits = { ...BLOCK_LIMITS, ...settings.blockLimits };
    return { branding, logo: await readBrandingLogo(branding, limits) };
  } catch (error) {
    if (error instanceof BrandingError) return error.message;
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
  readonly branding: Branding;
  readonly logo: Picture | undefined;
  readonly signIn: SignIn | undefined;
  /** The docs to serve, if the operator wants them and the installation has them. */
  readonly docs: DocsSite | undefined;
  /** What the `started` line says of them: `served`, `off`, or `none` where the site is missing. */
  readonly docsState: "served" | "off" | "none";
}

/**
 * The settings, log and branding to serve with, or the exit code 2 after writing why the server
 * does not start: a wrong setting, a wrong branding variable, or an address it refuses.
 */
async function configured(options: StartOptions): Promise<Configured | typeof SETTINGS_EXIT_CODE> {
  const settings = settingsOrExit(await readSettings(options.env), options.env, options.stderr);
  if (settings === SETTINGS_EXIT_CODE) return SETTINGS_EXIT_CODE;
  const log = createLog(settings.log, options.stderr);
  // written at every level but off: an operator who sees nothing else must see why
  const refuse = (msg: string, code?: string): typeof SETTINGS_EXIT_CODE => {
    log.write("error", "error", `The server does not start: ${msg}`, { code }, true);
    return SETTINGS_EXIT_CODE;
  };
  const branded = await brandingOf(options.env, settings);
  if (typeof branded === "string") return refuse(branded, "branding-invalid");
  const signIn = signInOf(settings.auth.tokens);
  const { host, allowUnauthenticated } = settings.server;
  if (signIn === undefined && !isLoopback(host) && !allowUnauthenticated) {
    return refuse(
      `it has no sign-in, and ${host} may be reached from other machines. ` +
        "Set auth.tokens, listen on 127.0.0.1, or set server.allowUnauthenticated to true behind a proxy that signs callers in.",
    );
  }
  for (const { name, expires } of expiredTokens(signIn, new Date())) {
    log.write(
      "warn",
      "token_expired",
      `The token "${name}" expired after ${String(expires)}; it gets 401 until its entry is removed or renewed.`,
      { token: name },
      false,
    );
  }
  return { settings, log, ...branded, signIn, ...(await docsOf(options, settings)) };
}

/**
 * The docs to serve: none while the operator does not want them, and none in an installation
 * without a site, such as one from npm.
 */
async function docsOf(
  options: StartOptions,
  settings: Settings,
): Promise<Pick<Configured, "docs" | "docsState">> {
  // the name as the operator set it: the resolved branding holds the default in its place
  const nameSet = brandingFromEnvironment(options.env).name !== undefined;
  if (!docsWanted(settings.docs, nameSet)) return { docs: undefined, docsState: "off" };
  const docs = await readDocsSite(options.docsDir ?? DOCS_DIR);
  return { docs, docsState: docs === undefined ? "none" : "served" };
}

/** How long past the time limit a stop waits for a connection before it ends it. */
const STOP_GRACE_MS = 5000;

/**
 * The stop of a listening server: once, however often it is called. It takes no new connection
 * and waits for the requests that run or wait, each at most the time limit; a connection still
 * open after the limit and STOP_GRACE_MS, such as a caller that never ends its body, is ended.
 * The `stopped` line says how long it took, or an `error` line why the browser did not close.
 */
function stopper(
  server: Server,
  { engine, jobs, log }: Pick<Routes, "engine" | "jobs" | "log">,
  limit: number,
): () => Promise<void> {
  let closing: Promise<void> | undefined;
  const stop = async () => {
    const closed = new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
    server.closeIdleConnections();
    const deadline = setTimeout(() => {
      server.closeAllConnections();
    }, limit + STOP_GRACE_MS);
    await closed;
    clearTimeout(deadline);
    try {
      await jobs.close();
    } finally {
      await engine.close();
    }
  };
  return () =>
    (closing ??= (async () => {
      const start = performance.now();
      try {
        await stop();
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        log.write("error", "error", `The server did not stop cleanly: ${reason}`, {}, true);
        throw error;
      }
      log.write("info", "info", "stopped", { ms: Math.round(performance.now() - start) }, true);
    })());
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
  { settings, log, branding, logo, signIn, docs }: Configured,
  store: FolderStore,
  engine: ChromiumEngine,
  ready: Readonly<ReadyState>,
  slots: SlotLimits,
): Routes {
  const renderer = {
    engine,
    settings,
    branding,
    logo,
    slots: new Slots(slots),
    times: new RenderTimes(),
  };
  const onFinished = (record: Parameters<typeof logJob>[1]) => {
    logJob(log, record);
  };
  return {
    ...renderer,
    jobs: new Jobs({ store, settings: settings.jobs, renderer, onFinished }),
    ownerOf,
    // without sign-in, callers take their turns by address
    callerOf: (message, said) =>
      said.caller === undefined ? (message.socket.remoteAddress ?? ANYONE) : ownerOf(said),
    ready,
    openapi: openApiDocument(branding, signIn !== undefined, { docs: docs !== undefined }),
    schemas: servedSchemas(branding.schemaBaseUrl),
    docs,
    log,
    signIn,
  };
}

/**
 * The browser's start on a listening server: ready once it passed its check, or the server stopped
 * and the reason why. A stop asked for while it starts ends that start, with no failure to report.
 */
function startBrowser(
  { engine, log, branding }: Routes,
  ready: ReadyState,
  stop: () => Promise<void>,
): Pick<RunningServer, "ready" | "close"> {
  let stopping = false;
  const close = () => {
    stopping = true;
    if (!ready.stopping) log.write("info", "info", "not ready: the server stops");
    ready.stopping = true;
    return stop();
  };
  const started = engine.start().then(
    () => {
      // a browser that started while the server stops makes it ready no more
      if (stopping) return;
      ready.browserStarted = true;
      log.write("info", "info", "ready: the browser started and passed its check");
    },
    async (error: unknown) => {
      if (stopping) return;
      const problem = describeError(error, branding);
      const msg = problem?.message ?? "The browser did not start.";
      log.write("error", "error", `The server stops: ${msg}`, { code: problem?.code }, true);
      // the reason the browser did not start, even if the stop fails as well
      await stop().catch(() => undefined);
      throw new Error(msg, { cause: error });
    },
  );
  return { ready: started, close };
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
  const engine = options.engine ?? createChromiumEngine();
  const ready: ReadyState = { browserStarted: false, stopping: false };
  const capacity = await slotLimitsOf(settings.concurrency);
  const routes = routesOf(config, store, engine, ready, capacity.limits);
  const server = createServer((message, response) => {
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
  const url = urlOf(server);
  const { level, address } = settings.log;
  const fields = {
    url,
    logLevel: level,
    logFormat: log.format,
    logAddress: address,
    docs: config.docsState,
    ...slotFields(capacity),
    // the libraries the package carries, which npm ls and npm audit cannot see
    ...bundled,
  };
  log.write("info", "info", "started", fields, true);
  return { url, ...startBrowser(routes, ready, stop) };
}

/** The start line's fields on the slots: how many, where the number came from, the wait list. */
function slotFields({ limits, source }: { limits: SlotLimits; source: SlotsSource }) {
  return { slots: limits.count, slotsFrom: source, waitList: limits.waitList };
}
