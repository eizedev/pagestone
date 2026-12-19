// What the tests of sign-in with an issuer's tokens share: an issuer's entry, a log that keeps its
// lines, started issuers and a clock the test moves.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type { IssuerEntry } from "../../../src/engine/index.ts";
import { issuersOf, type Issuers } from "../../../src/server/auth/issuers.ts";
import type { LocalIssuer } from "./issuer.ts";

/** The mapping of every test issuer: the group report-writers gives render, staff nothing. */
const MAP = { "report-writers": ["render"], staff: [] } as const;

export const entryOf = (local: LocalIssuer): IssuerEntry => ({
  issuer: local.issuer,
  audience: "pagestone",
  scopes: { claim: "groups", map: MAP },
});

/** A log that keeps its lines. */
export function testLog() {
  const lines: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  return {
    lines,
    write(level: string, event: string, _msg: string, fields: Record<string, unknown> = {}) {
      lines.push({ level, event, fields });
    },
  };
}

/** The issuers of `entries`, started. */
export function started(...args: Parameters<typeof issuersOf>): Issuers {
  const issuers = issuersOf(...args);
  issuers.start();
  return issuers;
}

/** Waits until the issuers that are not loaded are `expected`. */
export async function settled(issuers: Issuers, expected: string[] = []): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (JSON.stringify(issuers.notLoaded()) === JSON.stringify(expected)) return;
    await sleep(10);
  }
  assert.deepEqual(issuers.notLoaded(), expected);
}

/** A clock the test moves forward. */
export function clock() {
  const state = { offset: 0, now: () => Date.now() + state.offset };
  return state;
}
