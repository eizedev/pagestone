// The example requests in examples/ as the tests read them, with their data files as inline
// content. The docs show the same files, and the golden tests (test/golden/) print them.
import { readDataSets } from "../../../src/engine/data/sets.ts";
import { EXAMPLES, readExampleFile, type Example } from "../../../src/engine/examples.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { RenderRequest } from "../../../src/engine/schema/types.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";

/** The request of an example, each data file as the inline content of its data set. */
export function exampleRequest({ name, data }: Example): RenderRequest {
  const text = (file: string) => Buffer.from(readExampleFile(file)).toString("utf8");
  const request = JSON.parse(text(`${name}.json`)) as RenderRequest;
  for (const set of request.data ?? []) {
    const file = data[set.name];
    if (file !== undefined) Object.assign(set, { content: text(file) });
  }
  return request;
}

/** Each example request by its name. */
export const examples = (): Map<string, RenderRequest> =>
  new Map(EXAMPLES.map((example) => [example.name, exampleRequest(example)]));

/** The document of a request, with its locale and data sets, as renderPdf makes it. */
export function documentOf(request: RenderRequest): Promise<string> {
  const locale = resolveLocale(request.locale);
  const data = readDataSets(request.data, { timeZone: locale.timeZone });
  return renderDocument(request, { locale, data: (name) => data.get(name) });
}
