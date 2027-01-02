// The codes of the REST server, its MCP endpoint and the command line themselves (entry.ts): sign-in,
// the operator's design and logo, routes, the wait list, jobs, webhooks, files and arguments.
import { entry, inArea } from "./entry.ts";

const REPORT = "This is a bug. Report it with the request's id, or the command and the version.";

export const SERVER_CODES = inArea("server", "reference/rest-api.md#answers", {
  "sign-in-required": entry(
    "critical",
    "The server has sign-in, and the request has no token, or an unknown or expired one.",
    "Send a valid token in the `Authorization` header.",
    { see: "reference/tokens.md#answers", status: 401 },
  ),
  "insufficient-scope": entry(
    "critical",
    "The token lacks the scope the route needs. `scope` names it.",
    "Use a token with that scope.",
    { see: "reference/tokens.md#scopes", status: 403 },
  ),
  "host-refused": entry(
    "critical",
    "A request names a `Host` the server does not take. Every route but the health probes checks it.",
    "Set `server.publicUrl` to the address clients reach, or add the name to `server.allowedHosts`; a proxy passes on the `Host` the client sent.",
    { see: "reference/rest-api.md#host-and-origin", status: 403 },
  ),
  "origin-refused": entry(
    "critical",
    "A request carries an `Origin` header, as a web page's request does. Every route but the health probes refuses it. An example of the start page also refuses a browser that another site sends.",
    "Call the server from a program or an MCP client, not from a web page.",
    { see: "reference/rest-api.md#host-and-origin", status: 403 },
  ),
  "not-found": entry(
    "critical",
    "The server has no such path.",
    "Check the path against the routes.",
    { status: 404 },
  ),
  "method-not-allowed": entry(
    "critical",
    "The route does not take the method. `Allow` names the methods it takes.",
    "Use a method the `Allow` header names.",
    { status: 405 },
  ),
  "server-busy": entry(
    "critical",
    "The wait list has no room, the request could not finish in time, or a limit of the jobs or of the uploaded reports is reached.",
    "Send it again after the seconds `Retry-After` names, or as a job.",
    { see: "reference/rest-api.md#the-time-limit", status: 429 },
  ),
  "design-broken": entry(
    "critical",
    "The operator's design, the file of the setting `design.file`, has a problem, and the server has no earlier state of it. The message names the file, the place in it and the problem. No report prints, since each would print without the operator's look.",
    "Tell the operator, who corrects the file: a running server takes that over by itself.",
    { see: "concepts/design-tokens.md#the-operators-design", exit: 1, status: 422 },
  ),
  "branding-invalid": entry(
    "critical",
    "A branding setting cannot be used: a cover needs the operator's logo, and its file is no PNG, JPEG or SVG, or the checks of an image or a drawing refuse it.",
    "The operator corrects the setting the message names, or leaves it unset for its default. A cover with a logo of its own prints.",
    { see: "reference/branding.md#the-logo", exit: 2, status: 422 },
  ),
  "branding-unreadable": entry(
    "critical",
    "A cover needs the operator's logo, and the file the setting `branding.logo` names cannot be read as a regular file.",
    "The operator checks the path and the file's permissions, or leaves `branding.logo` unset for no logo. A cover with a logo of its own prints.",
    { see: "reference/branding.md#the-logo", exit: 3, status: 422 },
  ),
  "not-ready": entry(
    "fault",
    "The server does not take renders: its browser has not started, it stops, or no issuer's keys are read yet.",
    "Wait until `/readyz` answers `ready`.",
    { see: "reference/rest-api.md#routes", status: 503 },
  ),
  "server-stopping": entry(
    "fault",
    "The server is stopping.",
    "Send the request again once it is back.",
    { status: 503 },
  ),
  "sign-in-unavailable": entry(
    "fault",
    "The keys of the token's issuer have not been read yet.",
    "Send the request again after the seconds `Retry-After` names.",
    { see: "reference/tokens.md#the-issuers-keys", status: 503 },
  ),
  "job-not-found": entry(
    "critical",
    "No such job of the caller: it does not exist, has expired or is another caller's.",
    "Check the id; a finished job is removed after `jobs.ttlMs`.",
    { see: "reference/rest-api.md#jobs", status: 404 },
  ),
  "job-not-finished": entry(
    "critical",
    "The job has no PDF yet: it waits or renders.",
    "Ask for its status again after the seconds `Retry-After` names.",
    { see: "reference/rest-api.md#jobs", status: 409 },
  ),
  "job-no-result": entry(
    "critical",
    "The job has no PDF: it failed or was cancelled. Its status has the problem.",
    "Read the job's problem, fix the request and start a new job.",
    { see: "reference/rest-api.md#jobs", status: 409 },
  ),
  "jobs-store-full": entry(
    "fault",
    "The job's PDF, or its request, finds no room in the jobs' storage.",
    "Remove finished jobs with `DELETE`, or ask the operator to raise `jobs.maxStoredBytes` or to check that `jobs.dir` has room and can be written.",
    { see: "reference/rest-api.md#jobs", status: 503 },
  ),
  "report-not-found": entry(
    "critical",
    "No such uploaded report the caller may see: it does not exist, was deleted, or is private and somebody else's. The answer is the same for each.",
    "Use a name from the list of reports.",
    { see: "concepts/uploaded-reports.md#who-may-do-what", status: 404 },
  ),
  "report-name-taken": entry(
    "critical",
    "Another report has the name, or had it and is in the trash. The answer does not say whose.",
    "Choose another name. A new version of a report of your own goes to its own address, with `PUT`.",
    { see: "concepts/uploaded-reports.md#names", status: 409 },
  ),
  "report-changed": entry(
    "critical",
    "Somebody changed the report since the version the change is based on. Nothing was changed; the message names the newest version.",
    "Read the newest version, bring your change into it, and send it again with that number as `basedOn`.",
    { see: "concepts/uploaded-reports.md#versions", status: 409 },
  ),
  "report-not-yours": entry(
    "critical",
    "The caller may print the report, but not do this to it: it is somebody else's or the operator's.",
    "Ask whoever it belongs to, or upload your own copy under another name.",
    { see: "concepts/uploaded-reports.md#who-may-do-what", status: 403 },
  ),
  "report-uploads-off": entry(
    "critical",
    "The operator switched uploads off. Reports that are there still print, and nobody can change or delete one.",
    "Ask the operator, who sets `reports.uploads`.",
    { see: "concepts/uploads-setup.md#switching-uploads-off", status: 403 },
  ),
  "reports-store-full": entry(
    "fault",
    "The uploaded reports have no room left. What is there stays.",
    "Delete reports nobody needs and empty the trash, or ask the operator to raise `reports.maxStoredBytes` or `reports.maxStored`, or to check that `storage.dir` has room.",
    { see: "concepts/uploads-setup.md#the-settings", status: 503 },
  ),
  "report-uploads-unavailable": entry(
    "fault",
    "The server cannot use its folder of uploaded reports now, or cannot write to it. The operator's reports still print.",
    "Tell the operator: the log names the reason.",
    { see: "concepts/uploads-setup.md#the-folder", status: 503 },
  ),
  "webhooks-off": entry(
    "critical",
    "The job asks for a webhook, and the operator has not switched webhooks on.",
    "Leave out the `Webhook-Url` header and ask for the job's status instead.",
    { see: "reference/webhooks.md#asking-for-one", status: 422 },
  ),
  "webhook-invalid": entry(
    "critical",
    "The webhook's address is not `https:`, holds a user name or password, is too long, or is an IP address a webhook never reaches. Or it names a port other than 443 while the operator lists no webhook hosts.",
    "Give an `https` address without a user name or password, of at most 2048 characters, and without a port unless the operator lists the host in `webhooks.allowedHosts`.",
    { see: "reference/webhooks.md#asking-for-one", status: 422 },
  ),
  "webhook-host-not-allowed": entry(
    "critical",
    "The operator allows only some webhook hosts, and this is not one of them.",
    "Use a host from `webhooks.allowedHosts`, or ask the operator to add it.",
    { see: "reference/webhooks.md#what-a-webhook-may-reach", status: 422 },
  ),
  "schema-block-unknown": entry(
    "critical",
    "`get_schema` names a block type the schema does not have.",
    "Ask `get_schema` for the report schema, which lists the block types.",
    { see: "reference/mcp.md#the-tools" },
  ),
  "internal-error": entry(
    "fault",
    "An error nobody planned for, in the server or the command line. It names only the kind of error.",
    REPORT,
    { exit: 5, status: 500 },
  ),
});

