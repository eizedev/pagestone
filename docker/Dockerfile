# syntax=docker/dockerfile:1
# The container image of Pagestone: the npm package, its dependencies from the lock file, the
# print browser and the docs site, on Node.js and Debian slim. It runs the REST server,
# `pagestone-server`; the command line `pagestone` is in it too. docs/getting-started/container.md
# describes how to run it and what the host needs; docker/compose.yaml runs it hardened. Build from
# the repository root:
#
#   docker build --file docker/Dockerfile --tag pagestone .
#
# The base image is pinned by the digest of its multi-platform index, so amd64 and arm64 build from
# the same release; Dependabot raises it, in the stage "base" and in the docs stage alike. Its
# Node.js major version is the one of .node-version (test/repository/node-version.test.ts). Debian
# 13 (trixie) rather than 12: 13 has regular security support. Slim, with its shell and package
# tools, rather than distroless: the image runs without root on a read-only root, so nothing can
# install with them, and scanners recognise the packages from dpkg's records; Chromium's libraries
# change with its versions, which a distroless image would have to copy by hand
# (docs/getting-started/container.md).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base
# where the build installs the print browser and Pagestone finds it when it prints
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/pagestone/browsers

# Builds the package as a release does (scripts/build.ts), packs it, and installs the packed files
# with the production dependencies of the lock file, so the image holds what the npm package holds.
FROM base AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json README.md LICENSE ./
COPY scripts/build.ts scripts/bundled-packages.ts scripts/mermaid-licences.ts scripts/
COPY src/ src/
# the examples' files, which the package holds for the command `example`
COPY examples/ examples/
RUN node scripts/build.ts \
  && npm pack --pack-destination /tmp \
  && mkdir /opt/pagestone \
  && tar --extract --gzip --file /tmp/pagestone-*.tgz --directory /opt/pagestone --strip-components 1 \
  && cp package-lock.json /opt/pagestone/
WORKDIR /opt/pagestone
# The production dependencies without the optional ones, as `npm install pagestone` gives them:
# `npm ci` would also install optional peers, such as jsdom's canvas, which nothing uses. Files no
# program reads go: source maps, type declarations, Markdown other than licences, demo folders.
RUN npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund \
  && find node_modules -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' \
    -o -name '*.d.cts' -o \( -iname '*.md' ! -iname 'licen[cs]e*' ! -iname 'notice*' \) \) -delete \
  && find node_modules -type d -name demo -prune -exec rm -rf {} +
# The print browser: Playwright's installer of the pinned playwright-core, the program
# `pagestone install-browser` starts too. That command would also start the browser, which needs
# the sandbox, so the browser is checked when the image runs (docs/getting-started/container.md).
# Chromium reads the texts of its own interface from locales/, only those of its language, which is
# en-US in the image; a report's language does not change it. FFmpeg plays and records video,
# which a print never does.
# The headless shell brings no setuid sandbox helper, though its program can use one; on a kernel
# without user namespaces Chromium needs it (docs/decisions/0008-sandbox-levels.md). It comes from
# Playwright's full Chromium of the same build, which is downloaded for it and removed again: the
# build numbers must match, as the helper and the browser speak a protocol of that build. Root will
# own it, so the build also checks it against the SHA-256 pinned here for build 1260 on each
# architecture: a changed download stops the build. A new Playwright build needs new values, which
# the image check prints ("Helper on ..."). The final stage makes it root-owned and setuid.
ARG HELPER_SHA256_X86_64=d6706039b430fce647b0e97acdac45db7889eefdfe2f83a655be945741ceed43
ARG HELPER_SHA256_AARCH64=c2e54eefaca515c4f1534c0a533a694615c74929d598bca2fd1bba464efb5e8e
RUN node node_modules/playwright-core/cli.js install chromium-headless-shell chromium \
  && cd "$PLAYWRIGHT_BROWSERS_PATH" \
  && shell=$(echo chromium_headless_shell-*) && full=$(echo chromium-*) \
  && test "${shell#chromium_headless_shell-}" = "${full#chromium-}" \
  && case "$(uname -m)" in \
       x86_64) want="$HELPER_SHA256_X86_64" ;; \
       aarch64) want="$HELPER_SHA256_AARCH64" ;; \
       *) want=none ;; \
     esac \
  && helper=$(echo "$full"/chrome-linux*/chrome_sandbox) \
  && echo "$want  $helper" | sha256sum -c - \
  && program=$(echo "$shell"/chrome-headless-shell-linux*) \
  && cp "$helper" "$program"/chrome-sandbox \
  && rm -rf "$full" \
  && find "$PLAYWRIGHT_BROWSERS_PATH" -path '*/locales/*.pak' ! -name en-US.pak -delete \
  && rm -rf "$PLAYWRIGHT_BROWSERS_PATH"/ffmpeg-*

