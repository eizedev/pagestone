---
title: A template holds the whole look, and is its only place
description: Colours, fonts, logo, header and layout of a report come from a template and the templates it extends, over the operator's default template; a request names a template or sends the content of one for that print alone, a report on the server names one, and the settings for a design and a logo are gone.
status: accepted
date: 2027-01-02
---

# 0020 A template holds the whole look, and is its only place

Amends two records. In [0015](0015-report-by-name-decides-its-design.md), that a caller who
names a report on the server may not choose its template, and that the report holds design tokens. In [0018](0018-operator-design.md), the order
of the designs and what a broken default template refuses. What is said here takes the place of these parts.

Source: [#842](https://github.com/eizedev/pagestone/issues/842).

## Context and Problem Statement

The look of a report had five places: the request's design tokens, those of a report on the server, a setting for
the operator's design, one for the logo, and the template for the layout. A template with its own colours was not
possible, and nobody could say from one place why a report looks as it does. Where does the look belong?

## Considered Options

- Keep every place, and let a template hold a design too, as one more layer.
- A template holds the whole look. The other places stay for a while and warn.
- A template holds the whole look and is the only place for it. The other places go at once.

For what is sent or set at a place that is gone:

- Ignore it, with a warning.
- Refuse it, and say what to do.

For a caller who needs a look only once, and cannot or does not want to put a template on the server:

- Every look has to be a template on the server first.
- The request keeps its field `tokens` beside `template`.
- `template` takes a name or the content of a template.

## Decision Outcome

Chosen option: a template is the only place. It is a folder in which every file is optional, so that a design and a
logo alone are a template. A template can extend another one and holds only what differs.

The look comes value by value from the strongest place: the template the request names with those it extends, then the
default template with those it extends, then Pagestone's default design. Only the logo of a cover can come with the
report, since it may be content, such as a customer's logo. The layout comes from the named template and those it
extends alone: an invoice stays an invoice under a default template for reports.

A request that names a report on the server may also name a template. The report's own stays the default. The
checks of the data, the locale and the texts stay the report's, as 0015 says.

Chosen option for a look needed once: `template` takes a name or content. What the server can keep, a caller can also
send with a request, and keeping it is always their choice. The content is `{ "extends": ..., "design": ... }`, both
optional. `extends` is the field of a `template.json` and takes only the name of a template on offer, `design` is the
document of a `design.json`. It is resolved as a folder with the same files, over the same default template, so the order
above has no extra place. Without `extends`, it lies over the template that would print without it: that of the
report on the server, or else the default template. A folder without `extends` builds on `report`. But a folder is a template of its own, while what a
request sends changes one print, and whoever sends one colour must not lose the company's layout
without a word. It holds for its own print: it joins no list
and no last good state. A field `tokens` beside `template` would have been a second place for the look again.

The content comes from a caller, so it passes the checks of a design in a folder, and an error names its place in the
request. One check waits: a folder is refused for a colour, a font list or a length that a chart or a diagram cannot use,
since any report may draw one. A single print is refused for it only when its report draws one.

A layout, CSS, a logo and pictures are refused for now: they need a security review of their own, and the form has
room for them. A report on the server names its template and holds none, so that a template is corrected in one
place.

Chosen option for what is gone: refuse it and say what to do. A report that prints without its colours looks
right at first sight and may reach a customer. Keeping the old places beside the new one would keep the question
this record answers.

Since each print takes its look from the default template, a broken or unknown one without a last good state refuses
every print. What 0018 says of the last good state stays, and so does what it says of a broken logo: only the prints
that show it are refused. That is now also a header or a footer with the logo. A font a design names first and no
file has still makes the design broken, now in any template.

### Consequences

- Good: one folder holds the look, can be copied, versioned and tried on the command line before a server has it.
- Good: a change in the company's template reaches every template that extends it.
- Good: a caller with REST or MCP alone can change a colour for one report, and leaves nothing on the server.
- Bad: a layout, CSS or a logo still takes a template that the operator puts on the server.
- Bad: the same content without `extends` can print in another layout once it lies in a folder. Whoever keeps it there
  writes the template it builds on into `extends`.
- Bad: whoever used one of the old places has to move it. The files stay as they are, and
  [Upgrading](../upgrading.md#from-0-5) has the steps.
