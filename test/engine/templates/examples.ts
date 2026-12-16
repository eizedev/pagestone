// The example requests in examples/, one for each built-in template, as the tests read them. The
// docs show the same files, and the golden tests (test/golden/) print them.
import { readdirSync, readFileSync } from "node:fs";
import { readDataSets } from "../../../src/engine/data/sets.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { RenderRequest } from "../../../src/engine/schema/types.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";

const EXAMPLES = new URL("../../../examples/", import.meta.url);

/** Each example request by its file name without `.json`. */
export function examples(): Map<string, RenderRequest> {
  const names = readdirSync(EXAMPLES).filter((name) => name.endsWith(".json"));
  return new Map(
    names.map((name) => [
      name.slice(0, -".json".length),
      JSON.parse(readFileSync(new URL(name, EXAMPLES), "utf8")) as RenderRequest,
    ]),
  );
}

/** The document of a request, with its locale and data sets, as renderPdf makes it. */
export function documentOf(request: RenderRequest): Promise<string> {
  const locale = resolveLocale(request.locale);
  const data = readDataSets(request.data, { timeZone: locale.timeZone });
  return renderDocument(request, { locale, data: (name) => data.get(name) });
}
