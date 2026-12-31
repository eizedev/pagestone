---
title: Uploaded reports
description: Let people upload their own report descriptions and print them by name - switching it on with a folder and one line per group, private and shared reports, versions, the trash, who may do what, what the server stores about people, the settings, and the limits of the folder.
---

# Uploaded reports

People can keep report descriptions on the server themselves. They upload one, print it by its name
like any other [report on the server](reports.md), and change it without the operator. The file is
the [description](reports.md#from-a-draft-to-a-description) they tried on their own machine, unchanged.

## Switch it on

It needs [sign-in](../reference/tokens.md), a folder and a right. In the
[configuration file](../reference/configuration.md), that is `storage.dir` and one line per group of
your identity provider:

```json
{
  "storage": { "dir": "/var/lib/pagestone/storage" },
  "auth": {
    "issuers": [
      {
        "issuer": "https://auth.example.org/application/o/pagestone/",
        "audience": "pagestone",
        "scopes": { "claim": "groups", "map": { "report-users": ["user"], "report-admins": ["manager"] } }
      }
    ]
  }
}
```

`user` and `manager` are [sets of scopes](../reference/tokens.md#scopes). A static token takes them too:
`pagestone token new --name anna --scope user`. Restart the server. Its [log](../reference/operations.md#events)
has the event `uploads_found` with the number of reports, or `uploads_off` with the reason.

An update switches nothing on. A server without `storage.dir` has no uploads, and with it nobody
may upload until you give someone the right.

## Upload and print

The commands on this page follow one report from its upload to its end: `monthly-sla.json` from
[Reports on the server](reports.md#from-a-draft-to-a-description). Its data is `sla.csv`, any CSV file with the
columns `service` and `uptime`. The commands need the address of the server and your token:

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
has an error. The answer has the version, `1`.

Print it by its name, with the [values and data](reports.md#rendering-a-report-by-its-name) it takes:

```bash
curl --fail-with-body --header "$AUTH" --form 'sla=@sla.csv' --form 'request={"schemaVersion": 1,
  "report": "sales/monthly-sla", "values": {"customer": "Example Ltd", "status": "met"}}' \
  "$SERVER/v1/render" --output sla.pdf
```

An AI client does all of this with the [MCP tools](../reference/mcp.md#uploaded-reports), except removing a
report for good. The [REST API](../reference/rest-api.md#uploaded-reports) lists every route with its scope.
The command line reads `reports.dir` only.

### Names

A name follows the [rules of the folder](reports.md#the-folder), with an area before a `/` if you like. An area
is only a part of the name: it gives no rights.

- Each name exists once on the server. If it is taken, the answer is
  [`report-name-taken`](../reference/problems.md#report-name-taken) and does not say by whom.
- A report in the trash keeps its name until it is removed for good.
- Nobody can upload a report under a name of `reports.dir`. If the operator adds a file whose name was
  uploaded before, whoever sees the uploaded one still gets it, and all others get the operator's. The
  log names it (`report_in_both`). Once someone with `reports:manage` deletes the uploaded one, everyone gets the operator's.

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

A new report is private: only its owner sees and prints it. For everyone else its name does not exist, in
the list, in errors and over MCP. The one trace is that nobody else can take the name.

Its owner shares it, and makes it private again with `false`:

```bash
curl --fail-with-body --header "$AUTH" --request PATCH --json '{"shared": true}' \
  "$REPORTS/sales/monthly-sla"
```

An upload with `&shared=true` is shared at once. Everyone who may render then sees the report, reads its
content and prints it, from the version on that was the newest when it was shared. What you took out
before stays yours. Taken back, it is private again at once. A job that was accepted before still prints.

With a static token, everyone who has the token is the same owner and sees its private reports. The
answer to an upload warns of it with
[`report-visible-to-token`](../reference/problems.md#report-visible-to-token). For reports that are private
to a person, use an identity provider or give each person a token.

## Versions

Each change makes a new version, and the server keeps the newest 20
([`reports.keepVersions`](#the-settings)). List them, and go back to one:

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

It prints no more and goes to the trash, for 30 days ([`reports.trashDays`](#the-settings)). After that, the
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
| Another person's, shared | `render` | `reports:manage`, or `reports:change` with [`reports.othersMayChange`](#the-settings) | `reports:manage` | `reports:manage` |
| Another person's, private | nobody | nobody | nobody | `reports:manage`, which sees only the name, the owner and whether it prints |
| The operator's, in `reports.dir` | `render` | in the folder only | not possible | in the folder only |

To upload under a new name takes `reports:create`, private or, over REST, shared at once. With only that scope, a program
delivers reports, but can neither list, read, change, take back nor delete one, its own included. A manager can take back what it
shared. `reports:manage` lets its holder list and read shared reports without `render`, but not print. A manager who makes another person's report private no longer sees its content.

A report belongs to the [owner](../reference/tokens.md#the-entries) of the static token that uploaded it, or to
the issuer and subject of an access token. So a new token needs the `owner` of the
[token it replaces](../reference/tokens.md#expiry-rotation-and-removal). Reports of a person who left
stay. A manager can delete them, and can change the shared ones.

## What the server stores about people { #people }

With each report the server stores who uploaded it:

- the name of the static token, or its `owner`
- for an identity provider, the issuer, the subject (`sub`) and the user name
  (`preferred_username`), if the token has one

- **Who sees it:** only who has `reports:manage`, to tell whose a report is. They see the user name, or the
  subject where there is none. Everyone else sees of a shared report only that it is not
  theirs (`mine`), in lists, versions, errors and over MCP. The operator sees it in the files of
  `storage.dir` and in log lines about a damaged report or a name that exists twice.
- **How long:** until the report is removed for good. Copies in your backups stay longer.
- **What is in a report** is up to its author. Its texts, names and pictures are stored as uploaded, with old
  versions and in the trash. Values and data of a request are never stored with a report.

A user name is personal data. Tell people before you switch uploads on, if the rules you work under ask for it.

## Switching uploads off

With `reports.uploads` set to `off`, nobody can change what is there: no upload, no sharing, no deletion.
Every such call answers 403 [`report-uploads-off`](../reference/problems.md#report-uploads-off). The reports
still list and print, with the same rights. The trash keeps what it has.

Without `storage.dir`, the server does not know the uploaded reports. The files stay where they are.

## The settings

| Setting | Default | What it does |
| --- | --- | --- |
| `reports.uploads` | `auto` | `auto` takes uploads once there is a folder, sign-in and a right. `off`: [above](#switching-uploads-off) |
| `reports.othersMayChange` | `false` | Whether `reports:change` also covers shared reports of other people. Share and delete stay with the owner |
| `reports.keepVersions` | 20 | The versions kept of each report. A lower number takes effect with the next change of a report |
| `reports.trashDays` | 30 | The days a deleted report can be brought back. With `0`, the server removes it within the hour |
| `reports.maxStoredBytes` | 1 GiB | The room of all reports together, with old versions, the trash and the small files beside them |
| `reports.maxStored` | 10,000 | The number of reports, the trash included |

`reports.maxStoredBytes` and `reports.maxStored` stop a script gone wrong. They are no quota per person. At a
limit, a new upload fails with [`reports-store-full`](../reference/problems.md#reports-store-full), while people
can still share and delete.

!!! warning "Before you set `reports.othersMayChange`"
    Every change by someone else is a version too. 20 of them push out all the owner's own versions, also those
    from before the report was shared. The versions do not say who made them; only the server's log does.

These limits are fixed:

- **One file:** at most 16 MiB, and what the list shows of it at most 64 KiB: its description, values and columns.
- **All lists together:** room for 8 MiB of that. Past it, the reports with the most are listed by name only.
  A list of 10,000 reports takes about half a second, one of 30,000 one to two seconds (measured on an SSD).
- **At the same time:** [so many uploads, lists and files](../reference/rest-api.md#uploaded-reports), over REST and
  MCP together. One person never gets all the places.

The [configuration](../reference/configuration.md#the-reports) has their variables and the values allowed.

## The folder

The server keeps everything in `uploaded-reports` below `storage.dir`. Each change is a new file that appears
whole or not at all, so a crash loses nothing that was confirmed.

- **Put it on a volume that stays**, and into your backup. In a container, a folder without a volume goes with
  the container, and the log warns of it (`storage_volatile`).
- **Check the volume after a start.** If a volume is not mounted, its empty folder looks like a new store. The
  line `uploads_found` gives the number of reports. A missing folder is created, with a
  warning (`storage_made`).
- **Leave the files alone** while a server runs. A folder of a name stays after its report is removed for
  good, with a small file that keeps old and new reports of that name apart. A
  script that uploads and deletes under ever new names makes the folder grow.
- **Restore a backup** with the server stopped.

The server tries at the start and every hour what the volume can do. A read-only volume and exFAT, for example, cannot
keep reports. Changes then fail with
[`report-uploads-unavailable`](../reference/problems.md#report-uploads-unavailable), and the log names the reason
(`uploads_unavailable`). A full disk can stop a deletion too, since that writes a small file: make room first.

A damaged file stops only its own report. A request for it fails with
[`report-broken`](../reference/problems.md#report-broken), never with an older version in its place. The
server learns of it from its check after a start, which names it in the log, or from the first print that fails.
Its owner and who manages reports then see it in the [list](reports.md#the-list), as `broken` with the reason.
The owner repairs it with a new upload, or goes back to an older version. A report whose template the operator
removed shows the same way.

While nobody can tell which version is the newest, the report cannot be shared. If none of its stored states can be
read, nobody can tell whose it is either: then only `reports:manage` can delete it, over REST and for good.

### In a container

The Compose file sets no `storage.dir`. Add a volume to it:

```yaml
services:
  pagestone:
    volumes:
      - storage:/var/lib/pagestone/storage
    environment:
      PAGESTONE_STORAGE_DIR: /var/lib/pagestone/storage
volumes:
  storage:
```

The image has this folder for its user 10001 with mode 0700, and an empty volume takes both over. For a folder on
the host, create it as you would [the jobs' folder](../getting-started/container.md#the-jobs-folder).
[Kubernetes](../getting-started/kubernetes.md#writable) needs a PersistentVolumeClaim.

### What was tested { #tested }

- **Tested:** a local disk on macOS and Linux, with two servers on one folder and a server killed during
  changes. Also a full disk, a read-only volume, and exFAT, which the server refuses.
- **Not tested:** NFS, SMB, Docker volumes, Windows and a power cut. On a network drive, one server cannot find
  out whether the drive keeps two machines apart. Run a single server there.
