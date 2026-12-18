// How the REST server starts and stops. It reads its settings (the configuration file PAGESTONE_CONFIG
// names, then the PAGESTONE_ variables) and its branding, and does not start on a wrong one. It
// refuses an address beyond loopback without sign-in (auth.tokens, auth.ts), unless the operator
// set server.allowUnauthenticated; it warns of each configured token that has expired. It
// listens first, so /healthz answers at once, then starts the browser; /readyz says ready once
// that passed its check. A browser that does not start ends the
// server. Stopping lets the renders that run finish, then closes the browser.
import { createServer, type Server } from "node:http";
import { isIP } from "node:net";
import {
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
import { openApiDocument } from "./openapi.ts";
import type { ReadyState } from "./readiness.ts";
import { handle, type Routes } from "./routes.ts";
import { SETTINGS_EXIT_CODE, settingsOrExit } from "./settings.ts";
import { Slots } from "./slots.ts";

/** The exit code of a server that could not listen or start its browser. */
export const START_EXIT_CODE = 1;

/** How many renders run at once, until #33 sets it from the server's memory. */
const SLOTS = 1;

/** What the server is started with: the process's, or a test's. */
export interface StartOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly stderr: { write(text: string): unknown };
  /** The print engine; by default a Chromium engine of its own. */
  readonly engine?: ChromiumEngine;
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

/**
 * The settings and branding to serve with, or the exit code 2 after writing why the server does
 * not start: a wrong setting, a wrong branding variable, or an address it refuses.
 */
async function configured(options: StartOptions): Promise<
  | {
      settings: Settings;
      branding: Branding;
      logo: Picture | undefined;
      signIn: SignIn | undefined;
    }
  | typeof SETTINGS_EXIT_CODE
> {
  const settings = settingsOrExit(await readSettings(options.env), options.stderr);
  if (settings === SETTINGS_EXIT_CODE) return SETTINGS_EXIT_CODE;
  const branded = await brandingOf(options.env, settings);
  if (typeof branded === "string") {
    options.stderr.write(`The server does not start: ${branded}\n`);
    return SETTINGS_EXIT_CODE;
  }
  const signIn = signInOf(settings.auth.tokens);
  const { host, allowUnauthenticated } = settings.server;
  if (signIn === undefined && !isLoopback(host) && !allowUnauthenticated) {
    options.stderr.write(
      `The server does not start: it has no sign-in, and ${host} may be reached from other machines.\n` +
        "Set auth.tokens, listen on 127.0.0.1, or set server.allowUnauthenticated to true behind a proxy that signs callers in.\n",
    );
    return SETTINGS_EXIT_CODE;
  }
  for (const warning of expiredTokens(signIn, new Date())) options.stderr.write(warning);
  return { settings, ...branded, signIn };
}

/** How long past the time limit a stop waits for a connection before it ends it. */
const STOP_GRACE_MS = 5000;

/**
 * The stop of a listening server: once, however often it is called. It takes no new connection
 * and waits for the requests that run or wait, each at most the time limit; a connection still
 * open after the limit and STOP_GRACE_MS, such as a caller that never ends its body, is ended.
 */
function stopper(server: Server, engine: ChromiumEngine, limit: number): () => Promise<void> {
  let closing: Promise<void> | undefined;
  return () =>
    (closing ??= (async () => {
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
      await engine.close();
    })());
}

/**
 * Starts the server, or writes why it does not to `stderr` and returns the exit code: 2 for a
 * wrong setting or an address it refuses, 1 when it cannot listen.
 */
export async function startServer(options: StartOptions): Promise<RunningServer | number> {
  const config = await configured(options);
  if (config === SETTINGS_EXIT_CODE) return SETTINGS_EXIT_CODE;
  const { settings, branding, logo, signIn } = config;
  const engine = options.engine ?? createChromiumEngine();
  const ready: ReadyState = { browserStarted: false, stopping: false };
  const routes: Routes = {
    engine,
    settings,
    branding,
    logo,
    slots: new Slots(SLOTS),
    ready,
    openapi: openApiDocument(branding, signIn !== undefined),
    signIn,
  };
  const server = createServer((message, response) => {
    // a failure while answering a failure leaves nothing to tell: the connection ends
    handle(message, response, routes).catch(() => response.destroy());
  });
  const { port, host } = settings.server;
  try {
    await listen(server, port, host);
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? "an error";
    options.stderr.write(`The server cannot listen on ${host} port ${String(port)}: ${reason}.\n`);
    await engine.close();
    return START_EXIT_CODE;
  }
  const stop = stopper(server, engine, settings.jobTimeoutMs);
  // a stop asked for while the browser starts ends that start: no failure to report
  let stopping = false;
  const close = () => {
    stopping = true;
    ready.stopping = true;
    return stop();
  };
  const started = engine.start().then(
    () => {
      ready.browserStarted = true;
    },
    async (error: unknown) => {
      if (stopping) return;
      // the reason the browser did not start, even if the stop fails as well
      await stop().catch(() => undefined);
      const problem = describeError(error, branding);
      throw new Error(problem?.message ?? "The browser did not start.", { cause: error });
    },
  );
  return { url: urlOf(server), ready: started, close };
}
