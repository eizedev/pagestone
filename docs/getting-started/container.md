---
title: Container image
description: Run the published Pagestone container image for real, or build it from a checkout - the REST server or the command line, its signature checked, hardened with a read-only root, no capabilities and a seccomp profile for Chromium's sandbox - also on older hosts such as a NAS with Linux 4.4.
---

# Container image

The container image holds everything Pagestone needs to print: Node.js 26 on Debian 13 (trixie)
slim, the npm package `pagestone` with the dependencies of its lock file, and the print browser,
Chrome Headless Shell. It downloads nothing when it runs. It runs the
[REST server](../reference/rest-api.md), `pagestone-server`; the
[command line](../reference/cli.md) runs in it with `--entrypoint pagestone`. For a first look,
[try it](index.md#try-it). This page runs it for real, on a host with user namespaces and seccomp
([check yours](host.md)). **It also runs on older hosts without them**, such as a NAS with Linux 4.4
([how](host.md#a-host-without-user-namespaces)).

The repository's Compose file runs the [published image](#published-images) hardened, with the
seccomp profile beside it, so fetch both with the release's tag. Then check the image's signature with
[cosign](https://docs.sigstore.dev/cosign/system_config/installation/), by the digest the tag names now:

```bash
git clone --depth 1 --branch v0.6.0 https://github.com/eizedev/pagestone.git
cd pagestone
digest=$(docker buildx imagetools inspect ghcr.io/eizedev/pagestone:0.6 --format '{{ .Manifest.Digest }}')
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
`docker compose --file docker/compose.yaml down` stops it. The tag of the minor version, which the
commands use, gets rebuilds and patch releases. To take a newer image, run both blocks again from `digest=`; for a patch release, first
take its files with `git fetch --depth 1 origin tag <tag>` and `git checkout <tag>`. After a bad
update, [go back](../upgrading.md#container-way-back) to the image before.

To build the image from a full clone instead, such as for `main`, run `unset PAGESTONE_IMAGE` and
`docker compose --file docker/compose.yaml build` in place of the digest, `cosign` and `pull`. The
Compose file and the `docker run` examples then name the image `pagestone`. Building needs
BuildKit, and the digest step above Docker's `buildx` plugin ([what the host needs](host.md#docker)).

`PAGESTONE_REPORTS` names the folder of the report files the command line reads: requests with
their data files, relative to `docker/compose.yaml`. Every command of the Compose file needs it,
`build` and the host check too. The files must be readable by the user 10001, such as with mode
0644. The container sees the folder, read-only, as `/reports`, so no PDF is written there. The
command line sends the PDF to standard output, as above, rather than to a file with `--output`,
and jobs keep theirs in [the jobs' folder](#the-jobs-folder).

## The server in the image

The server listens on port 8080 of every address of the container (`PAGESTONE_SERVER_HOST` is
`0.0.0.0` in the image). Without [tokens](../reference/tokens.md), it refuses to start there
unless `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` is `true`
([running without sign-in](../reference/rest-api.md#running-without-sign-in) says what that opens). The Compose file sets it, so the
example runs without a token, and publishes the port only on the host's loopback,
`127.0.0.1:8080`. That keeps web pages out, and from Docker 28 on
[other machines](https://docs.docker.com/engine/network/port-publishing/): before, those on the same
network segment can reach it. Programs and other containers on the host reach it on any version;
those on the same Compose network call it `http://pagestone:8080`, which the Compose file lists in
`PAGESTONE_SERVER_ALLOWED_HOSTS` ([Host and Origin](../reference/rest-api.md#host-and-origin)).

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

Without `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` and without tokens, it stops at once with exit
code 2 and says why. With tokens, replace `--env PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true` with
`--volume "$PWD/pagestone:/etc/pagestone:ro" --env PAGESTONE_CONFIG=/etc/pagestone/config.json`.
The volume `pagestone-jobs` holds the [jobs' folder](#the-jobs-folder). Unlike the Compose file,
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
request, `/readyz` included. A chart at the [limit of one chart](../concepts/limits.md#the-print-budget)
held `/healthz` up to 1.8 s with 1 CPU, a drawing at the [ceiling](../reference/configuration.md#ceilings)
of `limits.block.svgBytes` 3.3 s with 2 CPUs ([capacity](../reference/operations.md#capacity)). The
check starts Node.js on top of that and gives up after 4 s. The container turns unhealthy only after
three checks in a row fail, 15 s apart, so one slow answer changes nothing. Less than 1 CPU is not
measured; raise `--health-timeout` only if checks fail there repeatedly.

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
digest with cosign, without a key ([checked above](#container-image)). Read the SBOM:

```bash
docker buildx imagetools inspect ghcr.io/eizedev/pagestone:0.6 --format '{{ json .SBOM }}'
```

## What the image holds

- **The base: Node.js on Debian 13 slim.** Debian 13 has regular security support. The slim image
  keeps its shell and package tools. The container runs without root on a read-only root, so
  nothing can install packages with them. Scanners recognise the image's packages from the records
  of its package tool, `dpkg`. An image without a shell and package tools ("distroless") would have to copy Chromium's
  libraries by hand, and they change with Chromium's versions.
- **Only what printing reads.** The image leaves out Mesa and LLVM, which Chromium's headless shell
  never loads, and FFmpeg. It also leaves out the browser's interface texts in languages other
  than English: a report's language does not depend on them. In the dependencies, it leaves out
  optional packages, source maps, type declarations and documentation files.
- **No fonts but the bundled ones.** A Chinese character prints as a missing-glyph sign, unless you
  [add a font](../concepts/fonts.md#your-own-fonts) that has it.
- **The docs site.** The image build builds it as the docs site is built, from the repository and
  the pinned shared design, and the server serves it under `/docs/`.
- **`tini` as the first process.** It passes signals on to the server, so `docker stop` ends it in
  order, and reaps the processes of a Chromium that crashed.
- **Chromium's `setuid` sandbox helper** next to the browser, root-owned with mode 4755: the
  image's only file with a `setuid` or `setgid` bit, inert under the Compose file
  ([a host without user namespaces](host.md#a-host-without-user-namespaces)).
- **`libgbm1` without Mesa.** `dpkg` lists `libgbm1` as installed, without the Mesa package it
  depends on. An image built `FROM` this one, which installs packages as root with `apt-get`, is
  stopped by that missing dependency. `apt-get --fix-broken install` brings Mesa and LLVM back.

### The licences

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

The [SBOM](#published-images) of a published image lists the Debian and npm packages, those
inside the builds of Mermaid and ECharts among them. Code that these libraries copied from other
projects is no package, so only their notices name it.

## What the Compose file sets

[`docker/compose.yaml`](https://github.com/eizedev/pagestone/blob/main/docker/compose.yaml) runs the
image hardened. Keep these settings when you write your own:

| Setting | Value | Why |
| --- | --- | --- |
| `user` | `10001:10001`, the user `pagestone` | Pagestone never runs as root. Chromium also refuses its sandbox as root. |
| `read_only` | `true` | Nothing in the image can change while it runs. |
| `tmpfs` | `/tmp`, 512 MiB | Where Pagestone writes all but the jobs: Chromium's profile, its shared memory (not in `/dev/shm`, so the container needs no `shm_size`) and the temporary files of a render. It is memory, so it counts against the memory limit. The jobs have a folder of their own ([below](#the-jobs-folder)). |
| `cap_drop` | `ALL` | The container holds no capabilities. |
| `security_opt` | `no-new-privileges`, `seccomp=./seccomp.json` | No process gains rights it did not start with. The seccomp profile is described on [what the host needs](host.md#the-seccomp-profile). |
| `mem_limit`, `memswap_limit` | 2 GiB each | A memory limit, and no swap on top of it. The server runs as many renders at once as fit in it: 2 at the defaults, at most one per CPU. `PAGESTONE_LIMITS_CONCURRENCY_SLOTS` sets another number ([capacity](../reference/operations.md#capacity)). |
| `pids_limit` | 512 | Bounds the processes Chromium may start. |
| `volumes` | `PAGESTONE_REPORTS` as `/reports`, read-only; the volume `jobs` as `/var/lib/pagestone/jobs` | The report files; the [jobs' folder](#the-jobs-folder). |
| `ports` | `127.0.0.1:8080:8080` | The server's port, on the host's loopback only. |
| `stop_grace_period` | `70s` | A stop lets the renders that run finish. |
| `restart` | `unless-stopped` | Docker starts the server again after it exits, unless you stopped it. |
| `environment` | `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true"`; `PAGESTONE_JOBS_DIR: /var/lib/pagestone/jobs` | Lets the server start without sign-in ([above](#the-server-in-the-image)); `jobs.dir`, the [jobs' folder](#the-jobs-folder). |

What you set:

- `PAGESTONE_REPORTS`, the folder above.
- Before the server is published beyond the host: tokens in a mounted configuration file in place
  of `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED` ([the server in the image](#the-server-in-the-image)).
- The memory limit, after a look at your largest reports. Keep `memswap_limit` equal to it.
- The [branding](../reference/branding.md), in the configuration file or with an `environment:`
  entry per variable, such as `PAGESTONE_BRANDING_NAME: Acme Reports`, and a
  [template and font of your own](company-design.md#settings) for every report.
- Read-only volumes for your own [templates](../concepts/templates.md#your-own-templates) and
  [reports on the server](../concepts/reports.md#in-a-container), if any. `PAGESTONE_REPORTS` is not for them.
  Reports that people upload need a [volume the server can write to](../concepts/uploads-setup.md#in-a-container).

Without Compose, `docker run` takes the same settings:

```bash
docker run --rm --user 10001:10001 --read-only \
  --tmpfs /tmp:size=512m,mode=1777 --cap-drop ALL \
  --security-opt no-new-privileges:true --security-opt seccomp=docker/seccomp.json \
  --memory 2g --memory-swap 2g --pids-limit 512 \
  --volume "$PWD/examples:/reports:ro" \
  --entrypoint pagestone "${PAGESTONE_IMAGE:-pagestone}" render /reports/report.json > report.pdf
```

[Print without a server](without-a-server.md) has a command that needs no checkout and no folder.

## The jobs' folder

The PDFs of [jobs](../reference/rest-api.md#jobs), and the requests of the jobs that wait, are
files in `jobs.dir`. Without it, they would take room in `/tmp`, which is memory. The image creates
`/var/lib/pagestone/jobs` for the user 10001 with mode 0700, and the Compose file and the server's
`docker run` example set `PAGESTONE_JOBS_DIR` to it. The server refuses to start on a folder others
may enter, so keep the mode 0700; its user 10001 must own the folder to write there. How much room
the folder needs follows from the jobs' limits ([storage](../reference/rest-api.md#jobs)).

Where the folder lives is your choice:

- **A named volume**, the Compose default. An empty volume takes the owner and mode of the image's
  folder.
- **A folder on the host.** Create it for the user 10001, and mount it in place of the `jobs:` line
  of the volumes:

    ```bash
    sudo install --directory --owner 10001 --group 10001 --mode 0700 /srv/pagestone/jobs
    ```

    ```yaml
        volumes:
          - /srv/pagestone/jobs:/var/lib/pagestone/jobs
    ```

    The volume `jobs` at the end of the Compose file can then go. The owner 10001 is right when
    Docker runs as root. With rootless Docker or Podman, the user 10001 of the container is another
    user on the host; on a host with SELinux, the mount needs `:z`.

- **A volume on Kubernetes**, an `emptyDir` or a PersistentVolumeClaim, with `jobs.dir` a
  subfolder the server creates itself ([Kubernetes](kubernetes.md#writable)).

The server removes the job files it finds there when it starts, so the folder holds nothing worth a
backup. Remote storage such as S3 is not supported yet
([#54](https://github.com/eizedev/pagestone/issues/54)).
