---
title: Versioning
description: How Pagestone numbers its releases, what counts as its public interface, and how a deprecation works before something goes away.
---

# Versioning

This page says when a release of Pagestone may break your setup, and what counts as a break.
Pagestone follows [Semantic Versioning](https://semver.org/). It publishes no prerelease versions
such as `0.2.0-rc.1`: each release is a plain `x.y.z`.

## The promise

### Before 1.0.0

Pagestone is 0.x and under active development.

- A minor release, from 0.y to 0.(y+1), can break things. A patch release does not, except under
  [the security exception](#the-security-exception).
- Each break is marked **Breaking** in the [changelog](https://github.com/eizedev/pagestone/blob/main/CHANGELOG.md),
  with who is affected. Its section on the [upgrading page](upgrading.md) says what to do.

In a project's `package.json`, a caret range on a 0.x release such as `^0.1.0` covers patch releases
only, so `npm update` stays on the same minor release.

### From 1.0.0

| Release | May contain |
| --- | --- |
| Patch (1.2.3 to 1.2.4) | fixes only |
| Minor (1.2 to 1.3) | additions. What is to go away is only deprecated |
| Major (1 to 2) | removals of deprecated things. This is the only place for them |

If you take minor and patch releases automatically, nothing breaks without a warning first, except
under [the security exception](#the-security-exception).

### The security exception

A security fix may close an unsafe default or limit in a minor or patch release. Such a change:

- is marked **Security** in the changelog
- comes with a way to detect it, for example a log line or a message at start
- comes with a way back to the old behaviour, for example a setting the operator raises again

## What is public interface

These are the parts a break can hit. A change to them follows [the promise](#the-promise).

A change is breaking when a request, a file, a command or a configuration that worked before fails,
or gives a different meaning, without a change on the caller's side. Adding something new, such as
an optional field, a route or a flag, is not breaking.

- **The REST API under `/v1`**: its routes, methods, status codes, the bodies and headers of its
  answers that the OpenAPI document lists, such as `Location`, `Retry-After`, `X-Request-Id`,
  `Report-Warnings` and `Report-Warnings-Count`, and the OpenAPI document itself. From 1.0.0 on, a break of the API needs a new path, `/v2`. The health routes `/healthz`
  and `/readyz` and their answers count too.
- **Sign-in**: the names of the [scopes and sets](reference/tokens.md#scopes), and which scopes a set
  holds. A release that adds a scope puts it into no set, so nobody gets rights by an update.
- **Webhooks**: the `Webhook-Url` header, the [message](reference/webhooks.md#the-message) with its
  types and fields, and its [signature](reference/webhooks.md#verifying-a-webhook): its headers, its
  scheme and the route of the public keys.
- **Error and warning codes**, on every interface: the `code` of each error and each warning, its
  level, and the names of the fields they carry; the [problems](reference/problems.md) page lists
  them. A code keeps the exit code it leads to on the command line, and the `status` of
  the RFC 9457 Problem Details answer it leads to over REST. The codes of validation come inside
  the `errors` of `request-invalid`; the [schemas](reference/schemas.md#errors) page lists them.
  Match on `code` and `path`, not on the text or on `schemaPath`, which points into a schema file
  and changes when a schema is rearranged. A new code
  for a new kind of failure is no break. Renaming or removing a code, changing its exit code or
  status, or giving a failure a new code in place of its old one, such as `maxSize` for
  `maxLength`, is one. A new warning is no break either, though a render that
  [fails on warnings](reference/problems.md#failing-on-warnings) fails on it too.
- **`schemaVersion` and the field names of every schema**: the request, the report schema, the
  design tokens and the data formats Pagestone reads. The names of the schema files count too, such
  as `report-1.json`, with their `$id` addresses below the branding setting `schemaBaseUrl`.
  [Versions of a schema](#versions-of-a-schema) says what a change means.
- **Design token names**, and the CSS names they become, such as `--ps-color-accent`
  ([how the names are built](reference/design-tokens.md#how-the-names-are-built)). Templates and
  design files refer to them by name.
- **The files and fields of a template's folder**, and the
  [classes its `layout.css` may rely on](reference/templates.md#the-classes-of-a-layoutcss), such as `.ps-cover`.
- **The commands**: the server's command name `pagestone-server`, and the command line: its
  command name `pagestone`, its commands, flags, exit codes, and what it
  writes to standard output. The display name an operator sets for help and messages
  (`branding.name` or `PAGESTONE_CLI_NAME`, default `pagestone`) does not change the command name.
- **The server's log**: the names of its events and fields, and the values of `level`,
  `severity`, `outcome` and `reason` ([operations and logs](reference/operations.md)). A new event
  or field is no break; the wording of `msg` is a message.
- **The MCP tools**: their names and their input and output schemas. A changed tool description is
  no break, but MCP clients must reconnect to see it, and the changelog says so.
- **Settings**: the environment variables with the prefix `PAGESTONE_`, with the unit and meaning
  of each, the `--config` option and `PAGESTONE_CONFIG`, and the keys of the configuration file
  with its schema `config-1.json` ([configuration](reference/configuration.md)). From 1.0.0, a
  renamed setting is deprecated, and Pagestone still reads the old name.
- **What a template can use**: the names of the fields and filters a template receives, and the
  folder of an operator's own templates with the fields of its `template.json`
  ([your own templates](concepts/templates.md#your-own-templates)).
- **Limits and defaults**: the [limits of a document](reference/schemas.md#limits), the fixed
  limits of blocks, text, diagrams and templates, and the default of every setting. Lowering a
  limit or a default is a break, except under [the security exception](#the-security-exception).
  Raising one is no break. The changelog names it, since a job may then need more memory.
- **The supported Node.js versions**, as `engines` in `package.json` names them: each long-term
  support line until Node.js ends its support, such as Node.js 24 until April 2028. Dropping a line
  or raising the lowest release of one is a break.
- **The container image**: its tags, port, mount paths and entrypoint.

These are not public interface. They can change in any release, and the changelog names a change
people will notice:

- The look of the default templates, down to the pixel. A PDF is not compared byte by byte.
- The wording of messages and of the command line's help.
- The JavaScript modules inside the package. The package has no entry point: `import` of
  `pagestone` or of a path inside it fails. Use the command line, REST or MCP; a page that
  documents a JavaScript export as public makes it public.
- The bundled versions of Chromium, ECharts, Mermaid and the fonts, as long as the output keeps its
  meaning.

## Versions of a schema

The request, the report and the design name the version of their schema in `schemaVersion`, and
each version has a schema file of its own, such as `report-1.json` ([schemas](reference/schemas.md)).

- A new optional field, or a new allowed value such as a block type, comes without a new
  `schemaVersion`. An older Pagestone refuses a document that uses it, with the code
  `additionalProperties` or `enum`.
- Renaming or removing a field, making a field required, or changing what
  a field or value means brings a new `schemaVersion` and a new file, such as `report-2.json`.
- From 1.0.0, the old version goes away only through [a deprecation](#how-a-deprecation-works):
  Pagestone still reads it, turns it into the new one and warns, until the next major release.
  Before 1.0.0, a minor release may stop reading it, marked **Breaking** in the changelog.

## How a deprecation works

From 1.0.0, nothing public goes away without a deprecation first.

1. **An id.** Each deprecation gets a number of its own, `PGS-DEP-NNNN`, counted up from
   `PGS-DEP-0001`. An id never changes, even if the deprecation is withdrawn.
2. **A warning.** Using the old form warns at run time, in the way that fits the interface. A REST
   answer carries a `Deprecation` header. The command line writes a line to standard error. A
   configuration key gives a log line. Every warning names the id and the replacement.
3. **Old input keeps working.** Where possible, Pagestone reads the old form and turns it into the
   new one until the next major release.
4. **A register entry.** The [register below](#register) lists the id, what is deprecated, the
   replacement, the release that deprecated it and the earliest release that removes it.
5. **A changelog entry and an upgrading section.** The changelog names the id. The
   [upgrading page](upgrading.md) says what to change while the deprecation's release is the newest.

Removal comes no earlier than the next major release.
[CONTRIBUTING.md](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#deprecate-something)
says what a pull request that deprecates something delivers.

## Register

A withdrawn deprecation stays listed with its id.

<!-- An entry looks like this:
| PGS-DEP-0001 | the request field `oldField` | `newField` | 1.2.0 | 2.0.0 |
-->

| Id | Deprecated | Replacement | Since | Earliest removal |
| --- | --- | --- | --- | --- |

## Where this comes from

The rules follow what other projects do:

- [Node.js](https://nodejs.org/api/deprecations.html) numbers each deprecation (`DEP0001`) and never
  changes an id, even when it withdraws a deprecation.
- [Kubernetes](https://kubernetes.io/docs/reference/using-api/deprecation-policy/) removes an API
  element only by incrementing the version of its API group.
- [RFC 9745](https://www.rfc-editor.org/rfc/rfc9745) defines the `Deprecation` header for HTTP.
