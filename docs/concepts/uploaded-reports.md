---
title: Uploaded reports
description: Upload a report description of your own and print it by its name - names, changes, private and shared reports, versions, the trash, uploads from a Git repository, and who may do what.
---

# Uploaded reports

You can keep report descriptions on the server yourself. You upload one, print it by its name like any
other [report on the server](reports.md), and change it without the operator. The file is the
[description](reports.md#from-a-draft-to-a-description) you tried on your own machine, unchanged.

<!-- the ids keep links of 0.4.0 to sections that moved to the page for operators -->
<span id="switch-it-on"></span><span id="people"></span><span id="switching-uploads-off"></span><span id="the-settings"></span><span id="the-folder"></span><span id="in-a-container"></span><span id="tested"></span>This page is for people and programs that upload.
[Setting up uploads](uploads-setup.md) is for the operator: switching uploads on or off, rights, settings and the folder.

## Upload and print

The commands on this page follow one report from its upload to its end: `monthly-sla.json` from
[Reports on the server](reports.md#from-a-draft-to-a-description). Its data is `sla.csv`, any CSV file with the
columns `service` and `uptime`. The commands need the address of the server and a token: one the operator made for
you or, where people sign in through an identity provider, an access token from there. How you get that one
depends on the provider, so ask the operator.

An AI client uses its [own tools](../reference/mcp.md#uploaded-reports) instead. It connects to the server
[over HTTP](../reference/mcp.md#over-http), with a token or by
[signing you in](../reference/mcp.md#signing-in-from-an-mcp-client). For that the operator may have to give you
a few settings. The tools do all of this page except two things: removing a report for good,
and reading the file of one in the trash. `pagestone mcp` on your own machine has no such tools.

For the commands, set these once:

```bash
SERVER=https://reports.example
REPORTS="$SERVER/v1/reports"
TRASH="$SERVER/v1/trash/reports"
AUTH="Authorization: Bearer $TOKEN"
```

Upload the description under a new name:

```bash
curl --fail-with-body --header "$AUTH" --json @monthly-sla.json "$REPORTS?name=sales/monthly-sla"
```

The server checks it as it checks a file of [`reports.dir`](reports.md#the-folder), and keeps nothing if it
has an error. A file may have [16 MiB](uploads-setup.md#the-settings). The answer has the version, `1`.

Print it by its name, with the [values and data](reports.md#rendering-a-report-by-its-name) it takes:

```bash
curl --fail-with-body --header "$AUTH" --form 'sla=@sla.csv' --form 'request={"schemaVersion": 1,
  "report": "sales/monthly-sla", "values": {"customer": "Example Ltd", "status": "met"}}' \
  "$SERVER/v1/render" --output sla.pdf
```

See which reports you can print: your own, those others share and the operator's. [The list](reports.md#the-list)
also has the values and data each one takes:

```bash
curl --fail-with-body --header "$AUTH" "$REPORTS"
```

The [REST API](../reference/rest-api.md#uploaded-reports) lists every route with its scope.
The command line reads `reports.dir` only.

### Names

A name follows the [rules of the folder](reports.md#the-folder), with an area before a `/` if you like. An area
is only a part of the name: it gives no rights.

- Each name exists once on the server. If it is taken, the answer is
  [`report-name-taken`](../reference/problems.md#report-name-taken) and does not say by whom.
- A report in the trash keeps its name until it is removed for good.
- Nobody can upload a report under a name of `reports.dir`. If the operator adds a file whose name was
  uploaded before, whoever sees the uploaded one still gets it, and all others get the operator's. The
  log names it (`report_in_both`). Once the uploaded one is deleted, everyone gets the operator's.

To rename a report, upload it under the new name and delete the old one.

## Change it

Read the newest version into a file. The header `Report-Version` of the answer is its number:

```bash
curl --fail-with-body --header "$AUTH" --dump-header - --output monthly-sla.json \
  "$REPORTS/sales/monthly-sla"
```

Edit the file and send it back. `basedOn` is the number you read:

```bash
curl --fail-with-body --header "$AUTH" --request PUT --json @monthly-sla.json \
  "$REPORTS/sales/monthly-sla?basedOn=1"
```

If somebody else was faster, the server answers 409
[`report-changed`](../reference/problems.md#report-changed) and keeps the other change. Without
`basedOn`, your file becomes the newest version, whatever came before.

## Private and shared

A new report is private: only its owner reads and prints it. For other people its name does not exist, in
the list, in errors and over MCP. The one trace is that nobody else can take the name.

Two kinds of people know more. Who manages reports (`reports:manage`) sees the name of a private report and
[whose it is](uploads-setup.md#people), but not its content. Whoever runs the server can open every file on it.

Its owner shares it, and makes it private again with `false`:

```bash
curl --fail-with-body --header "$AUTH" --request PATCH --json '{"shared": true}' \
  "$REPORTS/sales/monthly-sla"
```

An upload with `&shared=true` is shared at once. Everyone who may render then sees the report, reads its
content and prints it. They see the version that is the newest when you share it and all later ones, but none
before it. Taken back, it is private again at once.
A job that was accepted before still prints.

If you take something out of a shared report, the older versions still show it to everyone. To hide them, make the
report private and share it again. In between, nobody else can print it. From then on, only you can read or
print a hidden version by its number. Anyone else's request for it fails.

Shared means shared with everyone who may render: you cannot share with one person or one group.
A report also stays with who uploaded it and cannot be handed over. Instead, the other person uploads the file
under a new name.

With a static token, everyone who has the token is the same owner and sees its private reports. The
answer to an upload warns of it with
[`report-visible-to-token`](../reference/problems.md#report-visible-to-token). For reports that are private
to a person, use an identity provider or give each person a token.

## Versions

Each change makes a new version, and the server keeps the newest 20
([`reports.keepVersions`](uploads-setup.md#the-settings)). Where others may change your shared report, their versions count
too and push out yours. List them, and go back to one:

```bash
curl --fail-with-body --header "$AUTH" "$REPORTS/sales/monthly-sla/versions"
curl --fail-with-body --header "$AUTH" --request POST "$REPORTS/sales/monthly-sla/versions/1/restore"
```

The old version becomes the newest under a new number, so going back can be undone too. If the report is
shared, everyone then reads it, even a version from before you shared it.

A request prints the newest version, unless it asks for another one with `"reportVersion": 1` beside
`report`. The file of an old one is at `/versions/1`. A version that is not there any more fails with
[`report-version-unknown`](../reference/problems.md#report-version-unknown). No other version prints instead.

## The trash

Delete a report:

```bash
curl --fail-with-body --header "$AUTH" --request DELETE "$REPORTS/sales/monthly-sla"
```

It prints no more and goes to the trash, for 30 days ([`reports.trashDays`](uploads-setup.md#the-settings)). After that, the
server removes it for good. Until then its owner sees it in the trash and can bring it back, with its versions,
private or shared as it was:

```bash
curl --fail-with-body --header "$AUTH" "$TRASH"
curl --fail-with-body --header "$AUTH" --request POST "$TRASH/sales/monthly-sla/restore"
```

To remove it for good earlier, delete it and then remove it from the trash. Nobody can undo that:

```bash
curl --fail-with-body --header "$AUTH" --request DELETE "$REPORTS/sales/monthly-sla"
curl --fail-with-body --header "$AUTH" --request DELETE "$TRASH/sales/monthly-sla"
```

A report whose name the operator took in the meantime cannot come back. Its owner can still read
the file at `$TRASH/sales/monthly-sla` and upload it under another name.

## Who may do what

| Report | See and print | Change, go back to a version | Share or make private | Delete, bring back |
| --- | --- | --- | --- | --- |
| Your own | `render` | `reports:change` | `reports:change` | `reports:delete` |
| Another person's, shared | `render` | `reports:manage`, or `reports:change` with [`reports.othersMayChange`](uploads-setup.md#the-settings) | `reports:manage` | `reports:manage` |
| Another person's, private | nobody | nobody | nobody | `reports:manage`, which sees only the name, the owner and whether it prints |
| The operator's, in `reports.dir` | `render` | in the folder only | not possible | in the folder only |

- **`reports:create`** uploads a report under a new name, private or, over REST, shared at once. A program with only this
  scope can neither list, read, change nor delete a report, its own included.
- **`reports:manage`** lists and reads shared reports, but prints only with `render`. A manager who makes another person's
  report private no longer sees its content.

## From a Git repository

To review reports before they count, keep the files in Git and let a pipeline upload what was merged. Its token
needs `reports:create` and `reports:change`. This sends a new version, or uploads the report the first time:

```bash
name=sales/monthly-sla
status=$(curl --silent --show-error --output answer.json --write-out '%{http_code}' --header "$AUTH" \
  --request PUT --json @monthly-sla.json "$REPORTS/$name")
if [ "$status" = 404 ]; then
  curl --silent --show-error --fail-with-body --header "$AUTH" --json @monthly-sla.json "$REPORTS?name=$name&shared=true"
elif [ "$status" != 200 ]; then
  cat answer.json
  exit 1
fi
```

- The review counts only if nobody can get round it. Give the token only to the pipeline of the protected branch, and
  leave [`reports.othersMayChange`](uploads-setup.md#the-settings) off: with it, everyone with `reports:change` can change these
  reports. A manager always can.
- Upload only files that changed: each upload is a new version, also of the same file.
- An upload replaces a change somebody made on the server, without a warning. That change stays among the
  [versions](#versions). A report that was made private stays private.
- A file you remove or rename in Git leaves its report on the server. [Delete it](#the-trash) there. With the two scopes
  above the pipeline cannot, but a manager can.
- Check the files before the merge with [`pagestone reports`](reports.md#from-a-draft-to-a-description), which needs no
  server.
- `report-name-taken` means that somebody else or the operator has the name, or that the report is in the trash.
- When you replace the token, give the new one the same
  [owner](../reference/tokens.md#expiry-rotation-and-removal), or it cannot change the reports.
