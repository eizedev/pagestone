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
import { openApiDocument } from "./openapi.ts";
import type { ReadyState } from "./readiness.ts";
import { RenderTimes } from "./render-times.ts";
import type { Renderer } from "./render.ts";
import { folderReports } from "./reports.ts";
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

/** What the routes of a server share, with its jobs in `store`. */
export function routesOf(
  { settings, log, logo, signIn, docs, webhookKeys, webhookMeans }: Configured,
  folders: Folders,
  store: FolderStore,
  engine: ChromiumEngine,
  ready: Readonly<ReadyState>,
  slots: SlotLimits,
): Routes {
  const { branding } = settings;
  const renderer = rendererOf(logo, folders, engine, slots);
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
    // the spread above holds the settings of the start
    get settings() {
      return folders.settings;
    },
    folders,
    reports: folderReports(folders),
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
