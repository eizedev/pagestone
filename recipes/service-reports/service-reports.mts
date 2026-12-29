// Prints one service report per customer for a month: it checks customers.csv and availability.csv,
// says whether the target was met, and calls Pagestone with the report reports/service-report.json.
// https://pagestone.dev/recipes/service-reports/ says how to use it. It needs Node.js and nothing
// else, so it also runs in Pagestone's container image.
//
//   node service-reports.mts 2026-11     writes pdfs/2026-11/<customer>.pdf; without a month, it
//                                        takes the last one
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

/** The language of the month's name. The words of the report are in reports/service-report.json. */
const LANGUAGE = "en-GB";

/** A row of a CSV file, by its column names. */
type Row = Record<string, string>;

/** A request that names a report and gives its values and data. */
export interface ReportRequest {
  readonly schemaVersion: 1;
  readonly report: "service-report";
  readonly values: Readonly<Record<string, string>>;
  readonly data: readonly { name: string; format: "json"; content: string }[];
}

/**
 * The rows of a CSV file with commas between its fields and quotes where needed. A file that lacks a
 * column stops the script: an empty file or a web page must not pass for data.
 */
function readCsv(folder: string, file: string, columns: readonly string[]): Row[] {
  let text: string;
  try {
    // Excel's plain "CSV" is not UTF-8, and its umlauts would print as question marks
    text = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(join(folder, file)));
  } catch (error) {
    throw new Error(`${file} cannot be read as UTF-8 text.`, { cause: error });
  }
  if (text.trim() === "") throw new Error(`${file} is empty.`);
  const [heading = [], ...rows] = text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) =>
      [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)].map(
        ([, quoted, plain]) => quoted?.replaceAll('""', '"') ?? plain ?? "",
      ),
    );
  const missing = columns.filter((column) => !heading.includes(column));
  if (missing.length > 0)
    throw new Error(`${file} has no column ${missing.join(", ")}. Its first line names them.`);
  return rows.map((fields, index) => {
    if (fields.length !== heading.length)
      throw new Error(`${file}: row ${String(index + 1)} does not have one value per column.`);
    return Object.fromEntries(heading.map((name, column) => [name, fields[column] ?? ""]));
  });
}

/**
 * A percentage such as 99.95, as the report prints it: with up to three digits after the point.
 * More are cut off and never rounded up: 99.8999 must not print as 99.9 % beside a target it missed.
 */
function percent(text: string, what: string): string {
  if (!/^\d{1,3}(\.\d+)?$/.test(text) || Number(text) > 100)
    throw new Error(`${what}: "${text}" is no percentage, such as 99.95.`);
  return text.replace(/(\.\d{3})\d+$/, "$1");
}

/** Refuses outages or minutes that are blank or below zero: a fault of the export, not a figure. */
function checkAmount(text: string, what: string): void {
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`${what}: "${text}" is no number from 0 up.`);
}

/** Whether `month` is a month such as 2026-11 that has ended, in UTC. */
function isOver(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month < new Date().toISOString().slice(0, 7);
}

function lastMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1)).toISOString().slice(0, 7);
}

/** The months availability.csv has rows for and that are over, the newest first. */
export function finishedMonths(folder: string): string[] {
  const months = readCsv(folder, "availability.csv", ["month"]).map(({ month = "" }) => month);
  return [...new Set(months)].filter(isOver).sort().reverse();
}

/**
 * The request of each customer for a month, by the customer's id. It has all of them or throws. With
 * `only`, the id of one customer, it has that one, and wrong values of another do not matter.
 */
