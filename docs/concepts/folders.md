---
title: Changing files while the server runs
description: Add, change and remove templates and report descriptions, and change the design and the logo, while the server runs - when a change counts, what happens to a broken file, an empty folder and the renders that run, and what the log says.
---

# Changing files while the server runs

The server takes over changes in the operator's files while it runs: the folders of
[`templates.dir`](templates.md#your-own-templates) and [`reports.dir`](reports.md#the-folder), the
[design](design-tokens.md#the-operators-design) of `design.file` and the
[logo](../reference/branding.md#the-logo) of `branding.logo`. Put a file in, change it or remove it, and
it counts within about 20 seconds, without a restart. [Uploaded reports](uploaded-reports.md) are in no such folder:
their changes count at once. The [log](#what-the-log-says) says what the server
took over.

A command of the command line, and `pagestone mcp`, read the files once, when they start.

## When the server looks

Every 10 seconds the server looks at these folders and files. It compares names, sizes and times, and opens no
file. It takes a change over when two looks in a row see the same files. A file that is still being
copied has another size at each look, so the server waits until the copy is done.

The setting [`folders.reloadMs`](../reference/configuration.md#the-folders), or the variable
`PAGESTONE_FOLDERS_RELOAD_MS`, changes the time between two looks. With `0` the server reads them
only when it starts.

A template and the reports that use it are taken over together. When a template has several files, or
a report needs a new template, copy them in one go.

## Renders that run

A render goes on with the template, the report, the design and the logo it began with. A [job](../reference/rest-api.md#jobs)
does so too, also while it waits. No change cancels one. The next request gets the new files.

## A broken file

Each file counts for itself. When you change two and one of them is broken, the other one counts.

- **It was fine before:** the last good state still prints, and callers notice nothing.
- **It is new:** a request for it fails with [`report-broken`](../reference/problems.md#report-broken)
  or [`template-broken`](../reference/problems.md#template-broken), and the message names the reason.
- **It is the design, the logo or the default template:** without a last good state, only the prints
  that need it fail. Every report needs the [design](design-tokens.md#the-operators-design), only a cover
  the [logo](../reference/branding.md#the-logo), and only a request without a template the
  [default template](../reference/templates.md#the-default-template).
- **The server starts with it:** it is as a new one, unless the server [kept its last good
  state](#after-a-restart).

A report whose changed file names a broken new template also prints as before.

To check a file first, run `pagestone reports` with a folder that holds the new files. It ends with exit
code 1 and names every problem.

## After a restart

Set [`storage.dir`](../reference/configuration.md#the-storage-folder), or the variable
`PAGESTONE_STORAGE_DIR`, to a folder that outlives a restart, such as a volume
([in a container](uploads-setup.md#in-a-container)). The server keeps the last
good state of every template and report, of the design and of the logo there. A file that is broken at the next start then prints in
that state, and the log names the file and the reason.

Without the setting, a broken file has no last good state after a restart, and what needs it fails. All
other reports print.

The server keeps the state by the path of each folder and file. Servers with the same
folders may share one `storage.dir`. Servers whose folders have the same path but hold other files, such
as in two containers, each need a `storage.dir` of their own. When you give one of them
another path, the server starts without a kept state for it, and the old copies stay in `storage.dir`
under `last-good` until you delete them.

## A deleted file

A deleted file counts as any other change: once two looks in a row see the same files. A request that
names the report then fails with [`report-unknown`](../reference/problems.md#report-unknown). The same
holds for several files at once, and for all reports of an area.

The design and the logo are named by a setting, so a missing file counts as [broken](#a-broken-file): the
last good state still prints. To go without one, take the setting out and restart the server.

## An empty folder

A folder that is suddenly empty or cannot be read changes nothing: a volume that is not mounted looks
like that. The server keeps every template or report it had from this folder, and the log says so. The
same holds for an area, a folder of reports in `reports.dir`, that cannot be read.

So the last template, or the last report, stays when you delete it. If the folder is meant to be empty,
restart the server: it then takes the folder as it is. The log line says so too.

With [`storage.dir`](#after-a-restart), the last good state stays there until the folder holds files again,
in case a volume was only missing. So a broken file with the name of a template or report you deleted this
way prints the old one, and the log says so.

## What the log says

| [Event](../reference/operations.md#events) | What happened |
| --- | --- |
| `folders_changed` | The server took a change over: what was `added`, `changed`, `corrected` and `removed` |
| `report_broken`, `template_broken` | A file is broken, with the reason, and whether its last good state still prints |
| `design_broken`, `logo_broken`, `default_template_unknown` | The design or the logo is broken, or no template has the name of `templates.default`, with the reason and what fails |
| `folder_untouched` | A folder is empty or cannot be read, so what it held stays |
| `last_good_not_kept` | The server could not write to `storage.dir`. It goes on, and tries again with the next change |
| `folders_changing` | The files still change, so the server waits |

Each problem is on a line once, when it comes up.

## In containers

Mount the folder, not a single file. A mounted file stays the old one when an editor or a tool puts a
new file in its place. For a ConfigMap, see
[Kubernetes](../getting-started/kubernetes.md#folders).
