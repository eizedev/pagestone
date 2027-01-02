---
title: Printing
description: How Pagestone prints a document to PDF in Chromium, why nothing in the document can run code, read a file or reach the network, and how every finished PDF is checked.
---

# Printing

Pagestone prints the finished HTML of a report to PDF in Chromium. Chromium runs headless, as
Playwright's headless shell, behind an engine interface; another engine can take its place later
([#55](https://github.com/eizedev/pagestone/issues/55)). This page is for operators who run
Pagestone and for anyone who checks what it can reach.

## Installing Chromium

The [container image](../getting-started/container.md) brings Chromium and downloads nothing. An
npm install brings no browser. Each Pagestone version prints with the headless shell that its
Playwright version names, so after an update that build can be missing. Pagestone downloads it only
with consent: a yes in the terminal, the operator's setting `browser.autoInstall`, or the command
`pagestone install-browser`. It never downloads while it prints or answers a request, and keeps the
browser in a folder of its own ([decision 0007](../decisions/0007-browser-consent.md)). Without
consent, a render fails with the code `browser-missing` and lists the ways to install it.

After an install, Pagestone starts the browser once with its sandbox;
`pagestone install-browser --check` repeats that check without a download. The
[command line page](../reference/cli.md#the-print-browser) says what it downloads, from where, to
which folder, and what a render asks.

## The sandbox

Chromium always runs with its sandbox on. Pagestone reads the command line of the running browser
and refuses to work if it finds a switch that turns the sandbox off, in whole or in part. On Linux,
Chromium itself refuses to start when it cannot set up its sandbox.

On Linux, Chromium needs one of two ways to set up its sandbox: unprivileged user namespaces, or
its `setuid` helper `chrome-sandbox`. It uses user namespaces where it can, and the helper only
where it cannot. Where it can use neither, it does not start ("No usable sandbox!", which
Playwright reports as "Chromium sandboxing failed!"), and the engine fails with the code
`browser-sandbox`. The headless shell of an npm install brings no helper; the
[container image](../getting-started/host.md#a-host-without-user-namespaces) does. User
namespaces must be allowed in each of these places:

- **The kernel** must offer user namespaces. An old kernel without them, such as Linux 4.4 on some
  NAS appliances, needs the `setuid` helper and the [sandbox level](#the-sandbox-level) `setuid`.
- **A container's seccomp profile** must allow creating them. Docker's default profile blocks it,
  so Chromium does not start in a container with that profile, even on a recent kernel. Give the
  container a profile that allows it; a profile that switches seccomp off is not needed. The
  [container image](../getting-started/host.md) brings one.
- **AppArmor** on Ubuntu 23.10 and later keeps programs out of user namespaces unless a profile lets
  them in. Give the headless shell such a profile, as
  [Chromium's AppArmor notes](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)
  describe.

`pagestone install-browser --check` starts the browser once with its sandbox, so an operator can
test a host before the first report. Running Chromium without its sandbox is not an option
([decision 0008](../decisions/0008-sandbox-levels.md)).

An installed browser that does not start for another reason fails with the code `browser-launch`. On
Linux, that is often a missing system library: the message names it, and its link goes to
[the list of libraries](../reference/cli.md#libraries-on-linux). A start that takes longer than
`limits.browserStartMs` fails with `browser-launch` too
([the time limit](index.md#the-time-limit-of-a-render)).

Chromium gets only a short list of environment variables: those for its fonts, `SystemRoot` on
Windows, and a temporary folder of its own.
[`browser-environment.ts`](https://github.com/eizedev/pagestone/blob/main/src/engine/pdf/chromium/browser-environment.ts)
lists them with the reason for each. So configuration and secrets passed by environment stay with
Pagestone, and no variable that names a library, a hook, a sandbox helper or a proxy reaches
Chromium, such as `CHROME_DEVEL_SANDBOX` or `LD_PRELOAD`.

### Which layers run { #which-layers-run }

On Linux, Chromium's sandbox has two layers. The first gives each page namespaces of its own, so
it sees no other process. User namespaces or the `setuid` helper set them up. The second layer is
the seccomp-bpf filter, which limits the system calls a page may make. A kernel without
seccomp-bpf leaves the second layer out, and Chromium says so only in its verbose log.

So Pagestone reads which layers the running browser has. It opens a blank page and reads the
files of that page's process in `/proc`, against the browser's own:

| Value | What the page's process shows |
| --- | --- |
| `namespaces+seccomp` | a user namespace of its own (its `uid_map` differs from the browser's) and a filter of Chromium's own |
| `namespaces` | a user namespace of its own, without a filter of Chromium's own |
| `setuid+seccomp` | the `setuid` helper's namespaces, see below, and a filter of Chromium's own |
| `setuid` | the same, without a filter of Chromium's own |
| `setuid+unknown` | the same, where Pagestone cannot tell whether a filter is Chromium's own, see below |
| `seatbelt` | on macOS: the system's sandbox, which Pagestone does not read from the processes |
| `windows` | on Windows: the system's sandbox, which Pagestone does not read from the processes |
| `unknown` | anything Pagestone cannot read or prove, see below |

The page runs in the `setuid` helper's namespaces when it has a PID namespace of its own in the
browser's user namespace, and the helper is next to the browser. A kernel without user namespaces
has no `uid_map` for any process, Pagestone's own included. There the helper is the only sandbox
Chromium starts with, so the page's PID namespace of its own is enough. A `uid_map` that exists but
cannot be read proves nothing.

A filter counts as Chromium's own when the page has one (`Seccomp: 2`) and the browser has none,
or when the page has more filters than the browser (`Seccomp_filters`). A container's seccomp
profile gives the browser a filter too, so on a kernel before Linux 5.9, which does not count
filters, the filter cannot be told. With a user namespace, the value there is `unknown`; with the
`setuid` helper, it is `setuid+unknown`. These are `unknown` too:

- pages whose processes disagree
- a kernel before Linux 4.1 with user namespaces, which has no `NSpid`, so the helper's PID
  namespace cannot be seen
- a page whose `uid_map` equals the browser's while the helper is not proven, as where the browser
  itself runs in a user namespace that keeps its user's id

Pagestone never reports more layers than it read.

`pagestone install-browser --check` shows the value, and so does the server's `ready` line
([events](../reference/operations.md#events)). Pagestone reads them at each start of the browser
and checks them against the sandbox level.

### The sandbox level { #the-sandbox-level }

The setting `browser.sandbox` (`PAGESTONE_BROWSER_SANDBOX`) says which layers the browser must have
before Pagestone prints:

| Level | Prints with | Refuses |
| --- | --- | --- |
| `full`, the default | `namespaces+seccomp`, `seatbelt`, `windows`, and `unknown` | `namespaces` and every value of the `setuid` helper: the browser fails to start with the code `browser-sandbox`, and the message names the setting |
| `setuid` | every value, also the `setuid` helper without the seccomp-bpf filter | nothing: Chromium itself refuses to start without a sandbox |

`full` refuses only layers it has read. Where they cannot be read (`unknown`), it prints, and warns
that it could not check them: `sandbox_unknown` on the [events](../reference/operations.md#events),
and a `Warning:` line in `install-browser --check`, `render` and `mcp`.

Set `setuid` only on a host whose kernel cannot give Chromium user namespaces, or has no
seccomp-bpf, such as Linux 4.4 on some NAS appliances. It costs the second layer. Without the
filter, code that takes over a page can make every system call the kernel offers, and a kernel
bug in any of them can lead out of the sandbox. The namespaces of the helper still keep the page
away from other processes, the network and the file system. At this level:

- When the layers lack the filter or cannot be read, the server warns once the browser started
  (`sandbox_reduced` on the [events](../reference/operations.md#events)). `install-browser --check`
  adds a `Warning:` line, and `render` and `mcp` write it to standard error when the browser
  starts, once for each different warning.
- The `started` line, `install-browser --check` and `--version` show the level.
- A server without sign-in that other machines may reach does not start, unless the operator also
  sets `server.allowUnauthenticatedSetuid`
  ([running without sign-in](../reference/rest-api.md#running-without-sign-in)).
- The helper needs root's rights for a moment: the container needs the capabilities `SYS_ADMIN`
  and `SYS_CHROOT` and no `no-new-privileges`
  ([a host without user namespaces](../getting-started/host.md#a-host-without-user-namespaces)).

## The print page

Each document is printed on a page that cannot reach anything outside it. Each of these layers
catches something the others miss:

| Layer | What it stops |
| --- | --- |
| The content is set directly, not loaded from a file | the page has no file address, so Chromium refuses every `file:` resource |
| JavaScript is off | scripts, inline or in SVG, also when the document brings a looser policy of its own |
| Every request but `data:` is aborted | images, fonts, style sheets and frames from any address, and the request of a meta refresh |
| A content security policy | everything from anywhere but `data:`, before a request starts; a second policy in the document loosens nothing |
| A meta refresh fails the job | a document that would replace itself with another page, or with a blank one |
| A declarative shadow root, a frame, an object or an embed fails the job with `print-markup` | a document inside the document, whose links the link check below would not see |
| SVG animation fails the job with `print-markup` | an animation that sets a link's target after the link check |
| A navigation of the page fails the job | anything else that leaves the page while it prints |
| Only `https`, `mailto` and `#` links; the same for any `href` in SVG and MathML, where elements that are not links may also keep `data:` images. A `mailto` link may carry only the fields `subject`, `body`, `cc` and `bcc` | links to `javascript:`, `file:` and other targets, and mail links with other fields, such as an attachment; the link text stays |

So a document brings everything it shows: images and fonts as `data:` addresses, charts and diagrams
as SVG. A document starts with `<!doctype html>`; anything but white space before it, a comment
too, makes the page print in quirks mode.

Every font of the document is loaded before it prints. Chromium would load one only for an element that
uses it, so a header, a footer or a page number in another font would be missing.

A meta refresh never gets as far as the request block or the navigation check: the markup check
refuses it first. Those two layers stay as the defence behind it.

The tests in `test/engine/pdf/` attack each layer: file reads, internal addresses, cloud metadata,
external fonts, scripts and a meta refresh. None of them reaches the network or the file system.

## The finished PDF

Every PDF is checked before it leaves Pagestone, whichever interface asked for it. A future Chromium
may write things into a PDF that the print page cannot see. The check reads every object of the PDF,
including objects inside compressed object streams and objects nothing refers to. The job fails with
the error `pdf-refused` when the PDF holds:

- JavaScript, an open action or an automatic action, on the document, a page or a link
- an attachment, a file specification or a portfolio
- a form, XFA included
- an annotation other than a link
- an action other than a link to `https` or `mailto` and a jump to a place in the document, such as
  launching a program, opening another file, or submitting or importing data
- a `mailto` link with a field other than `subject`, `body`, `cc` and `bcc`, such as an attachment
- a base address for links, or a name tree other than the named places of the document

A PDF the check cannot read fails the job with the error `pdf-unreadable`: a malformed or encrypted
PDF, or one with an object of a later generation. So does a PDF with an object or cross-reference
stream in a filter other than `FlateDecode`, or with an object stream whose table of objects does
not match its content. A PDF over one of these limits fails the same way:

| Limit | Value | When it is checked |
| --- | --- | --- |
| Size | 256 MiB | while Chromium hands over the PDF, before Pagestone holds all of it, and again before any engine's PDF is read |
| Indirect objects, the numbered ones | 100,000 | while the PDF is read: reading stops at the next object, or at an object stream that declares more objects than the limit still has room for |
| One object or cross-reference stream, inflated | 32 MiB | while the PDF is read, before the stream's objects are read: inflating stops at the limit |
| All object and cross-reference streams, inflated together | 64 MiB | as for one stream |
| Entries of all cross-reference streams together | the object limit, and a free first entry for each stream | after each stream is inflated, before its entries are read; a stream must also hold every entry it declares |
| Arrays and dictionaries inside each other in one object | 32 | after the PDF is read, before it is written anew |

Chromium writes an object for each link. So a report at the
[print budget's](limits.md#the-print-budget) 20,000 printed cells holds about 20,000 objects
when every cell is a link; it nests 3 deep. An object that a later revision of the file stores
again counts again, since reading it costs again.

Chromium packs no objects into compressed streams (it writes a PDF 1.4 cross-reference table), but the check also reads the output of other
engines. A small compressed stream can inflate to many times its size, so the PDF's size does not
bound what reading it costs. The objects of a Chromium report full of links took about 180 bytes
each, measured as pdf-lib writes them, so 100,000 objects take about 17 MiB. One stream may hold
about twice that, and all of them together about four times. A cross-reference stream's entries
are read one by one, so their number counts, not the stream's size. An object stream's objects are
each read from their own part of the stream, so no byte is read twice. The memory it takes depends
on the content: a stream full of numbers takes about 30 times its inflated size once read, as a
PDF's own objects do.

Pagestone then writes the PDF anew, without the parts that Chromium added, and the check reads the
objects as they are written: one copy of each, with no older revision and no object stream. Links,
places in the document, images and fonts stay as they were.

### Metadata

Pagestone sets the metadata of every PDF itself:

| Field | Value |
| --- | --- |
| Title | the report's title; without one, the document's `<title>` |
| Producer | `Pagestone`, or the operator's [branding](../reference/branding.md) setting `pdfProducer`, which follows the name |
| Creation and modification date | when the job started, in UTC |

Everything else goes: the name and version of Chromium, the machine's time zone and any XMP
metadata. So a PDF names no browser, path, user name or host name. A test prints in an environment
whose home folder, temporary folder, user name and host name hold markers, and finds none of them in
the PDF.

### Tags and bookmarks { #tags-and-bookmarks }

The PDFs have no tags, so a screen reader finds no headings or table structure in them, and no
bookmarks. They are neither PDF/A nor PDF/UA: Pagestone writes no tags and none of the metadata these
standards require.

## Background services

Chromium has services that contact Google by themselves: update checks, safe browsing lists,
reports and statistics. Pagestone starts Chromium with each of them switched off, and refuses a
browser that runs without one of these switches. A test watches Chromium start, print and idle, and
sees no request. The headless shell has fewer such services than full Chromium, so the test guards
against a later change rather than proving each switch. Chromium also starts with WebRTC's UDP off,
for the page that draws [diagrams](diagrams.md) with script, and Pagestone refuses a browser without
that switch too.
[Network requests](../network-requests.md) lists every connection Pagestone makes.

## Text widths

Chromium starts with font hinting off (`--font-render-hinting=none`), so text takes the widths of
its font on every system, on Linux as on macOS. The engine sizes table columns and chart labels from
those widths (`src/engine/fonts/metrics.ts`). With hinting, Chromium on Linux rounds the letters of
bold text to whole pixels, and that text would break where the engine measured that it fits.

## Jobs and clean-up

- One browser serves every job: printing a document or drawing a [diagram](diagrams.md). Each job
  gets a fresh browser context, which is closed when the job ends, even when it fails.
- When a render runs out of [time](index.md#the-time-limit-of-a-render), its context closes at once,
  even in the middle of printing. Loading a document into the print page has a limit of its own, 30
  seconds, and fails with `print-timeout`. Starting Chromium may take 30 seconds too, and fails with
  `browser-launch` after that.
- When Chromium does not start, the jobs of the next second fail at once with the same error,
  `browser-missing`, `browser-launch` or [`browser-sandbox`](#the-sandbox), without starting it again. The wait doubles with each
  failure in a row, up to a minute, so a host that was fixed, such as one where the browser was
  installed, prints again within a minute. A browser the start check refused stays refused: jobs
  fail with `browser-unsafe` until the process restarts.
- After 100 jobs, a fresh browser takes over, and the old one closes when its last job ends.
- When the page or the browser crashes, or Chromium fails to print, the job fails with `print-crash`. A
  crashed page costs only its job, and the shared browser prints on; after a crashed browser, the
  next job gets a fresh one.
- Each browser keeps its profile and its own temporary files in a folder of its own in the system's
  temporary folder (`TMPDIR`), `print-browser-<host>-<process id>-<random>`; Chromium gets a folder
  in it as its `TMPDIR`. It is removed when the browser closes or
  crashes, and the engine's `close()` resolves once the folders of its browsers are gone. When the
  process itself is killed, the folder stays until a browser starts again: each start removes the
  folders of this host's processes that no longer run. The killed process's browser ends a moment
  later and may write into its folder as it ends; a folder that comes back that way goes at the
  next start. A folder of a process that still runs stays, so the command line and the service can
  print side by side. Containers that share a temporary folder need distinct host names.