# The docs site (pagestone.dev) of the same commit, which the server serves under /docs/ (#38): built
# as .github/workflows/docs-build.yml builds it, with the shared design and the Zensical version of
# the same commit of eizedev/brand (docs-site/), whose footer links eize.dev. The files fetched
# from that commit carry their SHA-256. docker/download.mjs asks for a file that arrives otherwise
# again, with pauses, and stops the build when it still does after the last try.
# test/repository/container.test.ts keeps BRAND_COMMIT the one docs-build.yml pins, and prints what
# to change when that pin moves.
# The pages are the same on every platform, so this stage runs on the build machine's platform: the
# arm64 image does not build them again under emulation. It therefore names the base image again,
# pinned as the stage "base" pins it (test/repository/node-version.test.ts).
FROM --platform=$BUILDPLATFORM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS docs
ARG BRAND_COMMIT=9ed6cf52f6f822a7d12b2862dcde0902696b666f
WORKDIR /src
RUN apt-get update \
  && apt-get install --yes --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/*
COPY docker/download.mjs /tmp/
# unset, the script's defaults hold: --build-arg gives a slow network more tries or longer pauses.
# Node.js takes the build's proxy only when told to
ARG DOWNLOAD_TRIES
ARG DOWNLOAD_PAUSE_MS
RUN NODE_USE_ENV_PROXY=1 node /tmp/download.mjs "https://raw.githubusercontent.com/eizedev/brand/$BRAND_COMMIT/docs-site" /tmp/brand \
  4f2be5b1a53433c74604e7f40349cd8207ad96a33d3b4a6f17b977e77f094677 requirements.txt \
  d3f9927a94204248694a2c4f3812092a54e740b3f7164383236f8827f42533e5 site.css \
  5c503180a986dfebf804cb3463c9a0456cbed7c7331b223af209a173f8243fd0 image-zoom.js \
  7d34872c7a91b2958d3e74c6194e0df8282f9a044215ceeae7f403871d27256c partials/copyright.html
RUN python3 -m venv /tmp/zensical \
  && /tmp/zensical/bin/pip install --no-cache-dir --disable-pip-version-check --require-hashes \
    --only-binary :all: --requirement /tmp/brand/requirements.txt
COPY zensical.toml ./
COPY overrides/ overrides/
COPY docs/ docs/
# the templates page includes the example requests, the Kubernetes page the example manifest
COPY examples/ examples/
COPY recipes/ recipes/
COPY docker/kubernetes.example.yaml docker/
COPY assets/icon.svg assets/icon-small.svg assets/social-preview.png assets/
COPY test/golden/references/ test/golden/references/
COPY scripts/docs-assets.sh scripts/
# The image names no address of its own, so nothing names pagestone.dev as its home. llms.txt needs
# a site_url, and Zensical takes only a full address, so the build gets the placeholder
# http://docs.invalid/docs/, a name reserved never to resolve. Afterwards each link to it in
# llms.txt and the pages' Markdown files becomes relative to its file, so the links hold under a
# path prefix of a proxy too. The pages carry no link preview tags (overrides/main.html adds them
# only for an https:// site_url), their canonical links are taken out, and the sitemap and
# robots.txt, which need the site's address and mean nothing under /docs/, are left out.
RUN sh scripts/docs-assets.sh \
  && cp /tmp/brand/site.css /tmp/brand/image-zoom.js docs/assets/ \
  && mkdir -p overrides/partials \
  && cp /tmp/brand/partials/copyright.html overrides/partials/ \
  && sed -i -e 's|^site_url = .*|site_url = "http://docs.invalid/docs/"|' -e '/^repo_url = /d' \
    -e '/^repo_name = /d' -e '/^edit_uri = /d' zensical.toml \
  && /tmp/zensical/bin/zensical build --strict --clean \
  && find site -name '*.html' -exec sed -i '/<link rel="canonical"/d' {} + \
  && rm site/sitemap.xml site/robots.txt \
  && find site \( -name '*.md' -o -name 'llms*.txt' \) | while read -r file; do \
    up=$(dirname "$file" | sed -e 's|^site||' -e 's|/[^/]*|../|g'); \
    sed -i "s|http://docs.invalid/docs/|$up|g" "$file"; \
  done \
  && if grep -rlE 'docs\.invalid|\]\(<>\)' site; then \
    echo 'the placeholder site_url or an empty link is left in these files' >&2; exit 1; \
  fi

FROM base
# The libraries the headless shell needs: Playwright's list for Chromium on Debian 13, with
# libexpat1 and libwayland-server0, which the headless shell links too, and libfontconfig1, whose
# configuration brings DejaVu as the one fallback font. Playwright's own
# `install-deps` would add a virtual display and fonts in many scripts, which Pagestone does not
# use: a report brings its fonts. The command line page lists the same packages for an npm install
# (docs/reference/cli.md#libraries-on-linux); test/repository/container.test.ts keeps them equal.
# libgbm1 is installed without its dependency on Mesa, which brings LLVM, about 190 MiB: the
# headless shell links libgbm, but draws with its own SwiftShader and never loads Mesa's drivers.
# dpkg records libgbm1 as installed, so the SBOM and scanners list it; nothing runs apt after it.
# The upgrade brings Debian's fixes for the packages of the pinned base image, so the weekly
# rebuild of a release (.github/workflows/image.yml) carries them. tini is the first process: it
# passes signals on to the server and reaps the processes of a Chromium that crashed.
RUN apt-get update \
  && apt-get upgrade --yes \
  && apt-get install --yes --no-install-recommends \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 \
    libdbus-1-3 libdrm2 libexpat1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 \
    libwayland-server0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 \
    libxkbcommon0 libxrandr2 libfontconfig1 libfreetype6 tini \
  && cd /tmp && apt-get download libgbm1 \
  && dpkg --force-depends --install libgbm1_*.deb && rm libgbm1_*.deb && cd / \
  && rm -rf /var/lib/apt/lists/* \
  # nothing installs packages at run time: npm, npx, corepack and yarn go
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
  # the user Pagestone runs as; its home is the temporary folder, where it writes all but the
  # jobs
  && groupadd --gid 10001 pagestone \
  && useradd --uid 10001 --gid pagestone --home-dir /tmp --no-create-home \
    --shell /usr/sbin/nologin pagestone \
  # the folder for jobs.dir: the server refuses it with access for others, and writes there only as
  # its owner; an empty volume mounted there takes the mode 0700 and the owner
  # (docs/getting-started/container.md#the-jobs-folder). The one for storage.dir is the same way.
  && install --directory --owner 10001 --group 10001 --mode 0700 /var/lib/pagestone/jobs \
  && install --directory --owner 10001 --group 10001 --mode 0700 /var/lib/pagestone/storage
COPY --from=build /opt/pagestone /opt/pagestone
COPY --from=docs /src/site /opt/pagestone/site
COPY docker/healthcheck.mjs /opt/pagestone-healthcheck.mjs
# the commands `pagestone` and `pagestone-server`, as npm would link them. Chromium's setuid
# sandbox helper is the one file with a setuid or setgid bit: root-owned with mode 4755, as Chromium
# requires; the bits of every other file go, such as those of su, mount and passwd, so no other
# program gains rights where a container allows it (docs/getting-started/host.md)
RUN chmod 0755 /opt/pagestone/dist/cli/bin.js /opt/pagestone/dist/server/bin.js \
  && ln -s /opt/pagestone/dist/cli/bin.js /usr/local/bin/pagestone \
  && ln -s /opt/pagestone/dist/server/bin.js /usr/local/bin/pagestone-server \
  && helper=$(echo /opt/pagestone/browsers/chromium_headless_shell-*/chrome-headless-shell-linux*/chrome-sandbox) \
  && chown root:root "$helper" && chmod 4755 "$helper" \
  && find / -xdev -type f -perm /6000 ! -path "$helper" -exec chmod ug-s {} + \
  && test "$(find / -xdev -type f -perm /6000)" = "$helper"
# The server listens on every address of the container, which the container's own network keeps
# apart. Without sign-in it then refuses to start, unless the operator allows it
# (docs/getting-started/container.md). Its log is JSON lines, also where `docker run -t` gives
# it a terminal (docs/reference/operations.md); the command line ignores that setting.
ENV NODE_ENV=production \
  HOME=/tmp \
  PAGESTONE_SERVER_HOST=0.0.0.0 \
  PAGESTONE_LOG_FORMAT=json
USER pagestone:pagestone
WORKDIR /tmp
EXPOSE 8080
# healthy once /readyz answers 200: the browser started, the server is not shutting down, and with
# OpenID Connect issuers but no static token, an issuer's keys are read
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "/opt/pagestone-healthcheck.mjs"]
ENTRYPOINT ["tini", "--", "pagestone-server"]
