// The command `token new`: makes a static API token for the REST server (docs/reference/tokens.md)
// and prints it once, with the entry for auth.tokens that holds only its hash. The operator copies
// the entry into the configuration file; the command writes no file, reads no configuration and
// needs no network, so it runs anywhere.
import {
  expiresProblem,
  isExpired,
  nameProblem,
  newToken,
  SCOPES,
  TOKEN_NAME_LENGTH,
  tokenHash,
  type Scope,
  type TokenEntry,
} from "../engine/index.ts";
import type { Io } from "./commands.ts";
import { COMMAND } from "./name.ts";
import { EXIT_CODES, usageError, type ExitCode } from "./problems.ts";

/** The options of `token new`, as parsed. */
export interface TokenOptions {
  readonly name?: string;
  readonly scope?: readonly string[];
  readonly expires?: string;
  readonly json?: boolean;
}

const USAGE = `Run "${COMMAND} token new --help" for the options.`;

const isScope = (scope: string): scope is Scope => (SCOPES as readonly string[]).includes(scope);

/** The entry the options describe, or a usage error that says what is wrong with them. */
function entryOf(
  { name, scope = [], expires }: TokenOptions,
  now: Date,
): Omit<TokenEntry, "sha256"> {
  if (name === undefined) throw usageError("Give the token a name with --name.", USAGE);
  if (nameProblem(name) !== undefined) {
    const most = String(TOKEN_NAME_LENGTH);
    throw usageError(`The name must be one printable line of at most ${most} characters.`, USAGE);
  }
  if (scope.length === 0) throw usageError("Give at least one --scope.", USAGE);
  const unknown = scope.find((each) => !isScope(each));
  if (unknown !== undefined) {
    throw usageError(`"${unknown}" is not a scope. The scopes are: ${SCOPES.join(", ")}.`, USAGE);
  }
  const scopes = [...new Set(scope.filter(isScope))];
  if (expires === undefined) return { name, scopes };
  if (expiresProblem(expires) !== undefined) {
    throw usageError("--expires takes a day written YYYY-MM-DD.", USAGE);
  }
  if (isExpired({ name, sha256: "", scopes, expires }, now)) {
    throw usageError(`${expires} has passed: the token would never be valid.`, USAGE);
  }
  return { name, scopes, expires };
}

/** Makes a token, writes it and its entry to standard output, and returns the exit code. */
export function tokenNew(options: TokenOptions, io: Io, now = new Date()): ExitCode {
  const fields = entryOf(options, now);
  const token = newToken();
  const entry: TokenEntry = {
    name: fields.name,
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
