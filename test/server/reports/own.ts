// What the tests of the uploaded reports share: a server with a folder for them, a static token or a
// person of a local issuer for each kind of caller, and the calls they make.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { newToken, tokenHash } from "../../../src/engine/index.ts";
import { monthly } from "../../engine/reports/own.ts";
import { waitFor } from "../../wait.ts";
import { entryOf } from "../auth/helpers.ts";
import { startIssuer, type LocalIssuer } from "../auth/issuer.ts";
import { httpClient, type Era } from "../../mcp/client.ts";
import { fakeEngine, linesOf, started, type FakeEngine, type Started } from "../helpers.ts";

/** The people of the tests, each with the groups of their token; `ci` has a static one. */
const PEOPLE = {
  alice: ["report-users"],
  bob: ["report-users"],
  carol: ["report-admins"],
  dave: ["report-writers"],
  nora: ["report-uploaders"],
} as const;

export type Person = keyof typeof PEOPLE | "ci";

/** The report with `title`, as somebody uploads it. */
export const titled = (title: string) => {
  const description = monthly();
  return { ...description, report: { ...description.report, title } };
};

export interface Uploading extends Started {
  /** The folder of storage.dir, and that of reports.dir. */
  readonly storage: string;
  readonly folder: string;
  /** The HTML of each print, in order. */
  readonly printed: string[];
  /** Sends a request as `person`; `body` goes as JSON. */
  readonly as: (person: Person, method: string, path: string, body?: unknown) => Promise<Response>;
  /** The Authorization header of `person`, for a client of its own. */
  readonly signedIn: (person: Person) => { authorization: string };
  /** Starts the server again on the same folders, with other settings if given. */
  again(env?: NodeJS.ProcessEnv): Promise<Uploading>;
  /** Starts a second server on the same folders. */
  beside(): Promise<Uploading>;
}

/** An answer as its status and body, or a problem as its status and code. */
export async function said(answer: Promise<Response> | Response): Promise<[number, unknown]> {
  const response = await answer;
  const text = await response.text();
  const body = text === "" ? undefined : (JSON.parse(text) as Record<string, unknown>);
  return [response.status, response.ok ? body : body?.code];
}

/** A token of each person, from `issuer`, and the static one of `ci`. */
async function tokensOf(issuer: LocalIssuer, ci: string): Promise<ReadonlyMap<Person, string>> {
  const tokens = new Map<Person, string>([["ci", ci]]);
  for (const [name, groups] of Object.entries(PEOPLE)) {
    const claims = { sub: `id-of-${name}`, preferred_username: name, groups };
    tokens.set(name as Person, await issuer.sign(claims));
  }
  return tokens;
}

/** Calls of `server`, with the token of the person who makes each. */
const callsOf =
  ({ server }: Started, tokens: ReadonlyMap<Person, string>): Uploading["as"] =>
  (person, method, path, body) => {
    const authorization = `Bearer ${tokens.get(person) ?? ""}`;
    if (body === undefined) {
      return fetch(new URL(path, server.url), { method, headers: { authorization } });
    }
    return fetch(new URL(path, server.url), {
      method,
      headers: { authorization, "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  };

/** A fake engine that keeps the HTML of each print in `printed`. */
function keepingEngine(printed: string[]): FakeEngine {
  const engine = fakeEngine();
  const { print } = engine;
  engine.print = (html, job) => {
    printed.push(html);
    return print(html, job);
  };
  return engine;
}

/** A server that takes uploads, closed after the test, its folders removed. */
export async function uploading(
  t: Pick<TestContext, "after">,
  env: NodeJS.ProcessEnv = {},
): Promise<Uploading> {
  const root = mkdtempSync(join(tmpdir(), "pagestone-uploads-server-"));
  const [storage, folder] = [join(root, "storage"), join(root, "reports")];
  mkdirSync(storage);
  mkdirSync(folder);
  const issuer = await startIssuer("uploads");
  const ci = newToken();
  const token = { name: "ci", scopes: ["user"], sha256: tokenHash(ci).toString("base64url") };
  const auth = { allowInsecureIssuers: true, tokens: [token], issuers: [entryOf(issuer)] };
  const config = join(root, "config.json");
  writeFileSync(config, JSON.stringify({ auth }));
  const tokens = await tokensOf(issuer, ci);
  const servers: Started[] = [];
  t.after(async () => {
    for (const { server } of servers) await server.close();
    await issuer.close();
    rmSync(root, { recursive: true, force: true });
  });
  const start = async (more: NodeJS.ProcessEnv): Promise<Uploading> => {
    const printed: string[] = [];
    const settings = {
      PAGESTONE_CONFIG: config,
      PAGESTONE_LOG_FORMAT: "json",
      PAGESTONE_STORAGE_DIR: storage,
      PAGESTONE_REPORTS_DIR: folder,
      ...more,
    };
    const running = await started(settings, keepingEngine(printed));
    servers.push(running);
    await waitFor("the issuer's keys", () =>
      linesOf(running).some(({ event }) => event === "issuer_loaded"),
    );
    return Object.assign(running, {
      storage,
      folder,
      printed,
      as: callsOf(running, tokens),
      signedIn: (person: Person) => ({ authorization: `Bearer ${tokens.get(person) ?? ""}` }),
      beside: () => start(more),
      again: async (next: NodeJS.ProcessEnv = {}) => {
        await running.server.close();
        return start({ ...more, ...next });
      },
    });
  };
  return start(env);
}

/** An MCP client of `server`, signed in as `person`. */
export const clientOf = (server: Uploading, person: Person, era: Era = "modern") =>
  httpClient(new URL("/mcp", server.server.url), era, server.signedIn(person));
