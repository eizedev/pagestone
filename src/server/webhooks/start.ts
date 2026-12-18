// The webhooks of a server that starts (#36): the keys it reads while webhooks are on, and its
// deliveries. start.ts calls these; an unsigned webhook is never sent, so a server with webhooks
// on and no usable key does not start.
import type { Branding, Settings } from "../../engine/index.ts";
import type { JobWebhook } from "../jobs/store.ts";
import type { Log } from "../log.ts";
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

/** The deliveries of a server with `keys`, undefined while webhooks are off. */
export function webhooksOf(
  keys: readonly SigningKey[] | undefined,
  { settings, branding, log }: { settings: Settings; branding: Branding; log: Log },
  onChange: (jobId: string, webhook: JobWebhook) => void,
): Webhooks | undefined {
  if (keys === undefined) return undefined;
  return new Webhooks({
    keys,
    userAgent: branding.webhookUserAgent,
    publicUrl: settings.server.publicUrl,
    log,
    onChange,
  });
}
