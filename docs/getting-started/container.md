---
title: Container image
description: Try the published Pagestone container image with two commands, also on an older host such as a NAS with Linux 4.4, without user namespaces and seccomp; then run it for real - the REST server or the command line, signature checked, hardened with a read-only root, no capabilities and a seccomp profile for Chromium's sandbox.
---

# Container image

The container image holds everything Pagestone needs to print: Node.js 26 on Debian 13 (trixie)
slim, the npm package `pagestone` with the dependencies of its lock file, and the print browser,
Chrome Headless Shell. It downloads nothing when it runs. It runs the
[REST server](../reference/rest-api.md), `pagestone-server`; the
[command line](../reference/cli.md) runs in it with `--entrypoint pagestone`.
[What the image holds](image.md) lists its parts and their licences.

It runs with Docker on amd64 and arm64, also on older hosts whose kernel has no user namespaces and
no seccomp, such as a NAS with Linux 4.4. They take [another command](#older-host).

## Try it { #try-it }

The quickest first test, on a usual host. Fetch the seccomp profile that lets the print browser set
up its whole sandbox, and start the server:

```bash
curl --fail --silent --show-error --location --output pagestone-seccomp.json \
  https://raw.githubusercontent.com/eizedev/pagestone/v0.1.0/docker/seccomp.json
docker run --rm --cap-drop ALL --security-opt no-new-privileges \
  --security-opt seccomp=pagestone-seccomp.json \
  --env PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true \
  --publish 127.0.0.1:8080:8080 ghcr.io/eizedev/pagestone:0.1
```

Once its log says `ready`, fetch an example request in a second terminal and print it:

```bash
curl --fail --silent --show-error --location --output sla.json \
  https://raw.githubusercontent.com/eizedev/pagestone/v0.1.0/examples/sla.json
curl --fail --header 'Content-Type: application/json' --data-binary @sla.json \
  http://127.0.0.1:8080/v1/render --output sla.pdf
```

`sla.pdf` is your first PDF. Ctrl+C stops the server and removes the container. Next, write
[a request of your own](quick-start.md#a-first-request).

The server has no sign-in here: programs and other containers on this host can reach it, and before
Docker 28 also [other machines on the same network segment](https://docs.docker.com/engine/network/port-publishing/).
The test also skips the signature check and most of the hardening, which
[run it for real](#run-it-for-real) has.

If Docker answers "seccomp is not enabled in your kernel", or the log names the code
`browser-sandbox`, go on with the older host.

### On an older host, such as a NAS { #older-host }

A kernel without user namespaces and seccomp, such as Linux 4.4 on some NAS appliances, runs the
same image at the [sandbox level](../concepts/printing.md#the-sandbox-level) `setuid`. Fetch the
example and print it with the command line, without a server and without a network:

```bash
curl --fail --silent --show-error --location --output sla.json \
  https://raw.githubusercontent.com/eizedev/pagestone/v0.1.0/examples/sla.json
docker run --rm --interactive --network none \
  --cap-drop ALL --cap-add SYS_ADMIN --cap-add SYS_CHROOT \
  --env PAGESTONE_BROWSER_SANDBOX=setuid \
  --entrypoint pagestone ghcr.io/eizedev/pagestone:0.1 render - < sla.json > sla.pdf
```

`sla.pdf` is your first PDF. It comes with a warning, as this level costs security: without seccomp,
nothing filters the system calls a page of the browser makes, and an old kernel has more known bugs.
The browser still keeps the page away from other processes, the network and the files. So print only
content you trust this way.

The server runs on such a host too, with sign-in:
[a host without user namespaces](host.md#a-host-without-user-namespaces) sets it up and says what
the level costs in full.

## Run it for real { #run-it-for-real }

The repository's Compose file runs the image hardened, with the seccomp profile beside it, so fetch
both with the release's tag. The host's kernel needs user namespaces and seccomp
([what the host needs](host.md)). Then check the image's signature with
[cosign](https://docs.sigstore.dev/cosign/system_config/installation/), by the digest the tag names now:

```bash
git clone --depth 1 --branch v0.1.0 https://github.com/eizedev/pagestone.git
cd pagestone
digest=$(docker buildx imagetools inspect ghcr.io/eizedev/pagestone:0.1 --format '{{ .Manifest.Digest }}')
export PAGESTONE_IMAGE=ghcr.io/eizedev/pagestone@$digest
cosign verify "$PAGESTONE_IMAGE" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/eizedev/pagestone/\.github/workflows/image-publish\.yml@refs/(tags/v.+|heads/main)$'
```

Go on only if `cosign` reports the signature as verified. The Compose file runs the image
`PAGESTONE_IMAGE` names, in every shell that sets it:

```bash
export PAGESTONE_REPORTS=../examples
docker compose --file docker/compose.yaml pull
docker compose --file docker/compose.yaml up --detach --wait --wait-timeout 120
curl --fail-with-body --json @examples/invoice.json http://127.0.0.1:8080/v1/render --output invoice.pdf
docker compose --file docker/compose.yaml run --rm -T --entrypoint pagestone pagestone \
  render /reports/report.json > report.pdf
```

`up` starts the server and waits until it is healthy, for up to 2 minutes. A server that does not
start keeps restarting rather than exiting, so without the time limit the command could wait for
ever. `curl` sends it a request from the host, and the last command prints with the command line.
`docker compose --file docker/compose.yaml down` stops it. To take a newer image
([published images](#published-images)), run both blocks again from `digest=`; for a patch release,
first take its files with `git fetch --depth 1 origin tag <tag>` and `git checkout <tag>`.

To build the image from a full clone instead, such as for `main`, run `unset PAGESTONE_IMAGE` and
`docker compose --file docker/compose.yaml build` in place of the digest, `cosign` and `pull`. The
Compose file and the `docker run` examples then name the image `pagestone`. Building needs
BuildKit, and the digest step above Docker's `buildx` plugin ([what the host needs](host.md#docker)).

`PAGESTONE_REPORTS` names the folder of the report files the command line reads: requests with
their data files, relative to `docker/compose.yaml`. Every command of the Compose file needs it,
`build` and the host check too. The files must be readable by the user 10001, such as with mode
0644. The container sees the folder, read-only, as `/reports`, so the command line sends the PDF to
standard output, as above, rather than to a file with `--output`.

## The server in the image

The server listens on port 8080 of every address of the container (`PAGESTONE_SERVER_HOST` is
`0.0.0.0` in the image). Without [tokens](../reference/tokens.md), it refuses to start there
unless `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` is `true`
([running without sign-in](../reference/rest-api.md#running-without-sign-in) says what that opens). The Compose file sets it, so the
example runs without a token, and publishes the port only on the host's loopback,
`127.0.0.1:8080`. That keeps web pages out, and from Docker 28 on other machines too
([who can reach it](#try-it)), but not the programs on the host or other containers on the same
Compose network. Those call it by its service name, `http://pagestone:8080`, which the Compose file lists in `PAGESTONE_SERVER_ALLOWED_HOSTS`
([Host and Origin](../reference/rest-api.md#host-and-origin)).

Before you publish it further, sign callers in with [tokens](../reference/tokens.md). Make one:

```bash
docker compose --file docker/compose.yaml run --rm -T --entrypoint pagestone pagestone \
  token new --name reports --scope render
```

Put the entry it prints into a configuration file `config.json`
([the entries](../reference/tokens.md#the-entries)) in a folder of its own, readable by the user
10001. Mount the folder read-only beside the report files, name the file in `PAGESTONE_CONFIG`, and
drop `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED`:

```yaml
    environment:
      PAGESTONE_CONFIG: /etc/pagestone/config.json
    volumes:
      - ./pagestone:/etc/pagestone:ro
```

The server reads the file when it starts, so a new, rotated or removed token takes effect with
`docker compose --file docker/compose.yaml restart pagestone`. The folder is mounted rather than
the file, so an editor that replaces the file does not leave the container with the old one. A
request with a removed token then answers 401.

Without Compose, the server takes the same settings and the port:

```bash
docker run --rm --user 10001:10001 --read-only \
  --tmpfs /tmp:size=512m,mode=1777 --cap-drop ALL \
  --security-opt no-new-privileges:true --security-opt seccomp=docker/seccomp.json \
  --memory 2g --memory-swap 2g --pids-limit 512 --stop-timeout 70 \
  --volume pagestone-jobs:/var/lib/pagestone/jobs --env PAGESTONE_JOBS_DIR=/var/lib/pagestone/jobs \
  --env PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true --publish 127.0.0.1:8080:8080 \
  "${PAGESTONE_IMAGE:-pagestone}"
```

With tokens, replace `--env PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true` with
`--volume "$PWD/pagestone:/etc/pagestone:ro" --env PAGESTONE_CONFIG=/etc/pagestone/config.json`.
The volume `pagestone-jobs` holds the [jobs' folder](host.md#the-jobs-folder). Unlike the Compose file,
it has no restart policy: Docker does not combine one with `--rm`.

The image's health check asks `/readyz` every 15 s: the container is healthy once the browser
started, and unhealthy while the browser has work that ran past its time limit or the server
shuts down. An orchestrator that restarts unhealthy containers frees such work that way. A server
with [OpenID Connect issuers](../reference/tokens.md#the-issuers-keys) and no static token is
healthy only once it read an issuer's keys, so start the provider first, or also set a static
token. The check asks `127.0.0.1` on the port `PAGESTONE_SERVER_PORT` names, else 8080, so set the
port with that variable rather than in the configuration file, change the published port with it,
and keep `PAGESTONE_SERVER_HOST` an address that includes loopback.

Docker Engine and Compose do not restart a container because it is `unhealthy`. A server that is
stuck stays unhealthy until you run `docker compose --file docker/compose.yaml restart pagestone`.
The Compose file's restart policy starts the server again once it exits: when the browser does
not start, or when its process is killed for lack of memory. A server that stops at its start
because of a setting starts again too, with a growing pause each time.
`docker compose --file docker/compose.yaml logs pagestone` shows why.

While a chart is drawn, or the SVG of a drawing or a diagram is checked, the server answers no
request, `/readyz` included: up to 3.3 s at the [limits](../reference/configuration.md#ceilings)
measured ([capacity](../reference/operations.md#capacity)). The check gives up after 4 s, and the
container turns unhealthy only after three in a row fail, so one slow answer changes nothing. Less
than 1 CPU is not measured; raise `--health-timeout` only if checks fail there repeatedly.

The server serves these docs under `/docs/`, built from the same commit as the image:
`http://127.0.0.1:8080/docs/` with the Compose file. They stop once the branding gives another
name, since they name Pagestone throughout ([the docs](../reference/rest-api.md#the-docs)).

`docker stop` sends `SIGTERM`: the server finishes the renders it has
([starting the server](../reference/rest-api.md#starting-the-server)). Docker kills it after 10 s
by default; give it at least `limits.jobTimeoutMs` and 5 s, as the Compose file's
`stop_grace_period: 70s` does, or `docker stop --time 70`.

## Published images

Each release is published as `ghcr.io/eizedev/pagestone`, for linux/amd64 and linux/arm64. Take
the tag of the minor version, as the commands above do: it gets the patch releases of that line
and Debian's fixes between releases.

| Tag | What it names |
| --- | --- |
| `<major>.<minor>` | The latest image of that minor version: its latest release, or the latest rebuild of it. |
| `latest` | The latest image of the latest release. It moves to a new minor version too, which may change how the image behaves. |
| `<version>` | The image of that release, built from its tag. It is signed and tagged only after the pushed image passed CI's image checks. It never moves. |
| `<version>-r<n>` | The rebuild number `n` of that release. It never moves. |

The latest release is rebuilt every week when Debian has new packages for it. The rebuild gets
the next number, and the minor version's tag and `latest` move to it. Take a tag that never
moves, or a digest, to pin one image. CI scans each image for known vulnerabilities before and
after it is pushed, and the published image again every week. A critical or high one with a fix
leads to a rebuild, or to a patch release when a rebuild does not fix it.

Each image carries a provenance and an SBOM attestation, and the workflow that built it signs its
digest with cosign, without a key ([checked above](#run-it-for-real)). Read the SBOM:

```bash
docker buildx imagetools inspect ghcr.io/eizedev/pagestone:0.1 --format '{{ json .SBOM }}'
```

## What the Compose file sets

[`docker/compose.yaml`](https://github.com/eizedev/pagestone/blob/main/docker/compose.yaml) runs the
image hardened. Keep these settings when you write your own:

| Setting | Value | Why |
| --- | --- | --- |
| `user` | `10001:10001`, the user `pagestone` | Pagestone never runs as root. Chromium also refuses its sandbox as root. |
| `read_only` | `true` | Nothing in the image can change while it runs. |
| `tmpfs` | `/tmp`, 512 MiB | Where Pagestone writes all but the jobs: Chromium's profile, its shared memory (not in `/dev/shm`, so the container needs no `shm_size`) and the temporary files of a render. It is memory, so it counts against the memory limit. The jobs have a folder of their own ([the jobs' folder](host.md#the-jobs-folder)). |
| `cap_drop` | `ALL` | The container holds no capabilities. |
| `security_opt` | `no-new-privileges`, `seccomp=./seccomp.json` | No process gains rights it did not start with. The seccomp profile is described on [what the host needs](host.md#the-seccomp-profile). |
| `mem_limit`, `memswap_limit` | 2 GiB each | A memory limit, and no swap on top of it. The server runs as many renders at once as fit in it: 2 at the defaults, at most one per CPU. `PAGESTONE_LIMITS_CONCURRENCY_SLOTS` sets another number ([capacity](../reference/operations.md#capacity)). |
| `pids_limit` | 512 | Bounds the processes Chromium may start. |
| `volumes` | `PAGESTONE_REPORTS` as `/reports`, read-only; the volume `jobs` as `/var/lib/pagestone/jobs` | The report files; the [jobs' folder](host.md#the-jobs-folder). |
| `ports` | `127.0.0.1:8080:8080` | The server's port, on the host's loopback only ([who can reach it](#try-it)). |
| `stop_grace_period` | `70s` | A stop lets the renders that run finish. |
| `restart` | `unless-stopped` | Docker starts the server again after it exits, unless you stopped it. |
| `environment` | `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true"`; `PAGESTONE_JOBS_DIR: /var/lib/pagestone/jobs` | Lets the server start without sign-in ([above](#the-server-in-the-image)); `jobs.dir`, the [jobs' folder](host.md#the-jobs-folder). |

What you set:

- Before the server is published beyond the host: tokens in a mounted configuration file in place
  of `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` ([the server in the image](#the-server-in-the-image)).
- The memory limit, after a look at your largest reports. Keep `memswap_limit` equal to it.
- The [branding](../reference/branding.md), in the configuration file or with an `environment:`
  entry per variable, such as `PAGESTONE_BRANDING_NAME: Acme Reports`, and a
  [logo in a container](../reference/branding.md#the-logo-in-a-container).
- Your own [templates](../concepts/templates.md#your-own-templates), if any, as a read-only volume.

Without Compose, the command line takes the same settings:

```bash
docker run --rm --user 10001:10001 --read-only \
  --tmpfs /tmp:size=512m,mode=1777 --cap-drop ALL \
  --security-opt no-new-privileges:true --security-opt seccomp=docker/seccomp.json \
  --memory 2g --memory-swap 2g --pids-limit 512 \
  --volume "$PWD/examples:/reports:ro" \
  --entrypoint pagestone "${PAGESTONE_IMAGE:-pagestone}" render /reports/report.json > report.pdf
```
