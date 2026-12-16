---
title: Command line
description: The Pagestone command line - render a request to a PDF or validate it, with data sets from files under one root folder, errors as text or JSON, and exit codes for scripts.
---

# Command line

The command `pagestone` prints a render request to a PDF, or checks a request without printing.
It is the way in for scripts and CI. This page lists its commands, options, exit codes and errors.

It comes with the npm package `pagestone`. Printing needs Chromium, installed once as
[printing](../concepts/printing.md#installing-chromium) says. Validating does not.

## Commands

```bash
pagestone render request.json --data services=services.csv --output report.pdf
pagestone validate request.json
pagestone --help
pagestone render --help
```

| Command | What it does |
| --- | --- |
| `render [request]` | Prints the request to a PDF. |
| `validate [request]` | Checks the request against the [schemas](schemas.md) and lists every error. It prints nothing and reads no data file. |

The request is a JSON file as the [request schema](schemas.md) describes. Without a file name, or
with `-`, the command reads it from standard input. A request file must be a regular file, so a
pipe such as `<(command)` is refused: give `-` and pipe it to standard input instead. A request is
at most 64 MiB; a larger one is refused before it is read.

## Options

| Option | Commands | What it does |
| --- | --- | --- |
| `-o`, `--output <file>` | `render` | Writes the PDF to this file. Without it, or with `-`, the PDF goes to standard output. |
| `--data <name>=<file>` | `render` | Gives the content of the data set `<name>` as a file. Once per data set. |
| `--root <folder>` | `render` | The folder every `--data` file must lie in. |
| `--json` | both | Writes an error as one JSON object to standard error. |
| `-h`, `--help` | both | Shows the help of the command. |
| `--version` | none | Shows the version, given without a command. |

Without `--output`, `render` refuses to write a PDF to standard output when that is a terminal:
give `--output`, or send standard output to a file. It writes the PDF only once it is printed and
checked, so a render that fails before it prints leaves no file behind. It writes the output file
as a shell redirection would: an existing file is replaced, a link is followed, and a device such
as `/dev/stdout` works, without the check for a terminal. A write that fails part-way, or is
interrupted, can leave a partial file.

## Data files and the root folder

A request names its [data sets](../concepts/data.md#data-sets-in-a-request). A data set without
inline `content` gets its content from a file the command line is given with `--data`. The
command reads such a file only when it lies under the root folder:

- The root is the folder `--root` names. Without it, it is the folder of the request file, or the
  current folder when the request comes from standard input.
- A path is taken from the current folder, as a shell completes it. An absolute path works too.
- A path with `..` is refused, also when it would stay under the root.
- The path is resolved with its symbolic links. A link that leads outside the root is refused,
  whether it is the file itself or a folder on the way.
- Only a regular file is read: a folder, a device such as `/dev/zero` and a named pipe are refused.
- The resolved file is opened without following a link in its last part, and checked on the open
  file. A folder on the path that someone swaps for a link at the same moment is not seen. So give
  a root that only you, or people you trust, can write to. A hard link counts as a file under the
  root.
- A data file is at most 10 MiB, and all of them together at most 32 MiB, the
  [data limits](../concepts/data.md#limits). A file over its limit is refused before it is read.

A `--data` for a name the request does not have fails, and so does a data set with content both
inline and from a file. The command line reads no other file, and it makes no network connection
([network requests](../network-requests.md)).

## Errors

Errors go to standard error; standard output carries only the PDF. No error shows a stack trace.
As text, an error names its code in parentheses, the place in the request where it knows one, and a
hint:

```text
pagestone: request.json is not a valid render request. (request-invalid)
  /report/sections/0/blocks: Is missing. (required) The blocks of the section, at most 1000.
```

With `--json`, the same error is one JSON object on one line:

```json
{
  "code": "request-invalid",
  "message": "request.json is not a valid render request.",
  "errors": [
    {
      "path": "/report/sections/0/blocks",
      "schemaPath": "report-1.json#/properties/sections/items/required",
      "code": "required",
      "message": "Is missing.",
      "hint": "The blocks of the section, at most 1000."
    }
  ]
}
```

| Field | What it is |
| --- | --- |
| `code` | what went wrong. Match on it, not on the message |
| `message` | the error in words |
| `hint` | what to do about it, when there is a hint |
| `path` | the place in the request as a JSON Pointer, such as `/data/0` or `/report/sections/1/blocks/0/sort` |
| `errors` | for `request-invalid`: every error validation found, as the [schemas page](schemas.md#errors) describes |
| `budget` | for `report-too-large`: the setting, its limit and what was counted ([limits](../concepts/limits.md#a-report-over-its-budget)) |

The codes of the engine pass through unchanged: those of [validation](schemas.md#errors), the
[data](../concepts/data.md#errors), the [blocks](blocks.md), the
[templates](../concepts/templates.md), the [print engine](../concepts/printing.md) and the
[print budget](../concepts/limits.md), and the
[time limit of a render](../concepts/index.md#the-time-limit-of-a-render). The command line
renders with the default limits until the server's settings make them adjustable
([#30](https://github.com/eizedev/pagestone/issues/30)). The REST API
will answer with the same codes ([#31](https://github.com/eizedev/pagestone/issues/31)). The
command line adds its own:

| Code | What went wrong |
| --- | --- |
| `usage` | an unknown command or option, a missing value, or a `--data` without a name or a file |
| `request-syntax` | the request is not JSON in UTF-8 |
| `request-invalid` | the request does not match the schemas; `errors` lists why |
| `file-not-found` | a file does not exist |
| `file-outside-root` | a data file lies outside the root folder, uses `..` or links outside |
| `file-not-regular` | a file is a folder, a device or a named pipe |
| `file-not-folder` | the root is not a folder |
| `file-too-large` | a file, standard input or the data files together are over their limit |
| `file-unreadable` | a file cannot be read: for lack of permission, a loop of symbolic links, or another file system error |
| `file-unwritable` | the PDF cannot be written to the output file, or standard output closed first |
| `internal` | an error the command line did not expect: a bug, to be reported |

## Exit codes

| Exit code | Meaning |
| --- | --- |
| 0 | Done: the PDF is written, or the request is valid. |
| 1 | The request or its data cannot be rendered as sent: it is not valid, or the engine refused it. |
| 2 | Wrong usage: an unknown command or option, or a missing value. |
| 3 | A file cannot be read or written, or is refused: outside the root, too large, not a file. |
| 4 | The PDF engine failed on its own, such as a browser that is not installed. |
| 5 | An unexpected error: a bug, to be reported. |

## The display name

The help and the messages call the command by its display name: `pagestone` by default. An
operator sets another one in the environment variable `PAGESTONE_CLI_NAME`; the branding settings
will add `branding.name` ([#25](https://github.com/eizedev/pagestone/issues/25)). Control
characters are removed, and the name is cut to 64 characters.

The command itself stays `pagestone`. An operator who wants another command name adds a symbolic
link. The display name never comes from the name the command was started under: a shell alias, a
wrapper script and the npm shim on Windows show the real script path there
([decision 0002](../decisions/0002-neutral-and-offline.md)). The messages of the engine, such as
those of validation, do not use the display name yet (#25).
