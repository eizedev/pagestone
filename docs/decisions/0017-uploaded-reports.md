---
title: Uploaded reports belong to who uploaded them, and an update never widens a right
description: Reports people upload are private until shared, live as files in one folder where each change appears whole or not at all, and the sets of scopes that open them never grow.
status: accepted
date: 2026-12-31
---

# 0017 Uploaded reports belong to who uploaded them, and an update never widens a right

Source: [#799](https://github.com/eizedev/pagestone/issues/799).

## Context and Problem Statement

People want to keep report descriptions on the server without asking the operator for each change. Who may
then see and change what, and where do the descriptions live so that none is lost?

## Considered Options

- Rights per area or per report, set by the operator.
- One right to upload into the operator's folder `reports.dir`.
- Each report belongs to the person who uploaded it, and a few scopes say what a person may do.

For the storage: a database, or files.

## Decision Outcome

Chosen option: a report belongs to its owner, the same one who owns the jobs, and is private until the owner
shares it. Five scopes, and two sets of them, `user` and `manager`, are all an operator gives.

- **A set never grows.** A release that brings a new right gives it a scope of its own, which nobody has until
  the operator grants it. So an update gives nobody new rights.
- **A private report answers as a name nobody has**, everywhere. Only a taken name tells that it exists. Who
  manages reports sees its name, its owner and whether it prints, so they can clean up, but not its content.
- **Only who manages reports learns who uploaded one.** A user name is personal data, and printing a shared
  report does not need it: everyone else sees only whether it is their own.
- **Sharing starts with the newest version.** What an author took out before they shared a report stays theirs.
- **A token entry names its `owner`**, so a token that replaces another keeps its reports.
- **An uploaded report that was there first keeps its name**, also when the operator later adds a file of that
  name. A request then prints what it printed before, and an update of the folder changes nobody's report without a
  word. The log names both (`report_in_both`), and the operator can delete the uploaded one or rename the file. The
  other order cannot happen: nobody can upload or share under a name in the operator's folder.
- **The reports are files in `storage.dir`.** Each change is a new numbered file, linked into its place with an
  exclusive hard link. Of two servers on one folder, one wins and the other is told. A crash leaves a change
  whole or absent.
- **No fallback for a volume without such links.** The server refuses changes there and says why, as a
  weaker way could leave half a file.
- **The server never prints an older version in place of a damaged one**, or of one a request names that is gone.

### Consequences

- Good: getting started takes a folder and one line per group.
- Good: no database to run, back up or upgrade.
- Bad: no rights for a team or an area. Sharing is with everyone who may render, or with nobody.
- Bad: the server stores the user name of each person who uploads.
- Bad: a small file stays for each name that was ever used, and some network drives cannot hold the folder.
