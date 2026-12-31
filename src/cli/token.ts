// The command `token new`: makes a static API token for the REST server (docs/reference/tokens.md)
// and prints it once, with the entry for auth.tokens that holds only its hash. The operator copies
// the entry into the configuration file; the command writes no file, reads no configuration and
// needs no network, so it runs anywhere.
import {
  expiresProblem,
  GRANTS,
  isExpired,
  isGrant,
  nameProblem,
  newToken,
  TOKEN_NAME_LENGTH,
  tokenHash,
  type TokenEntry,
} from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { EXIT_CODES, usageError, type ExitCode } from "./problems.ts";

/** The options of `token new`, as parsed. */
export interface TokenOptions {
  readonly name?: string;
  readonly owner?: string;
  readonly scope?: readonly string[];
  readonly expires?: string;
  readonly json?: boolean;
}

const USAGE = `Run "${COMMAND} token new --help" for the options.`;

/** The entry the options describe, or a usage error that says what is wrong with them. */
function entryOf(
  { name, owner, scope = [], expires }: TokenOptions,
  now: Date,
): Omit<TokenEntry, "sha256"> {
  if (name === undefined) throw usageError("Give the token a name with --name.", USAGE);
  for (const [field, value] of Object.entries({ name, owner })) {
    if (value === undefined || nameProblem(value) === undefined) continue;
    const rule = `one printable line of at most ${String(TOKEN_NAME_LENGTH)} characters`;
    throw usageError(`The ${field} must be ${rule}.`, USAGE);
  }
  if (scope.length === 0) throw usageError("Give at least one --scope.", USAGE);
  const unknown = scope.find((each) => !isGrant(each));
  if (unknown !== undefined) {
    throw usageError(
      `"${unknown}" is not a scope or a set. They are: ${GRANTS.join(", ")}.`,
      USAGE,
    );
  }
  const scopes = [...new Set(scope.filter(isGrant))];
  const entry = { name, ...(owner === undefined ? {} : { owner }), scopes };
  if (expires === undefined) return entry;
  if (expiresProblem(expires) !== undefined) {
    throw usageError("--expires takes a day written YYYY-MM-DD.", USAGE);
  }
  if (isExpired({ ...entry, sha256: "", expires }, now)) {
    throw usageError(`${expires} has passed: the token would never be valid.`, USAGE);
  }
  return { ...entry, expires };
}

/** Makes a token, writes it and its entry to standard output, and returns the exit code. */
export function tokenNew(options: TokenOptions, io: Io, now = new Date()): ExitCode {
  const fields = entryOf(options, now);
  const token = newToken();
  const entry: TokenEntry = {
    name: fields.name,
    ...(fields.owner === undefined ? {} : { owner: fields.owner }),
    sha256: tokenHash(token).toString("base64url"),
    scopes: fields.scopes,
    ...(fields.expires === undefined ? {} : { expires: fields.expires }),
  };
  if (options.json === true) {
    io.stdout.write(`${JSON.stringify({ token, entry })}\n`);
    return EXIT_CODES.ok;
  }
  io.stdout.write(
    [
      "The token, shown only now. Give it to the client and keep it secret:",
      "",
      `  ${token}`,
      "",
      "Add this entry to auth.tokens in the configuration file, then restart the server:",
      "",
      JSON.stringify(entry, null, 2),
      "",
    ].join("\n"),
  );
  return EXIT_CODES.ok;
}
