// What each of the operator's settings does, in one sentence, by its key. The configuration
// schema's descriptions start with it, so an editor shows what a key is for where the operator
// writes it; schema.ts adds where it is set and what values it takes. Its reasons and measurements
// stay on the docs page each setting links (settings.ts). This is the one place for what a setting
// does: the JSDoc of the settings' interfaces describes their fields for the code. A test keeps
// the keys equal to SETTINGS'.

/** One sentence per setting: what it changes, for an operator who has not read the docs. */
export const MEANINGS: Readonly<Record<string, string>> = Object.freeze({
  "limits.requestBytes":
    "The most bytes of a request body, checked before it is parsed: larger requests are refused unread.",
  "limits.jobTimeoutMs":
    "The time limit of one render, in milliseconds, over all its steps; on the REST server, the wait for its turn counts too.",
  "limits.browserStartMs":
    "How long the print browser may take to start and pass its check, in milliseconds.",
  "limits.budget.printedCells":
    "The most table cells a whole report prints: tables, pivots, line items and the tables in text blocks, with two cells per key-value pair.",
  "limits.budget.totalTextElements": "The most HTML elements of all text blocks of a report.",
  "limits.budget.totalTextBytes":
    "The most UTF-8 bytes of the sanitised HTML of all text blocks of a report.",
  "limits.budget.totalOtherTextBytes":
    "The most UTF-8 bytes of text a report prints outside its text blocks: tables, pivots, line items, key-value pairs, addresses, headings, key figures and covers.",
  "limits.budget.pages": "The most pages of a PDF.",
  "limits.budget.images": "The most image and SVG blocks of a report, each cover's logo included.",
  "limits.budget.totalImagePixels":
    "The most pixels of all PNG and JPEG images of a report, width times height of each.",
  "limits.budget.totalImageBytes": "The most bytes of all PNG and JPEG images of a report.",
  "limits.budget.diagrams": "The most diagram blocks of a report.",
  "limits.budget.charts": "The most chart blocks of a report.",
  "limits.budget.chartValues":
    "The most values all charts of a report draw: series times categories, heatmap cells, pie slices and a gauge's one value.",
  "limits.budget.drawingCost":
    "The most drawing cost of all SVG blocks and SVG logos of a report: what they cost the browser to print, in units of one plain element drawn once.",
  "limits.budget.totalSvgBytes":
    "The most UTF-8 bytes of all SVG blocks, SVG logos and drawn diagrams of a report.",
  "limits.block.tableRows":
    "The most rows one table prints; a table with more fails rather than print part of its data.",
  "limits.block.outputBytes": "The most UTF-8 bytes of HTML one block may make.",
  "limits.block.pivotValueColumns":
    "The most columns of values one pivot prints for the items of its column fields, totals not counted.",
  "limits.block.pivotRows":
    "The most body rows one pivot prints, its subtotal and total rows included.",
  "limits.block.pivotCells":
    "The most cells one pivot prints, rows times columns with its headers.",
  "limits.block.imageBytes": "The most bytes of one image, as its file.",
  "limits.block.imagePixels":
    "The most pixels of one image, width times height, read from its file before it is decoded.",
  "limits.block.svgBytes": "The most UTF-8 bytes of one SVG drawing.",
  "limits.data.bytes": "The most bytes of one data set's content, before it is decoded.",
  "limits.data.rows": "The most data rows of one data set, without its header row.",
  "limits.data.columns": "The most columns of one data set.",
  "limits.data.cells": "The most cells of one data set, rows times columns.",
  "limits.data.totalBytes":
    "The most bytes of all data sets of a request together, inline and uploaded, checked before any is read.",
  "limits.data.totalCells": "The most cells of all data sets of a request together.",
  "limits.text.sourceBytes": "The most UTF-8 bytes of Markdown or HTML one text block may hold.",
  "limits.text.outputBytes": "The most UTF-8 bytes of HTML one text block may become.",
  "limits.text.tableCells": "The most cells the tables of one text block may have.",
  "limits.text.nestingDepth":
    "The deepest nesting of HTML elements in one text block; elements left open count as nested.",
  "limits.diagram.sourceBytes": "The most UTF-8 bytes of source one diagram block may hold.",
  "limits.diagram.edges": "The most edges one diagram may have.",
  "limits.diagram.outputBytes": "The most UTF-8 bytes of SVG one diagram may become.",
  "limits.diagram.timeMs": "How long drawing one diagram may take, in milliseconds.",
  "limits.chart.labelLength":
    "The most characters of a chart's title, labels, categories and series names.",
  "limits.chart.series": "The most series of one line or bar chart.",
  "limits.chart.categories": "The most categories of a chart's axis, or slices of a pie.",
  "limits.chart.values":
    "The most values one chart may hold: series times categories, or heatmap cells.",
  "limits.chart.outputBytes": "The most UTF-8 bytes of SVG one chart may become.",
  "limits.concurrency.slots":
    "How many renders the REST server runs at once; 0 works out at the start how many fit in the container.",
  "limits.concurrency.waitList": "How many requests may wait for a free slot.",
  "limits.concurrency.waitPerCaller": "How many of the waiting requests may come from one caller.",
  "server.port": "The TCP port the REST server listens on.",
  "server.host":
    "The address the REST server listens on. Beyond loopback, it needs sign-in or server.allowUnauthenticated.",
  "server.allowUnauthenticated":
    "Lets the server listen beyond loopback without sign-in: anyone who reaches the address can then render reports with its time and memory.",
  "server.allowUnauthenticatedSetuid":
    "Lets a server without sign-in start while browser.sandbox is setuid, so whoever reaches it can have the browser print without its filter of system calls.",
  "server.publicUrl":
    "The address callers reach the server at, such as behind a proxy: for the links in its answers, the address in a webhook, its sign-in and the Host it takes.",
  "server.allowedHosts":
    "More host names a request's Host may name, such as a Compose or Kubernetes service name, beside loopback, the listening address and server.publicUrl's host.",
  "server.startPage": "Whether / shows the start page, or answers 404.",
  "server.examples":
    "Whether the start page of a server without sign-in offers the examples: whoever reaches it can then have each printed. Needs server.startPage.",
  "server.headersTimeoutMs":
    "How long a caller may take to send a request's headers, in milliseconds, before the server answers 408.",
  "server.requestTimeoutMs":
    "How long a caller may take to send a whole request, its body too, in milliseconds, before the server answers 408.",
  "server.stallTimeoutMs":
    "How long a caller may take nothing of an answer, in milliseconds, before the server closes the connection.",
  "server.maxConnections":
    "How many connections the server holds at once; it closes a new one past them at once.",
  "jobs.timeoutMs":
    "The time limit of one job's render, in milliseconds, from the moment it starts; its wait does not count.",
  "jobs.ttlMs":
    "How long a finished job and its PDF are kept, in milliseconds, from the moment it finished.",
  "jobs.dir": "The folder that keeps the jobs' PDFs and the requests that wait.",
  "jobs.maxQueued": "How many jobs may wait for their turn to render.",
  "jobs.maxStoredBytes": "The most bytes of all stored PDFs together.",
  "jobs.maxPerOwner": "How many jobs one caller may hold at a time, whatever their state.",
  "jobs.maxLinkedPerOwner":
    "How many PDFs of the MCP tool render_report over HTTP one caller may hold at a time, each kept for its download link's hour.",
  "log.level":
    "The lowest level the log writes: debug adds refused paths and error details, info a line per request but the health probes and per job, warn failures and warnings, error server errors only, off nothing.",
  "log.format":
    "The format of a log line: json, text for a person at a terminal, or auto, which picks text at a terminal.",
  "log.address":
    "Whether a request's log lines name the caller's address, which is personal data; behind a proxy, it is the proxy's.",
  "docs.serve":
    "Whether the REST server serves its docs under /docs/; auto serves them while the branding keeps its default name.",
  "branding.name":
    "The name people see in place of the default one: the command line's, the MCP server's and the start page's.",
  "branding.docsUrl": "The base of every docs link, in the help and in errors.",
  "branding.schemaBaseUrl": "The start of the $id of each JSON Schema the server serves.",
  "branding.logo": "The logo on every cover that sends none of its own.",
  "branding.support":
    "One line that says where to get help, under the command line's help and after an unexpected error.",
  "branding.pdfProducer": "The producer in every PDF's metadata.",
  "branding.webhookUserAgent": "The User-Agent header of webhook requests.",
  "render.failOn":
    "The level a render fails from: critical fails on errors only, warning on any warning too. A request may make it stricter, never looser.",
  "render.namesInProblems":
    "Whether a problem's message names the column, the data set or the named value it is about, which can be customer data.",
  "locale.tag":
    "The default locale of every report for language, numbers and dates, after a request's own.",
  "locale.language":
    "The default language of the text a report writes itself, such as labels; it comes before locale.tag.",
  "locale.numbers":
    "The default locale of numbers: the decimal mark, grouping, the percent sign and the currency's place; it comes before locale.tag.",
  "locale.dates":
    "The default locale of dates and times: their order, separators and month names; it comes before locale.tag.",
  "locale.timeZone":
    "The default time zone a date and time with an offset is shown in, after a request's own.",
  "design.file":
    "The operator's design: a file with design tokens, which print in every report where it has none of its own.",
  "fonts.dir":
    "The folder of the operator's own fonts: TTF, OTF, WOFF and WOFF2 files, one for each weight. A design names one by its family.",
  "templates.dir":
    "The folder of the operator's own templates, one template per folder in it, offered beside the built-in ones. They are trusted code.",
  "templates.default": "The template of every request and report that names none.",
  "reports.dir":
    "The folder of the reports on the server, one JSON file for each, which a request names in place of its report. Everyone who may render may use and list them.",
  "reports.uploads":
    "Whether people may upload reports of their own: auto takes them once storage.dir is set and a token or group has the right to; off lets nobody change what is there, which still prints.",
  "reports.othersMayChange":
    "Whether everyone who may change reports may also upload a new version of a report somebody else shared. Its owner and who manages reports always may.",
  "reports.keepVersions":
    "How many versions the server keeps of each uploaded report. A change removes the oldest over this number.",
  "reports.trashDays":
    "How many days a deleted report stays in the trash, from where it can be brought back. After that it is removed for good.",
  "reports.maxStoredBytes":
    "The most bytes of all uploaded reports together, old versions and the trash included. Over it, the server takes no more.",
  "reports.maxStored": "The most uploaded reports there may be, the trash included.",
  "folders.reloadMs":
    "How long the server waits from one look at the operator's files to the next: the folders of templates.dir, reports.dir and fonts.dir, the design and the logo. A change counts once two looks in a row see the same files. 0 switches the looks off: a change then counts from the next start.",
  "storage.dir":
    "The folder where the server keeps what must outlive a restart: the last good state of the operator's templates, reports, fonts, design and logo, and the reports people upload.",
  "browser.autoInstall":
    "Whether a missing or outdated print browser is installed without asking: by the command line at its first render, by the server at its start.",
  "browser.sandbox":
    "The sandbox the browser prints in: full needs user namespaces and the filter of system calls, setuid also allows its setuid helper without that filter.",
  "webhooks.enabled": "Whether a caller may give a job a webhook address.",
  "webhooks.keyFiles":
    "The files of the Ed25519 private keys that sign webhooks. Every key signs each message; list a new key first and keep the old one while receivers change.",
  "webhooks.allowedHosts":
    "The host names a webhook may reach, on any port. Empty: port 443 of any public host, so any caller may have the server send signed requests there.",
  "auth.tokens": "The static API tokens that sign callers in.",
  "auth.issuers": "The OpenID Connect issuers whose access tokens sign callers in.",
  "auth.allowInsecureIssuers":
    "Allows plain http to an issuer on a loopback address, for a test issuer only. Never set it on a server others use.",
});
