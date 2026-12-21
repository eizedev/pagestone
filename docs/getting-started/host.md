---
title: What the host needs
description: What a host needs for Pagestone's container image - Docker, and user namespaces and seccomp for the print browser's whole sandbox, with a one-line check and the seccomp profile - and how it also runs on an older host without them, such as a NAS with Linux 4.4, with a lowered sandbox level. Also where the jobs' folder lives.
---

# What the host needs

Chromium always prints with its sandbox on ([printing](../concepts/printing.md#the-sandbox)). In
a container, the whole sandbox needs **user namespaces** for unprivileged users, which most
distributions allow, and **seccomp** in the kernel, for Chromium's filter of system calls and the
Compose file's seccomp profile. Under Docker's default profile, Chromium cannot set up its sandbox.
This line on the host prints a line for each; a missing line is a missing feature:

```bash
ls /proc/self/ns/user && grep Seccomp: /proc/self/status
```

Building the image needs [BuildKit](#docker) as well.

**The container also runs on a kernel without them**, such as Linux 4.4 on some NAS appliances, with
fewer layers of the sandbox. There, `docker compose up` stops: "seccomp is not enabled in your
kernel". [A first test](container.md#older-host) prints there without a server, and
[a host without user namespaces](#a-host-without-user-namespaces) runs it with sign-in.

Ubuntu 23.10 and later keep programs on the host out of user namespaces
([printing](../concepts/printing.md#the-sandbox)). A container runs under Docker's own AppArmor
profile instead, and needs no profile of its own: CI runs the image that way on GitHub's Ubuntu runners. CI
tests Docker with Compose. Podman, rootless Docker and Kubernetes take the same seccomp profile in
their own settings, untested; [Kubernetes](kubernetes.md#seccomp) shows how.

Check a host once, before the first report:

```bash
export PAGESTONE_REPORTS=../examples
docker compose --file docker/compose.yaml run --rm --entrypoint pagestone pagestone install-browser --check
```

The command starts the browser the way every print does. It exits with 4 and the code `browser-sandbox`
when the host does not let Chromium set up its whole sandbox. Pagestone never prints without the
sandbox, so the fix is on the host, never a switch that turns the sandbox off.

## The seccomp profile

[`docker/seccomp.json`](https://github.com/eizedev/pagestone/blob/main/docker/seccomp.json) is
Docker's default profile, as
[moby/profiles](https://github.com/moby/profiles/blob/seccomp/v0.3.0/seccomp/default.json)
publishes it in `seccomp/v0.3.0`, with one entry added at its end. That entry allows three system
calls Docker's default allows only with a capability the container does not have:

| System call | What Chromium's sandbox does with it |
| --- | --- |
| `clone`, with any flags | starts each renderer in new user, PID and network namespaces |
| `unshare` | moves a process into new namespaces |
| `chroot` | changes the root of a sandboxed process to an empty folder |

These calls let any process in the container create namespaces, which opens more of the kernel to
it than Docker's default does. Chromium's own sandbox needs them. Every other call stays as in
Docker's default profile.

## Docker { #docker }

Building the image needs [BuildKit](https://docs.docker.com/build/buildkit/) with the `buildx`
plugin: the Dockerfile uses `FROM --platform` and `ADD --checksum`, at which the classic builder
stops. The published image runs without it; only the [container page](container.md)'s digest step
reads the digest with `docker buildx imagetools`. Docker Desktop and Docker's own Engine packages
from version 23 bring the plugin; a distribution's own Docker package may lack it. On such a host,
install `docker-buildx-plugin` from Docker's repository, or build or read the digest on another
host.

## A host without user namespaces { #a-host-without-user-namespaces }

On a kernel without user namespaces, Chromium sandboxes its pages with its `setuid` helper
`chrome-sandbox`, which the [container image](image.md) brings next to the browser. The helper starts as root for a
moment, moves each page into new PID and network namespaces with an empty root, and gives up root
again. On a kernel without seccomp, the pages then run without Chromium's filter of system calls.
Pagestone prints with these layers only when the operator sets the
[sandbox level](../concepts/printing.md#the-sandbox-level) `setuid`.

On such a host, `docker compose up` stops at the seccomp profile before `install-browser --check`
can run: go straight to the commands below. Keep `no-new-privileges` on every other container of
the image, where the helper must stay inert. An npm install on such a kernel needs the helper
placed by an administrator: `chrome_sandbox` from Playwright's full Chromium of the same build,
as `chrome-sandbox` next to `chrome-headless-shell`, owned by root with mode 4755, and
`browser.sandbox` set to `setuid`.

[`docker/compose.setuid.yaml`](https://github.com/eizedev/pagestone/blob/main/docker/compose.setuid.yaml)
sets it up over the Compose file. It needs tokens, as a server at this level does not start without
sign-in beyond loopback: put `config.json` with the tokens
([the server in the image](container.md#the-server-in-the-image)) into a folder and name it, relative to
`docker/`, in `PAGESTONE_CONFIG_DIR`. The file needs Docker Compose 2.24 or later, which reads its
`!reset`.

```bash
export PAGESTONE_REPORTS=../examples PAGESTONE_CONFIG_DIR=./pagestone
docker compose --file docker/compose.yaml --file docker/compose.setuid.yaml run --rm --entrypoint pagestone pagestone install-browser --check
docker compose --file docker/compose.yaml --file docker/compose.setuid.yaml up --detach --wait --wait-timeout 120
```

An older Compose, or none, runs the same with `docker run`: the hardening of
[the server without Compose](container.md#the-server-in-the-image), with the two capabilities, no
`--security-opt` and the tokens' folder:

```bash
docker run --rm --user 10001:10001 --read-only \
  --tmpfs /tmp:size=512m,mode=1777 --cap-drop ALL --cap-add SYS_ADMIN --cap-add SYS_CHROOT \
  --memory 2g --memory-swap 2g --pids-limit 512 --stop-timeout 70 \
  --volume pagestone-jobs:/var/lib/pagestone/jobs --env PAGESTONE_JOBS_DIR=/var/lib/pagestone/jobs \
  --volume "$PWD/docker/pagestone:/etc/pagestone:ro" --env PAGESTONE_CONFIG=/etc/pagestone/config.json \
  --env PAGESTONE_BROWSER_SANDBOX=setuid --publish 127.0.0.1:8080:8080 "${PAGESTONE_IMAGE:-pagestone}"
```

Such a kernel often has no PIDs cgroup either. Docker then drops `--pids-limit` and warns "Your
kernel does not support PIDs limit capabilities". The container starts without that limit, and the
memory limit still applies.

For the check, run the same line with `--entrypoint pagestone` in place of `--publish ...` and
`install-browser --check` after the image.

The check shows `Sandbox: setuid`, the level and a warning. `compose.setuid.yaml` changes four
things:

| Setting | Value | Why |
| --- | --- | --- |
| `cap_add` | `SYS_ADMIN`, `SYS_CHROOT` | The helper needs them for the new namespaces and the empty root. Only a `setuid` program gains them, and the helper is the image's one `setuid` file. |
| `security_opt` | none | `no-new-privileges` keeps the helper from gaining root's rights, and a kernel without seccomp cannot load a profile. Where the kernel has seccomp, Docker's default profile applies, with the calls `SYS_ADMIN` opens. |
| `PAGESTONE_BROWSER_SANDBOX` | `setuid` | Pagestone prints with the helper's layers only when the operator says so. |
| `PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED`, `PAGESTONE_CONFIG` | `"false"`, the tokens' file | The server signs callers in. |

What the operator accepts with it:

- No filter of system calls: code that takes over a page can make every call the kernel offers,
  and an old kernel has more known bugs. The namespaces still keep the page away from other
  processes, the network and the files.
- Without sign-in, every caller who reaches the server. It does not start that way unless
  `server.allowUnauthenticatedSetuid` allows it
  ([running without sign-in](../reference/rest-api.md#running-without-sign-in)). A proxy on the
  same machine that sends a loopback `Host` is not detected, so the server warns
  (`setuid_without_sign_in`), and sign-in is the way out behind one.
- Docker's default seccomp profile in place of `docker/seccomp.json`, with the calls `SYS_ADMIN`
  opens, such as `clone` and `unshare` with new namespaces and `mount`, allowed to every process
  in the container, Pagestone's too. The kernel still refuses those that need the capability to a
  process without it, and on a kernel with seccomp, Chromium's own filter keeps them from its
  pages.
- A container with `SYS_ADMIN` in its bounds. A process that gains root in the container gets a
  capability that opens much of the kernel. That is why the image keeps no other `setuid` file and
  never runs Pagestone as root.

The messages of the failing variants say which setting is missing. With `no-new-privileges`:
"The `setuid` sandbox is not running as root". Without `SYS_ADMIN`: "Failed to move to new
namespace". Without `SYS_CHROOT`: `Cannot chroot into /proc/ directory`. Each is the code `browser-sandbox`.
On a host with user namespaces, Chromium uses them and not the helper, under either Compose file.

## The jobs' folder

The PDFs of [jobs](../reference/rest-api.md#jobs), and the requests of the jobs that wait, are
files in `jobs.dir`. Without it, they would take room in `/tmp`, which is memory. The image creates
`/var/lib/pagestone/jobs` for the user 10001 with mode 0700, and the Compose file and the server's
[`docker run` example](container.md#the-server-in-the-image) set `PAGESTONE_JOBS_DIR` to it. The server refuses to start on a folder others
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
