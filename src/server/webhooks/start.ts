// The webhooks of a server that starts (#36): the keys it reads while webhooks are on, and its
// deliveries. start.ts calls these; an unsigned webhook is never sent, so a server with webhooks
// on and no usable key does not start. Nor does one that anyone may have send webhooks to any host.
import {
  docsLink,
  sitePage,
  WEBHOOK_DOCS,
  type Branding,
  type Settings,
} from "../../engine/index.ts";
import type { JobWebhook } from "../jobs/store.ts";
import type { Log } from "../log.ts";
import type { SendMeans } from "./send.ts";
import { KeyFileError, readKeys, type SigningKey } from "./keys.ts";
import { Webhooks } from "./webhooks.ts";

/**
 * The keys that sign the webhooks while they are on, undefined while they are off, or why the
 * server does not start: webhooks that are on without a key, or a key file it cannot use.
 */
export async function webhookKeysOf(
  settings: Settings,
): Promise<readonly SigningKey[] | undefined | string> {
  const { enabled, keyFiles } = settings.webhooks;
  if (!enabled) return undefined;
  if (keyFiles.length === 0) {
    return "webhooks.enabled is true, but webhooks.keyFiles names no key to sign them with.";
  }
  try {
    return await readKeys(keyFiles);
  } catch (error) {
    if (error instanceof KeyFileError) return error.message;
    throw error;
  }
}

/**
 * Why the server does not start with webhooks open to anyone, or undefined: on a server without
 * sign-in that listens beyond loopback (`open`, on `host`), webhooks that may reach any public host
 * would let whoever reaches the server have it send signed requests anywhere
 * (rest-api.md#running-without-sign-in).
 */
export function openWebhooksProblem(
  settings: Settings,
  branding: Branding,
  { open, host }: { open: boolean; host: string },
): string | undefined {
  const { enabled, allowedHosts } = settings.webhooks;
  if (!open || !enabled || allowedHosts.length > 0) return undefined;
  const see = (page: string) => {
    const link = docsLink(branding, sitePage(page));
    return link === undefined ? "" : ` (${link})`;
  };
  return (
    `webhooks are on without sign-in, and ${host} may be reached from other machines: anyone ` +
    "who reaches the server could have it send signed POST requests to any public https address. " +
    `List the hosts that receive webhooks in webhooks.allowedHosts${see(WEBHOOK_DOCS)}, ` +
    `or set auth.tokens or auth.issuers${see("reference/tokens.md")}.`
  );
}

/** The deliveries of a server with `keys`, undefined while webhooks are off. */
export function webhooksOf(
  keys: readonly SigningKey[] | undefined,
  using: { settings: Settings; branding: Branding; log: Log; means: SendMeans | undefined },
  onChange: (jobId: string, webhook: JobWebhook) => void,
): Webhooks | undefined {
  if (keys === undefined) return undefined;
  const { settings, branding, log, means } = using;
  return new Webhooks({
    keys,
    userAgent: branding.webhookUserAgent,
    publicUrl: settings.server.publicUrl,
    log,
    onChange,
    ...(means === undefined ? {} : { means }),
  });
}
