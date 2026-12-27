// The examples that come with Pagestone (#695): each a render request in examples/, with its data
// beside it where a request reads it from a file. This list is the one place that names them: the
// command `example` writes their files, and the tests, the golden pages and the docs read the same
// files. examples/ lies beside src/ in a checkout and beside dist/ in the package, so one address
// finds it in both. The finished PDFs in it are for the docs and stay out of the package.
import { readFileSync } from "node:fs";
import { DEFAULT_SCHEMA_BASE } from "./branding.ts";
import type { RenderRequest } from "./schema/types.ts";

const FOLDER = new URL("../../examples/", import.meta.url);

/** An example: a request with its data files, which prints without a change. */
export interface Example {
  readonly name: string;
  /** One line: what it prints. */
  readonly text: string;
  /** The data set each file is the content of; the request names the data set without content. */
  readonly data: Readonly<Record<string, string>>;
  /** Each file and what it is, in the order a reader meets them. The request is `<name>.json`. */
  readonly files: Readonly<Record<string, string>>;
  /** It shows what prints with a warning, so a render that fails on warnings refuses it. */
  readonly warns?: true;
}

/** An example whose data stands in its request, so the request is its one file. */
const single = (name: string, text: string): Example => ({
  name,
  text,
  data: {},
  files: { [`${name}.json`]: "the request: data, report and template" },
});

/** Every example. The first is the showcase, which the command writes without a name. */
export const EXAMPLES: readonly [Example, ...Example[]] = [
  {
    name: "showcase",
    text: "a year of three solar parks: key figures, charts, a table and a design",
    data: { energy: "showcase.csv" },
    files: {
      "showcase.csv": "the data: energy per month and park",
      "showcase.json": "the request: the report and its design",
    },
  },
  single("report", "a support report on one page"),
  single("report-landscape", "a year of months in a pivot table, on a landscape page"),
  {
    ...single(
      "wide-tables",
      "amounts by month, too wide for the page: in smaller text, in parts and on a landscape page",
    ),
    warns: true,
  },
  single("sla", "a service level report with a cover"),
  single("invoice", "an invoice with line items and tax"),
  single("documentation", "a guide in numbered chapters"),
];

/**
 * The bytes of an example's file, as EXAMPLES names it. A request names its schema under
 * `schemaBase`, the installation's (`branding.schemaBaseUrl`), where an editor finds it.
 */
export function readExampleFile(file: string, schemaBase = DEFAULT_SCHEMA_BASE): Uint8Array {
  const bytes = readFileSync(new URL(file, FOLDER));
  if (schemaBase === DEFAULT_SCHEMA_BASE || !file.endsWith(".json")) return bytes;
  return Buffer.from(bytes.toString("utf8").replace(DEFAULT_SCHEMA_BASE, () => schemaBase));
}

/**
 * The request of an example, each data file as the inline content of its data set; its schema
 * under `schemaBase`, as readExampleFile names it.
 */
export function exampleRequest({ name, data }: Example, schemaBase?: string): RenderRequest {
  const text = (file: string) => Buffer.from(readExampleFile(file, schemaBase)).toString("utf8");
  const request = JSON.parse(text(`${name}.json`)) as RenderRequest;
  for (const set of request.data ?? []) {
    const file = data[set.name];
    if (file !== undefined) Object.assign(set, { content: text(file) });
  }
  return request;
}
