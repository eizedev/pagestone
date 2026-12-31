---
title: Setting up uploads
description: Let people upload reports of their own - whether you need uploads or a folder is enough, switching them on, which rights to give whom, what the server stores about people, the settings, and the folder with its limits.
---

# Setting up uploads

People can [upload reports of their own](uploaded-reports.md) and print them by name. This page is for the
operator who lets them.

## Uploads or a folder

A server can have both. Without uploads, all its reports come from the folder of [`reports.dir`](reports.md#the-folder).

| | A file in the folder | An uploaded report |
| --- | --- | --- |
| Who adds and changes it | who can write to the folder | who has the right, over REST or from an AI client |
| Who sees it | everyone who may render | its owner, or everyone who may render once it is shared. [Managers](#people) see that a private one exists |
| When a change counts | [within about 20 seconds](folders.md) | at once |
| Old versions | wherever you keep the files, such as in Git | the newest 20 are on the server |
| How many | 256 files, 64 MiB together | 10,000 reports, 1 GiB together, or [as you set it](#the-settings) |
| The command line | prints it | does not see it |
| It needs | a folder the server can read | sign-in, and a folder it can write to, on a network drive [with one server only](#tested) |

If only you change the reports and they fit, the folder is enough.

## Switch it on

Read first [what the server stores about people](#people).

It needs [sign-in](../reference/tokens.md), a folder and a right. In the
[configuration file](../reference/configuration.md), that is `storage.dir` and one line per group of
your identity provider:

```json
{
  "storage": { "dir": "/var/lib/pagestone/storage" },
  "auth": {
    "issuers": [
      {
        "issuer": "https://auth.example.org/pagestone",
        "audience": "pagestone",
        "scopes": { "claim": "groups", "map": { "report-users": ["user"], "report-admins": ["manager"] } }
      }
    ]
  }
}
```

`user` and `manager` are [sets of scopes](../reference/tokens.md#scopes). A static token takes them too:
`pagestone token new --name anna --scope user`. Restart the server. Its [log](../reference/operations.md#events)
has the event `uploads_found` with the number of reports, or `uploads_off` or
`uploads_unavailable` with the reason.

For AI clients, set up [their sign-in](../reference/mcp.md#signing-in-from-an-mcp-client) too: some identity
providers need the client registered once.

An update switches nothing on. A server without `storage.dir` has no uploads. With `storage.dir` alone, nobody
may upload yet: someone needs the right first.

## Who gets which right

| What you want | What you set |
| --- | --- |
| People keep their own reports and share them | `user` for them, and `manager` for one or two who look after all reports |
| A few keep the reports, everyone else prints | `user` for the few, `render` for everyone else. The few share what the others print |
| People improve each other's shared reports | `user` for them, and [`reports.othersMayChange`](#the-settings) set to `true` |
| Reports come [from a Git repository](uploaded-reports.md#from-a-git-repository) | `reports:create` and `reports:change` for the pipeline's token, `render` for the people |
| A program only delivers new reports | `reports:create` for its token. It uploads with `&shared=true`, or nobody can print the report. It cannot correct or take back what it sent |

Give `manager` to at least one person in every row. Only a manager can delete what a pipeline or a program with
these scopes uploaded, or what a person left behind. [Who may do what](uploaded-reports.md#who-may-do-what) shows
what each right allows for which report.

A report belongs to the [owner](../reference/tokens.md#the-entries) of the static token that uploaded it, or to
the issuer and subject of an access token. When someone leaves, their reports stay: a manager can delete them, and
change the shared ones. A new token needs the `owner` of the
[token it replaces](../reference/tokens.md#expiry-rotation-and-removal), or it cannot change them or see the private ones.

## What the server stores about people { #people }

With each report the server stores who uploaded it:

- the name of the static token, or its `owner`
- for an identity provider, the issuer, the subject (`sub`) and the user name
  (`preferred_username`), if the token has one

- **Who sees it:** only managers (`reports:manage`), to tell whose a report is. They see the user name, or the
  subject where there is none. Everyone else learns only that a shared report is not
  theirs (`mine`). Whoever can read the files of `storage.dir` sees it too, with the content of every report.
- **The log** has the token or the subject with each request, and the address it came from unless you switch
  [`log.address`](../reference/operations.md#settings) off. It names the report when the request
  worked or a print failed, not when the server refused to upload, read, change or delete it. It also names the owner of a damaged report and of a name that exists twice
  ([lines](../reference/operations.md#lines)). It stays as long as you keep it.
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
limit, a new report fails with [`reports-store-full`](../reference/problems.md#reports-store-full), and at that of the
room a new version too. People can still share and delete.

!!! warning "Before you set `reports.othersMayChange`"
    Every change by someone else is a version too. 20 of them push out all the owner's own versions, also those
    from before the report was shared. The versions do not say who made them; only the server's log does.

These limits are fixed:

- **One file:** at most 16 MiB, and what the list shows of it at most 64 KiB: its description, values and columns.
- **All lists together:** room for 8 MiB of that. Past it, the reports with the most are listed by name only.
- **At the same time:** a [fixed number](../reference/rest-api.md#uploaded-reports) of uploads, lists and files, over REST and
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
