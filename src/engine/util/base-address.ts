// The rule for a base address that links and `$id` values are built on. The branding settings
// docsUrl and schemaBaseUrl follow it, and so does buildSchemas for the base the server gives it.

/** What a base address must be, as the end of a message that names the setting. */
export const BASE_ADDRESS_RULE =
  "must be an absolute http or https address that ends with /, without a query, fragment or user.";

/**
 * `text` as a URL when it can be a base address, else undefined: absolute, http or https, ending
 * with `/`. A query or a fragment would be dropped from every address built on it, and a user name
 * or password would be shown in every link, so each is refused.
 */
export function baseAddress(text: string): URL | undefined {
  if (!URL.canParse(text) || !text.endsWith("/")) return undefined;
  const url = new URL(text);
  const plain = [url.search, url.hash, url.username, url.password].join("") === "";
  return plain && ["http:", "https:"].includes(url.protocol) ? url : undefined;
}
