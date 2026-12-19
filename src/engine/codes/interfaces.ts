// The codes of the REST server, its MCP endpoint and the command line themselves (entry.ts): sign-in,
// routes, the wait list, jobs, webhooks, files and arguments.
import { entry, inArea } from "./entry.ts";

const REPORT = "This is a bug. Report it with the request's id, or the command and the version.";

export const SERVER_CODES = inArea("server", "reference/rest-api.md#answers", {
  unauthenticated: entry(
    "critical",
    "The server has sign-in, and the request has no token, or an unknown or expired one.",
    "Send a valid token in the `Authorization` header.",
    { see: "reference/tokens.md#answers" },
  ),
  "insufficient-scope": entry(
    "critical",
    "The token lacks the scope the route needs. `scope` names it.",
    "Use a token with that scope.",
    { see: "reference/tokens.md#scopes" },
  ),
  "host-refused": entry(
    "critical",
    "A call to `/mcp` names a `Host` the server does not take.",
    "Set `server.publicUrl` to the address clients reach; a proxy passes on the `Host` the client sent.",
    { see: "reference/mcp.md#over-http" },
  ),
  "origin-refused": entry(
    "critical",
    "A call to /mcp carries an `Origin` header, as a web page's call does.",
    "Call `/mcp` from an MCP client, not from a web page.",
    { see: "reference/mcp.md#over-http" },
  ),
  "not-found": entry(
    "critical",
    "The server has no such path.",
    "Check the path against the routes.",
  ),
  "method-not-allowed": entry(
    "critical",
    "The route does not take the method. `Allow` names the methods it takes.",
    "Use a method the `Allow` header names.",
  ),
  "server-busy": entry(
    "critical",
    "The wait list has no room, the request could not finish in time, or a limit of the jobs is reached.",
    "Send it again after the seconds `Retry-After` names, or as a job.",
    { see: "reference/rest-api.md#the-time-limit" },
  ),
  "not-ready": entry(
    "fault",
    "The server does not take renders: its browser has not started, it stops, or no issuer's keys are read yet.",
    "Wait until `/readyz` answers `ready`.",
    { see: "reference/rest-api.md#routes" },
  ),
  stopping: entry("fault", "The server is stopping.", "Send the request again once it is back."),
  "sign-in-unavailable": entry(
    "fault",
    "The keys of the token's issuer have not been read yet.",
    "Send the request again after the seconds `Retry-After` names.",
    { see: "reference/tokens.md#the-issuers-keys" },
  ),
  "job-not-found": entry(
    "critical",
    "No such job of the caller: it does not exist, has expired or is another caller's.",
    "Check the id; a finished job is removed after `jobs.ttlMs`.",
    { see: "reference/rest-api.md#jobs" },
  ),
  "job-not-finished": entry(
    "critical",
    "The job has no PDF yet: it waits or renders.",
    "Ask for its status again after the seconds `Retry-After` names.",
    { see: "reference/rest-api.md#jobs" },
  ),
  "job-no-result": entry(
    "critical",
    "The job has no PDF: it failed or was cancelled. Its status has the problem.",
    "Read the job's problem, fix the request and start a new job.",
    { see: "reference/rest-api.md#jobs" },
  ),
  "jobs-store-full": entry(
    "fault",
    "The job's PDF, or its request, finds no room in the jobs' storage.",
    "Remove finished jobs with `DELETE`, or ask the operator to raise `jobs.maxStoredBytes` or to check that `jobs.dir` has room and can be written.",
    { see: "reference/rest-api.md#jobs" },
  ),
  "webhooks-off": entry(
    "critical",
    "The job asks for a webhook, and the operator has not switched webhooks on.",
    "Leave out the `Webhook-Url` header and ask for the job's status instead.",
    { see: "reference/webhooks.md#asking-for-one" },
  ),
  "webhook-invalid": entry(
    "critical",
    "The webhook's address is not `https:`, holds a user name or password, is too long, or is an IP address a webhook never reaches.",
    "Give an `https` address without a user name or password, of at most 2048 characters.",
    { see: "reference/webhooks.md#asking-for-one" },
  ),
  "webhook-host-not-allowed": entry(
    "critical",
    "The operator allows only some webhook hosts, and this is not one of them.",
    "Use a host from `webhooks.allowedHosts`, or ask the operator to add it.",
    { see: "reference/webhooks.md#what-a-webhook-may-reach" },
  ),
  "tool-unknown": entry(
    "critical",
    "An MCP call names a tool the server does not offer.",
    "List the tools again; the job tools need the REST server.",
    { see: "reference/mcp.md#the-tools" },
  ),
  "schema-block-unknown": entry(
    "critical",
    "`get_schema` names a block type the schema does not have.",
    "Ask `get_schema` for the report schema, which lists the block types.",
    { see: "reference/mcp.md#the-tools" },
  ),
  internal: entry(
    "fault",
    "An error nobody planned for, in the server or the command line. It names only the kind of error.",
    REPORT,
  ),
});

/** What to do about a file problem of the command line. */
const FILE = "Check the path and the file's permissions.";

export const CLI_CODES = inArea("cli", "reference/cli.md#errors", {
  usage: entry(
    "critical",
    "An unknown command or option, a missing value, or a `--data` without a name or a file.",
    "Run the command with `--help` for its usage.",
  ),
  "code-unknown": entry(
    "critical",
    "The command `explain` names no code. The hint names the nearest codes.",
    "Give the code as an error or a warning names it.",
    { example: "explain chart-label-skipped", see: "reference/cli.md#commands" },
  ),
  "branding-invalid": entry(
    "critical",
    "The logo file the setting `branding.logo` names cannot be read, is no PNG or JPEG, or is over the limits of an image.",
    "Correct `branding.logo`, or leave it unset for no logo.",
    { see: "reference/branding.md#the-settings" },
  ),
  "settings-invalid": entry(
    "critical",
    "A setting of the configuration is wrong, or its file cannot be read. `settings` lists each with where it was set.",
    "Correct each setting.",
    { see: "reference/configuration.md" },
  ),
  "file-not-found": entry("critical", "A file does not exist.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
  }),
  "file-outside-root": entry(
    "critical",
    "A data file lies outside the root folder, uses `..`, or links outside.",
    "Move the file under the root, or give another root with `--root`.",
    { see: "reference/cli.md#data-files-and-the-root-folder" },
  ),
  "file-not-regular": entry("critical", "A file is a folder, a device or a named pipe.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
  }),
  "file-not-folder": entry("critical", "The root is not a folder.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
  }),
  "file-too-large": entry(
    "critical",
    "A file, standard input or the data files together are over their limit.",
    "Send less, or ask the operator to raise the setting of that limit: `limits.requestBytes` for the request, `limits.data.bytes` for a data file, `limits.data.totalBytes` for the data files together. The command line names it.",
    { see: "reference/cli.md#data-files-and-the-root-folder" },
  ),
  "file-unreadable": entry(
    "critical",
    "A file cannot be read: for lack of permission, a loop of symbolic links, or another error.",
    FILE,
    { see: "reference/cli.md#data-files-and-the-root-folder" },
  ),
  "file-unwritable": entry(
    "critical",
    "The PDF cannot be written to the output file, or standard output closed first.",
    FILE,
  ),
  "browser-install": entry(
    "fault",
    "The print browser cannot be downloaded or installed.",
    "Check the network and the free disk space.",
    { see: "concepts/printing.md" },
  ),
});
