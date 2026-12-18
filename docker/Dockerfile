# syntax=docker/dockerfile:1
# The container image of Pagestone: the npm package, its dependencies from the lock file and the
# print browser, on Node.js and Debian slim. docs/getting-started/container.md describes how to run
# it and what the host needs; docker/compose.yaml runs it hardened. Build from the repository root:
#
#   docker build --file docker/Dockerfile --tag pagestone .
#
# The base image is pinned by the digest of its multi-platform index, so amd64 and arm64 build from
# the same release; Dependabot raises it. Its Node.js major version is the one of .node-version
# (test/repository/node-version.test.ts). Debian 13 (trixie) rather than 12: 13 has regular
# security support.
FROM node:24-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS base
# where the build installs the print browser and Pagestone finds it when it prints
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/pagestone/browsers

# Builds the package as a release does (scripts/build.ts), packs it, and installs the packed files
# with the production dependencies of the lock file, so the image holds what the npm package holds.
FROM base AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json README.md LICENSE ./
COPY scripts/build.ts scripts/
COPY src/ src/
RUN node scripts/build.ts \
  && npm pack --pack-destination /tmp \
  && mkdir /opt/pagestone \
  && tar --extract --gzip --file /tmp/pagestone-*.tgz --directory /opt/pagestone --strip-components 1 \
  && cp package-lock.json /opt/pagestone/
WORKDIR /opt/pagestone
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
# The print browser: Playwright's installer of the pinned playwright-core, the program
# `pagestone install-browser` starts too. That command would also start the browser, which needs
# the sandbox, so the browser is checked when the image runs (docs/getting-started/container.md).
RUN node node_modules/playwright-core/cli.js install chromium-headless-shell

FROM base
# The libraries the headless shell needs: Playwright's list for Chromium on Debian 13, and
# fontconfig, whose configuration brings DejaVu as the one fallback font. Playwright's own
# `install-deps` would add a virtual display and fonts in many scripts, which Pagestone does not
# use: a report brings its fonts.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 \
    libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 \
    libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
    libfontconfig1 libfreetype6 \
  && rm -rf /var/lib/apt/lists/* \
  # nothing installs packages at run time: npm, npx, corepack and yarn go
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-* \
  # the user Pagestone runs as; its home is the temporary folder, the one place it may write
  && groupadd --gid 10001 pagestone \
  && useradd --uid 10001 --gid pagestone --home-dir /tmp --no-create-home \
    --shell /usr/sbin/nologin pagestone
COPY --from=build /opt/pagestone /opt/pagestone
# the command `pagestone`, as npm would link it
RUN chmod 0755 /opt/pagestone/dist/cli/bin.js \
  && ln -s /opt/pagestone/dist/cli/bin.js /usr/local/bin/pagestone
# the REST server's log as JSON lines, also where `docker run -t` gives it a terminal
# (docs/reference/operations.md); the command line ignores it
ENV NODE_ENV=production \
  HOME=/tmp \
  PAGESTONE_LOG_FORMAT=json
USER pagestone:pagestone
WORKDIR /tmp
# The command line until the REST service arrives (#31), which brings its port and health check.
ENTRYPOINT ["pagestone"]
CMD ["--help"]