export function requestsOf(
  folder: string,
  month: string,
  only?: string,
): Map<string, ReportRequest> {
  const isAsked = (id = "") => only === undefined || id === only;
  if (!isOver(month)) throw new Error(`"${month}" is no month such as 2026-11 that is over.`);
  const customers = readCsv(folder, "customers.csv", ["id", "name", "services", "target"]);
  if (customers.length === 0) throw new Error("customers.csv names no customer.");
  const columns = ["month", "customer", "service", "availability", "outages", "downtime"];
  const rows = readCsv(folder, "availability.csv", columns).filter(
    (row) => row.month === month && isAsked(row.customer),
  );
  if (rows.length === 0) throw new Error(`availability.csv has no rows for ${month}.`);
  const unknown = rows.find(({ customer }) => !customers.some(({ id }) => id === customer));
  if (unknown)
    throw new Error(`availability.csv: "${String(unknown.customer)}" is not in customers.csv.`);

  const requests = new Map<string, ReportRequest>();
  for (const customer of customers) {
    const { id = "" } = customer;
    if (!isAsked(id)) continue;
    // the id becomes the name of a file
    if (!/^[a-z0-9-]+$/.test(id))
      throw new Error(`customers.csv: the id "${id}" may hold only a to z, 0 to 9 and "-".`);
    if (requests.has(id)) throw new Error(`customers.csv has the id "${id}" twice.`);
    const own = rows.filter((row) => row.customer === id);
    requests.set(id, requestOf(customer, own, month));
  }
  return requests;
}

/** The request of one customer, from their rows of the month. */
function requestOf(customer: Row, rows: readonly Row[], month: string): ReportRequest {
  const { id = "", name = "", services = "", target = "" } = customer;
  const promised = services.split(";").map((service) => service.trim());
  if ([name.trim(), ...promised].includes(""))
    throw new Error(`customers.csv: the name or a service of ${id} is blank.`);
  const table = rows.map(({ service = "", availability = "", outages = "", downtime = "" }) => ({
    service: service.trim(),
    availability: percent(availability, `${id}, ${month}, ${service}, availability`),
    outages,
    downtime,
  }));
  // without the row of a service, a missed target could look met
  const listed = (names: string[]) => names.sort().join(", ");
  const expected = listed(promised);
  const found = listed(table.map(({ service }) => service));
  if (found !== expected)
    throw new Error(
      `${id}, ${month}: availability.csv needs one row for each of ${expected}. It has: ${found || "none"}.`,
    );
  const lowest = Math.min(
    ...table.map(({ service, availability, outages, downtime }) => {
      const where = `${id}, ${month}, ${service}`;
      checkAmount(outages, `${where}, outages`);
      checkAmount(downtime, `${where}, downtime`);
      return Number(availability);
    }),
  );
  const period = new Intl.DateTimeFormat(LANGUAGE, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
  const agreed = percent(target, `${id}, target`);
  // a target that is cut off could be met by less than was agreed
  if (agreed !== target)
    throw new Error(`${id}, target: "${target}" has more than three digits after the point.`);
  const status = lowest >= Number(agreed) ? "met" : "missed";
  return {
    schemaVersion: 1,
    report: "service-report",
    values: { customer: name, period, target, lowest: String(lowest), status },
    data: [{ name: "services", format: "json", content: JSON.stringify(table) }],
  };
}

/** Prints a request to `file` with the `pagestone` of this computer or container. */
function print(request: ReportRequest, reports: string, file: string): boolean {
  const { error, status } = spawnSync(
    "pagestone",
    ["render", "-", "--output", file, "--fail-on", "warning"],
    {
      input: JSON.stringify(request),
      stdio: ["pipe", "inherit", "inherit"],
      env: { ...process.env, PAGESTONE_REPORTS_DIR: reports },
    },
  );
  if (error) throw new Error(`pagestone does not start: ${error.message}`, { cause: error });
  return status === 0;
}

function main(folder: string, month: string): void {
  // it throws on wrong data, before anything an earlier run printed is touched
  const requests = requestsOf(folder, month);
  const target = join(folder, "pdfs", month);
  mkdirSync(target, { recursive: true });
  for (const [id, request] of requests) {
    const file = `pdfs/${month}/${id}.pdf`;
    const pdf = join(target, `${id}.pdf`);
    // a print that breaks off must not damage the PDF of an earlier run
    const part = `${pdf}.part`;
    if (print(request, join(folder, "reports"), part)) {
      renameSync(part, pdf);
      console.log(file);
    } else {
      rmSync(part, { force: true });
      const earlier = existsSync(pdf) ? " The PDF there is from an earlier run." : "";
      console.error(`${file} was not printed.${earlier}`);
      process.exitCode = 1;
    }
  }
}

if (import.meta.main) {
  try {
    // a pipeline passes an empty month when nobody chose one
    main(import.meta.dirname, process.argv[2] || lastMonth());
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
