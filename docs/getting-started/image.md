---
title: What the image holds
description: What is inside Pagestone's container image and what is left out - Debian, Node.js, the print browser with its sandbox helper, fonts and docs - and where the licence of each part is.
---

# What the image holds

The [container image](container.md) holds what printing needs and little else. This page is for
those who scan it, build on it or check its licences.

- **The base: Node.js on Debian 13 slim.** Debian 13 has regular security support. The slim image
  keeps its shell and package tools. The container runs without root on a read-only root, so
  nothing can install packages with them. Scanners recognise the image's packages from the records
  of its package tool, `dpkg`. An image without a shell and package tools ("distroless") would have to copy Chromium's
  libraries by hand, and they change with Chromium's versions.
- **Only what printing reads.** The image leaves out Mesa and LLVM, which Chromium's headless shell
  never loads, and FFmpeg. It also leaves out the browser's interface texts in languages other
  than English: a report's language does not depend on them. In the dependencies, it leaves out
  optional packages, source maps, type declarations and documentation files.
- **No fonts but the bundled ones.** A Chinese character prints as a missing-glyph sign
  ([fonts](../concepts/templates.md#fonts)).
- **`tini` as the first process.** It passes signals on to the server, so `docker stop` ends it in
  order, and reaps the processes of a Chromium that crashed.
- **Chromium's `setuid` sandbox helper** next to the browser, root-owned with mode 4755: the
  image's only file with a `setuid` or `setgid` bit, inert under the Compose file
  ([a host without user namespaces](host.md#a-host-without-user-namespaces)).
- **`libgbm1` without Mesa.** `dpkg` lists `libgbm1` as installed, without the Mesa package it
  depends on. An image built `FROM` this one, which installs packages as root with `apt-get`, is
  stopped by that missing dependency. `apt-get --fix-broken install` brings Mesa and LLVM back.

## The licences

The image keeps the licence of each part it holds:

- Pagestone: `/opt/pagestone/LICENSE`.
- The npm packages, the three font packages among them: their licence files in
  `/opt/pagestone/node_modules/`.
- ECharts and Mermaid, which the package carries, with the licences of the libraries their builds
  hold: `/opt/pagestone/dist/vendor/`. Mermaid's are in `mermaid/THIRD_PARTY_LICENSES.txt` there.
- Node.js, with what it bundles: `/usr/local/LICENSE`.
- The print browser: `LICENSE.headless_shell` in its folder in `/opt/pagestone/browsers/`.
- Debian's packages: `/usr/share/doc/<package>/copyright`.
- The docs site the server serves under `/docs/`: its theme's third-party licences in
  `/opt/pagestone/site/assets/javascripts/LICENSE`.

The [SBOM](container.md#published-images) of a published image lists the Debian and npm packages.
