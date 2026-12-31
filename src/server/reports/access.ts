// Who may do what with an uploaded report (docs/concepts/uploaded-reports.md#who-may-do-what): the one
// place that decides it, for REST and MCP alike. First comes whether the caller sees the report at
// all: one they do not see gets the answer of a name nobody has. Only then whether they may do more.
import type { Found, ReportState, Scope, StoredVersion } from "../../engine/index.ts";

/** Who asks for a report. */
export interface ReportCaller {
  /** Who the caller is, as the owner of the jobs they create and the reports they upload (Routes.ownerOf). */
  readonly owner: string;
  /** What to show of them to others: a user name or the name of a token. */
  readonly name?: string | undefined;
  /** What their token allows; on a server without sign-in, what everyone may do. */
  readonly scopes: ReadonlySet<Scope>;
  /** Whether a static token signed in: whoever has it is the same caller. */
  readonly byToken: boolean;
  /** Runs `step` once their request is answered or they left; at once when they did already. */
  readonly onLeft: (step: () => void) => void;
  /** Runs `step` once that is so and all the work for the request has ended too. */
  readonly onOver: (step: () => void) => void;
}

/**
 * What a report is to a caller. `private` is another's private report, or any of another in the trash,
 * to who manages reports: they learn its name, whose it is and whether it prints, and may delete it or bring it
 * back.
 */
export type Standing = "own" | "shared" | "private" | "none";

/** What a caller wants to do with a report they see. */
export type Action = "read" | "change" | "share" | "delete";

/** Whether `caller` manages reports, and so learns who uploaded another's. */
export const manages = ({ scopes }: ReportCaller): boolean => scopes.has("reports:manage");

/** Whether `caller` may read what they see: a token that only uploads reads nothing. */
export const reads = (caller: ReportCaller): boolean =>
  caller.scopes.has("render") || manages(caller);

/** What the report of `found` is to `caller`; `none` for a free name too. */
export function standingOf({ report, unread }: Found, caller: ReportCaller): Standing {
  if (report === undefined) return unread !== undefined && manages(caller) ? "private" : "none";
  if (report.owner.key === caller.owner) return "own";
  if (report.shared && report.trashedAt === undefined && reads(caller)) return "shared";
  return manages(caller) ? "private" : "none";
}

/**
 * The versions of the report of `found` for who has this `standing`. Sharing shows the newest version
 * and what comes after it: what the owner took out before stays theirs.
 */
export function versionsFor({ report }: Found, standing: Standing): readonly StoredVersion[] {
  const { versions = [], sharedFrom = 1 } = report ?? {};
  return standing === "own" ? versions : versions.filter(({ version }) => version >= sharedFrom);
}

/** Whether `caller`, to whom a report is `standing`, may do `action` to it. */
export function may(
  action: Action,
  standing: Standing,
  caller: ReportCaller,
  othersMayChange: boolean,
): boolean {
  if (standing === "none") return false;
  if (standing === "private") return action === "delete";
  const { scopes } = caller;
  const own = standing === "own";
  switch (action) {
    case "read":
      return reads(caller);
    case "change":
      return manages(caller) || (scopes.has("reports:change") && (own || othersMayChange));
    case "share":
      return manages(caller) || (scopes.has("reports:change") && own);
    case "delete":
      return manages(caller) || (scopes.has("reports:delete") && own);
  }
}

/**
 * The owner of a report as people read it: the name the sign-in gave, else the subject of an issuer's
 * token, which may say nothing to anyone.
 */
export function ownerLabel({ key, name }: ReportState["owner"]): string {
  if (name !== undefined) return name;
  const rest = key.slice(key.indexOf(":") + 1);
  return key.startsWith("oidc:") ? String((JSON.parse(rest) as unknown[])[1]) : rest;
}
