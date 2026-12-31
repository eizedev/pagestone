// What the routes of a server share (Routes): its engine, its places, its jobs and webhooks, and what
// it serves, put together from what the server was configured with (start.ts).
import type { ChromiumEngine, Picture, Settings } from "../engine/index.ts";
import { callerOf, ownerOf, type SignIn } from "./auth/sign-in.ts";
import type { DocsSite } from "./docs.ts";
import { Examples } from "./examples.ts";
import type { Folders } from "./folders.ts";
import { Jobs } from "./jobs/jobs.ts";
import { logJob } from "./jobs/log.ts";
import type { FolderStore } from "./jobs/store.ts";
import type { Log } from "./log.ts";
import { openApiDocument, type Offered } from "./openapi.ts";
import type { ReadyState } from "./readiness.ts";
import { RenderTimes } from "./render-times.ts";
import type { Renderer } from "./render.ts";
import { ReportChanges } from "./reports/changes.ts";
import { allReports, folderReports } from "./reports/reports.ts";
import { Uploaded } from "./reports/uploaded.ts";
import { ReadingPlaces, UploadPlaces } from "./reports/places.ts";
import { ReportWatch } from "./reports/watch.ts";
import type { Routes } from "./routes.ts";
import { servedSchemas } from "./schemas.ts";
import { Slots, type SlotLimits } from "./slots.ts";
import type { SigningKey } from "./webhooks/keys.ts";
import type { SendMeans } from "./webhooks/send.ts";
import { webhooksOf } from "./webhooks/start.ts";

/** What a server is configured with once it may start. */
export interface Configured {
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

/** What every render shares: with the settings as the folders give them now, not at the start. */
function rendererOf(
  logo: Picture | undefined,
  folders: Folders,
  engine: ChromiumEngine,
  slots: SlotLimits,
): Renderer {
  return {
    engine,
    // read anew by each request: the folders may have changed since the last one
    get settings() {
      return folders.settings;
    },
    logo,
    slots: new Slots(slots),
    times: new RenderTimes(),
  };
}

/**
 * The examples of the start page, on a server without sign-in: whoever opens the page may print
 * them, so only where whoever reaches the server may render.
 */
function examplesOf(renderer: Renderer): Examples | undefined {
  const { startPage, examples } = renderer.settings.server;
  return startPage === "on" && examples === "on" ? new Examples(renderer) : undefined;
}

/** The jobs of a server, kept in `store`, and the webhooks that tell of them. */
function workOf(
  { settings, log, webhookKeys, webhookMeans }: Configured,
  store: FolderStore,
  renderer: Renderer,
): Pick<Routes, "jobs" | "webhooks"> {
  const using = { settings, log, means: webhookMeans };
  const webhooks = webhooksOf(webhookKeys, using, (id, webhook) => {
    jobs.recordWebhook(id, webhook).catch(() => undefined);
  });
  const onFinished = (record: Parameters<typeof logJob>[1]) => {
    logJob(log, record);
    webhooks?.enqueue(record);
  };
  const jobs = new Jobs({
    store,
    settings: settings.jobs,
    renderer,
    onFinished,
    onRemoved: (id) => webhooks?.drop(id),
  });
  return { jobs, webhooks };
}

/** What a server says of its interface: the OpenAPI document of what it offers, and the schemas. */
function described(
  { settings, signIn }: Configured,
  offered: Required<Offered>,
): Pick<Routes, "openapi" | "schemas"> {
  const { branding } = settings;
  const signedIn = signIn && { issuers: signIn.issuers !== undefined };
  return {
    openapi: openApiDocument(branding, signedIn, offered),
    schemas: servedSchemas(branding.schemaBaseUrl, offered.uploads),
  };
}

/** The reports of a server: the operator's, and those people upload where it can keep them. */
function reportsOf(
  folders: Folders,
  renderer: Renderer,
  signIn: boolean,
  log: Log,
): Pick<Routes, "reports" | "uploads"> {
  // whose a report is, only sign-in can tell
  if (folders.settings.storage.dir === "" || !signIn) {
    return { reports: folderReports(folders), uploads: undefined };
  }
  const uploaded = new Uploaded(folders.settings);
  const reading = new ReadingPlaces();
  const places = new UploadPlaces(renderer);
  const uploads = {
    changes: new ReportChanges(uploaded, folders, { reading, uploads: places }),
    places,
    watch: new ReportWatch(uploaded, folders, log),
  };
  return { reports: allReports(folders, uploaded, reading), uploads };
}

/** What the routes of a server share, with its jobs in `store`. */
export function routesOf(
  configured: Configured,
  folders: Folders,
  store: FolderStore,
  engine: ChromiumEngine,
  ready: Readonly<ReadyState>,
  slots: SlotLimits,
): Routes {
  const { settings, log, logo, signIn, docs } = configured;
  const renderer = rendererOf(logo, folders, engine, slots);
  const { jobs, webhooks } = workOf(configured, store, renderer);
  const examples = signIn === undefined ? examplesOf(renderer) : undefined;
  const { reports, uploads } = reportsOf(folders, renderer, signIn !== undefined, log);
  return {
    ...renderer,
    // the spread above holds the settings of the start
    get settings() {
      return folders.settings;
    },
    folders,
    reports,
    uploads,
    jobs,
    webhooks,
    ownerOf,
    callerOf,
    ready,
    ...described(configured, {
      docs: docs !== undefined,
      startPage: settings.server.startPage === "on",
      examples: examples !== undefined,
      webhooks: webhooks !== undefined,
      uploads: uploads !== undefined,
    }),
    docs,
    examples,
    log,
    signIn,
  };
}
