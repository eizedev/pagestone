// The version of Pagestone, as every interface reports it: `pagestone --version`, the REST API's
// OpenAPI document.
import { readFileSync } from "node:fs";

/** The version of the package this file belongs to: package.json is two folders up in src/ and dist/. */
export function packageVersion(): string {
  const manifest = readFileSync(new URL("../../package.json", import.meta.url), "utf8");
  return (JSON.parse(manifest) as { version: string }).version;
}