/** What to do about a file problem of the command line. */
const FILE = "Check the path and the file's permissions.";

export const CLI_CODES = inArea("cli", "reference/cli.md#errors", {
  "usage-error": entry(
    "critical",
    "An unknown command or option, a missing value, or a `--data` without a name or a file.",
    "Run the command with `--help` for its usage.",
    { exit: 2 },
  ),
  "code-unknown": entry(
    "critical",
    "The command `explain` names no code. The hint names the nearest codes.",
    "Give the code as an error or a warning names it.",
    { example: "explain chart-label-skipped", see: "reference/cli.md#commands", exit: 2 },
  ),
  "settings-invalid": entry(
    "critical",
    "A setting of the configuration is wrong, or its file cannot be read. `settings` lists each with where it was set.",
    "Correct each setting.",
    { see: "reference/configuration.md", exit: 2 },
  ),
  "file-not-found": entry("critical", "A file does not exist.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
    exit: 3,
  }),
  "file-outside-root": entry(
    "critical",
    "A data file lies outside the root folder, uses `..`, or links outside.",
    "Move the file under the root, or give another root with `--root`.",
    { see: "reference/cli.md#data-files-and-the-root-folder", exit: 3 },
  ),
  "file-not-regular": entry("critical", "A file is a folder, a device or a named pipe.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
    exit: 3,
  }),
  "file-not-folder": entry("critical", "The root is not a folder.", FILE, {
    see: "reference/cli.md#data-files-and-the-root-folder",
    exit: 3,
  }),
  "file-too-large": entry(
    "critical",
    "A file, standard input or the data files together are over their limit.",
    "Send less, or raise the limit: `limits.requestBytes` for the request, `limits.data.bytes` for a data file, `limits.data.totalBytes` for the data files together. The hint names the one that stopped the file and its environment variable, or says that it is at its ceiling already.",
    { see: "reference/cli.md#data-files-and-the-root-folder", exit: 3 },
  ),
  "file-unreadable": entry(
    "critical",
    "A file cannot be read: for lack of permission, a loop of symbolic links, or another error.",
    FILE,
    { see: "reference/cli.md#data-files-and-the-root-folder", exit: 3 },
  ),
  "file-unwritable": entry(
    "critical",
    "A file cannot be written, such as the PDF, or standard output closed first.",
    FILE,
    { exit: 3 },
  ),
  "file-exists": entry(
    "critical",
    "The command `example` found one of its files, or the PDF they print, in the current folder already. It replaces none.",
    "Run it in another folder, such as a new one.",
    { see: "reference/cli.md#commands", exit: 3 },
  ),
  "browser-install": entry(
    "fault",
    "The print browser cannot be downloaded or installed.",
    "Check the network and the free disk space.",
    { see: "concepts/printing.md", exit: 4 },
  ),
});
