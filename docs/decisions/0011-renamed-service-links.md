---
title: A renamed service links no Pagestone docs or support by default
description: Once branding.name is set to another name, the docs links and the support line default to none; an explicit value still wins.
status: accepted
date: 2026-12-20
---

# 0011 A renamed service links no Pagestone docs or support by default

Amends [0002](0002-neutral-and-offline.md) and [0005](0005-messages-without-pagestone.md). Source:
[#567](https://github.com/eizedev/pagestone/issues/567), found in the review before 0.1.0
([#41](https://github.com/eizedev/pagestone/issues/41)).

## Context and Problem Statement

0002 gives each setting an operator can replace "a default that says Pagestone and links its docs",
and 0005 keeps those defaults. So an operator who set only `branding.name` still sent callers to
Pagestone's site and issue tracker: in the help, in errors and in the docs links. PRODUCT.md says an
operator can run the service as if they had built it themselves. Such an operator rarely expects
callers to reach the project's tracker.

## Considered Options

- Defaults that follow the name: under another name, `branding.docsUrl` and `branding.support`
  default to none. An explicit value, or `none`, still wins.
- Fixed defaults, as before: the operator sets both settings to `none` after the name.

## Decision Outcome

Chosen option: defaults that follow the name, because a renamed service should not point callers
at a product they do not know.

- With `branding.name` unset or `Pagestone`, `branding.docsUrl` and `branding.support` default to
  Pagestone's site and tracker, as before.
- With any other name, both default to none. An operator who wants links sets them.
- The configuration's JSON Schema gives Pagestone's links as the `default` of both. Its
  descriptions say only that they are none under another name, so they name no product (0005).
- The other branding settings keep their defaults. The JSON Schemas' base URL stays Pagestone's,
  as [branding](../reference/branding.md#removing-the-name-completely) explains.

### Consequences

- Good: setting the name alone removes every link to Pagestone that callers see.
- Bad: an operator who renamed the service and wants Pagestone's docs linked sets `docsUrl`
  explicitly.
- Bad: an editor that fills in a schema's `default` writes Pagestone's links into the file of a
  renamed service.
