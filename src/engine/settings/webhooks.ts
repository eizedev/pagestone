// The webhook settings of the REST server (#36): whether a caller may give a job a webhook, the
// keys that sign it, and the hosts it may reach. The table of every setting is settings.ts; the
// server's deliveries use these (src/server/webhooks/).

/** The webhooks of the REST server: off by default, as decision 0002 says. */
export interface WebhookSettings {
  /** Whether a caller may give a job a webhook address. */
  readonly enabled: boolean;
  /**
   * The files of the Ed25519 private keys, made absolute by the check: the first signs, every other
   * one too.
   */
  readonly keyFiles: readonly string[];
  /** The host names a webhook may reach, on any port; empty for port 443 of any public one. */
  readonly allowedHosts: readonly string[];
}

/** No webhooks until the operator switches them on, and then to port 443 of any public address. */
export const WEBHOOK_DEFAULTS: WebhookSettings = {
  enabled: false,
  keyFiles: [],
  allowedHosts: [],
};

/** Where the webhook settings are explained. */
export const WEBHOOK_DOCS = "reference/webhooks.md#settings";

/** The most keys webhooks.keyFiles may name: the old and the new one, with room to spare. */
export const MAX_KEY_FILES = 4;

/** The most host names webhooks.allowedHosts, and server.allowedHosts, may name. */
export const MAX_ALLOWED_HOSTS = 256;

/** The longest address server.publicUrl may hold. */
const PUBLIC_URL_LENGTH = 2048;

/**
 * Whether `value` is an address callers reach the server at: http or https, without a user,
 * password, query or fragment. It may hold a path, for a server behind a proxy under a prefix.
 */
export function isPublicUrl(value: string): boolean {
  if (value.length > PUBLIC_URL_LENGTH || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    !value.includes("?") &&
    !value.includes("#")
  );
}
