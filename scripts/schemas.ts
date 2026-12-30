// Writes the JSON Schemas into docs/schemas/, where the docs site publishes them at the default
// schema base (DEFAULT_SCHEMA_BASE). Their one source is src/engine/schema/, and for the
// configuration file src/engine/settings/; run
// `npm run schemas` after a change there. test/engine/schema.test.ts fails while a file is stale.
import { writeFile } from "node:fs/promises";
import { format, resolveConfig } from "prettier";
import {
  buildSchemas,
  DEFAULT_SCHEMA_BASE,
  DESCRIPTION_SCHEMA,
} from "../src/engine/schema/schemas.ts";
import { CONFIG_FILE, configSchema } from "../src/engine/settings/schema.ts";

/** The folder of the published schemas, from the repository root. */
export const SCHEMA_FOLDER = "docs/schemas/";

/** Each schema file's content: the schema with the default `$id`, formatted as Prettier does. */
export async function generate(): Promise<Record<string, string>> {
  const options = { ...(await resolveConfig(new URL(`../${SCHEMA_FOLDER}`, import.meta.url))) };
  // the schemas of the configuration file and of a report description are the operator's: published
  // here, never served
  const config = { ...configSchema(), $id: new URL(CONFIG_FILE, DEFAULT_SCHEMA_BASE).href };
  const [[name, schema]] = Object.entries(DESCRIPTION_SCHEMA) as [[string, object]];
  const description = { ...schema, $id: new URL(name, DEFAULT_SCHEMA_BASE).href };
  const all = { ...buildSchemas(), [CONFIG_FILE]: config, [name]: description };
  const files = Object.entries(all).map(async ([file, schema]) => [
    file,
    await format(JSON.stringify(schema), { ...options, parser: "json" }),
  ]);
  return Object.fromEntries(await Promise.all(files)) as Record<string, string>;
}

if (import.meta.main) {
  for (const [file, text] of Object.entries(await generate())) {
    await writeFile(new URL(`../${SCHEMA_FOLDER}${file}`, import.meta.url), text);
    console.log(`wrote ${SCHEMA_FOLDER}${file}`);
  }
}
