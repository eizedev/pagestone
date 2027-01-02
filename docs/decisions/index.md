---
title: Decisions
description: The decision records of Pagestone - each lasting decision with its reason, and what is binding.
---

# Decisions

Each record states a decision and its reason, and links its issue or pull request. It follows the
minimal template of [MADR](https://adr.github.io/madr/).

A record's status says how far it binds:

- **accepted**: binding
- **proposed**: context
- **superseded**: history

A change to an accepted decision is a new record that supersedes or amends the old one.
[0001](0001-record-decisions.md) has the rules and the format. `npm run decisions` checks the
records and writes this list from their front matter.

<!-- The table below is written by npm run decisions. Do not edit it by hand. -->

| Number | Decision | Status | Date |
| --- | --- | --- | --- |
| [0001](0001-record-decisions.md) | Record decisions as decision records | accepted | 2026-12-16 |
| [0002](0002-neutral-and-offline.md) | Neutral and offline by design | accepted | 2026-12-16 |
| [0003](0003-design-tokens.md) | Design tokens in DTCG form from one source, with print units | accepted | 2026-12-16 |
| [0004](0004-dtcg-subset.md) | The part of DTCG the token schema reads | accepted | 2026-12-16 |
| [0005](0005-messages-without-pagestone.md) | Engine messages and schemas do not name Pagestone | accepted | 2026-12-16 |
| [0006](0006-install-browser.md) | Pagestone installs the print browser of an npm install with a command of its own | accepted | 2026-12-17 |
| [0007](0007-browser-consent.md) | The print browser downloads only with consent, into a folder of its own | accepted | 2026-12-19 |
| [0008](0008-sandbox-levels.md) | Chromium never prints without its sandbox, and a lowered sandbox is the operator's choice | accepted | 2026-12-19 |
| [0009](0009-full-refuses-setuid-helper.md) | The sandbox level full refuses the setuid helper whatever its filter | accepted | 2026-12-19 |
| [0010](0010-problem-code-names.md) | Each problem code names its subject first, and carries one exit code and one status | accepted | 2026-12-20 |
| [0011](0011-renamed-service-links.md) | A renamed service links no Pagestone docs or support by default | accepted | 2026-12-20 |
| [0012](0012-design-token-names.md) | Design token names follow one scheme of groups and variants | accepted | 2026-12-20 |
| [0013](0013-elkjs-licence-exception.md) | The elkjs inside Mermaid's build is an exception to the permissive licence rule | superseded | 2026-12-20 |
| [0014](0014-no-elkjs-licence-exception.md) | The licence rule has no exception for elkjs any more | accepted | 2026-12-27 |
| [0015](0015-report-by-name-decides-its-design.md) | A report on the server decides its design and its checks | accepted | 2026-12-29 |
| [0016](0016-named-value-placeholders.md) | Named values are filled in as plain text, and only declared ones | accepted | 2026-12-29 |
| [0017](0017-uploaded-reports.md) | Uploaded reports belong to who uploaded them, and an update never widens a right | accepted | 2026-12-31 |
| [0018](0018-operator-design.md) | The operator's design is a default, and a broken file refuses only what needs it | accepted | 2027-01-01 |
| [0019](0019-operator-fonts.md) | The operator's fonts come as files and are read by Pagestone itself | accepted | 2027-01-02 |
| [0020](0020-template-holds-the-look.md) | A template holds the whole look, and is its only place | accepted | 2027-01-02 |

<!-- End of the written table. -->
