// A sample web application with a download of the monthly service report. The visitor's browser asks
// this backend, and the backend asks a running Pagestone server for the report by its name.
// https://pagestone.dev/recipes/web-application/ says how to run it. It needs Node.js 24.15 or later
// and lies beside service-reports.mts.
import { createServer, type RequestListener, type ServerResponse } from "node:http";
import { finishedMonths, requestsOf } from "./service-reports.mts";

/** Where the portal finds its data and Pagestone. */
export interface Portal {
  /** The folder of customers.csv and availability.csv. */
  readonly folder: string;
  readonly pagestone: string;
  /** The token Pagestone gave this application, once the server asks for one. */
  readonly token?: string | undefined;
  /** The customer who signed in. Take it from your sign-in, never from the address. */
  readonly customer: string;
}

function answer(response: ServerResponse, status: number, text: string, type = "text/plain"): void {
  response.writeHead(status, { "content-type": `${type}; charset=utf-8` }).end(text);
}

/** Answers `/` with a page of links and `/report?month=2026-11` with the PDF. */
export function portal(settings: Portal): RequestListener {
  return (request, response) => {
    respond(settings, request.url ?? "", response).catch((error: unknown) => {
      // the reason is for your log; the customer can only try again
      console.error(error);
      answer(response, 502, "The report could not be made. Please try again later.");
    });
  };
}

async function respond(settings: Portal, address: string, response: ServerResponse) {
  const [path, query] = address.split("?");
  const months = finishedMonths(settings.folder);
  if (path === "/") {
    const items = months.map(
      (month) => `<li>${month} <a href="/report?month=${month}">Download</a></li>`,
    );
    const page = `<!doctype html><title>Your reports</title><h1>Your reports</h1><ul>${items.join("")}</ul>`;
    answer(response, 200, page, "text/html");
    return;
  }
  const month = new URLSearchParams(query).get("month") ?? "";
  if (path === "/report" && months.includes(month)) await sendReport(settings, month, response);
  else answer(response, 404, "There is no such report.");
}

async function sendReport(
  { folder, pagestone, token, customer }: Portal,
  month: string,
  response: ServerResponse,
): Promise<void> {
  const report = requestsOf(folder, month, customer).get(customer);
  if (!report) throw new Error(`customers.csv has no customer "${customer}".`);
  const printed = await fetch(new URL("/v1/render", pagestone), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(report),
    // longer than the server's own limit of 60 s, so its answer comes first
    signal: AbortSignal.timeout(70_000),
  });
  if (printed.status === 429) {
    response.setHeader("retry-after", printed.headers.get("retry-after") ?? "10");
    answer(response, 503, "Many reports are being made. Please try again shortly.");
    return;
  }
  if (!printed.ok) throw new Error(`Pagestone: ${String(printed.status)} ${await printed.text()}`);
  const pdf = Buffer.from(await printed.arrayBuffer());
  response
    .writeHead(200, {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="service-report-${month}.pdf"`,
      "cache-control": "private, no-store",
    })
    .end(pdf);
}

if (import.meta.main) {
  // the sample has no sign-in: it answers this computer only, always as one customer
  const settings = {
    folder: import.meta.dirname,
    pagestone: process.env.PAGESTONE_URL ?? "http://127.0.0.1:8080",
    token: process.env.PAGESTONE_TOKEN,
    customer: "harbour",
  };
  createServer(portal(settings)).listen(3000, "127.0.0.1", () => {
    console.log("Open http://127.0.0.1:3000/");
  });
}
