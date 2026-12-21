---
title: The npm server as a service
description: Running the Pagestone REST server from npm as a systemd service on Linux - its own user, the print browser in that user's folder, the configuration file with the tokens, the jobs' folder, a unit with the stop grace period, the check, updates and the way back.
---

# The npm server as a service

The [container image](container.md) is the tested way to run the server: it brings its browser,
its user and a hardened setup. This page runs the npm package instead, as a systemd service on a
Linux host with Node.js 24 from 24.15, or Node.js 26 or later, installed where systemd finds
`node`, such as `/usr/bin` or `/usr/local/bin`. **CI does not run this unit**; check
it on your host before the first report ([check it](#check)).

## The host { #host }

The print browser sets up its sandbox with unprivileged user namespaces
([printing](../concepts/printing.md#the-sandbox)). On Ubuntu 23.10 and later, AppArmor keeps
programs out of them unless a profile lets the headless shell in: here, the one under
`/var/lib/pagestone/.cache/pagestone/browsers`. The browser also needs
[system libraries](../reference/cli.md#libraries-on-linux) that a small system may lack.

## Set it up { #setup }

1. Make a user of its own, whose home holds the browser and the jobs' folder, and install the
   package for it:

    ```bash
    sudo useradd --system --home-dir /var/lib/pagestone --create-home --shell /usr/sbin/nologin pagestone
    sudo npm install --prefix /opt/pagestone --omit=dev --ignore-scripts pagestone@0.1
    ```

    `@0.1`, the minor version, takes its latest release. `--ignore-scripts` keeps npm from
    running a package's install scripts as root; Pagestone and its dependencies need none. Check its signatures and provenance;
    [check the package](quick-start.md#verify) says what to look for:

    ```bash
    npm audit signatures --prefix /opt/pagestone --json --include-attestations
    ```

2. Install the print browser as that user. It goes to `~/.cache/pagestone/browsers` in the user's
   home ([the print browser](../reference/cli.md#the-print-browser)):

    ```bash
    sudo -u pagestone -H /opt/pagestone/node_modules/.bin/pagestone install-browser
    sudo -u pagestone -H /opt/pagestone/node_modules/.bin/pagestone install-browser --check
    ```

    The check starts the browser the way every print does. It exits with 4 and the code
    `browser-sandbox` when the host does not let it set up its sandbox ([the host](#host)).

3. Make a token and note the entry it prints. The token itself goes to your callers:

    ```bash
    /opt/pagestone/node_modules/.bin/pagestone token new --name reports --scope render
    ```

4. Make the folder of the configuration, which only root writes and only the service reads:

    ```bash
    sudo install -d -m 0750 -g pagestone /etc/pagestone
    ```

    As root, write `/etc/pagestone/config.json` with the entry in `auth.tokens`
    ([the entries](../reference/tokens.md#the-entries)). Every other
    [setting](../reference/configuration.md) may go there too:

    ```json
    { "auth": { "tokens": [ { "name": "reports", "sha256": "<sha256>", "scopes": ["render"] } ] } }
    ```

5. Write the unit as `/etc/systemd/system/pagestone.service`, then start it:

    ```bash
    sudo systemctl daemon-reload
    sudo systemctl enable --now pagestone
    ```

## The unit { #unit }

```ini
[Unit]
Description=Report server
Wants=network-online.target
After=network-online.target

[Service]
User=pagestone
Group=pagestone
Environment=PAGESTONE_CONFIG=/etc/pagestone/config.json
Environment=PAGESTONE_JOBS_DIR=/var/lib/pagestone/jobs
Environment=PAGESTONE_LIMITS_CONCURRENCY_SLOTS=2
ExecStart=/opt/pagestone/node_modules/.bin/pagestone-server
TimeoutStopSec=70
Restart=on-failure
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

- **The configuration** comes from the file `PAGESTONE_CONFIG` names, then from the `PAGESTONE_`
  variables, which win ([configuration](../reference/configuration.md)). A wrong setting stops
  the start with exit code 2; the journal names it.
- **The slots.** The server works out how many renders it runs at once from a container's memory
  limit. On a host it finds none and takes one, and `MemoryMax=` does not change that. So the unit
  sets `limits.concurrency.slots`: 2 fit 2 GiB at the print budget's defaults, beside nothing else
  ([capacity](../reference/operations.md#capacity)).
- **The jobs' folder** holds the PDFs and the waiting requests, on a disk you choose. Without
  `jobs.dir`, the server uses a new folder under the system's temporary folder, which may be
  memory. The server creates the folder with mode 0700 and refuses one that others may enter
  ([jobs](../reference/rest-api.md#jobs)).
- **The stop.** systemd sends `SIGTERM`, and the server answers the requests it has within the
  time limit. `TimeoutStopSec` is that limit, `limits.jobTimeoutMs` of 60 s, and the server's 5 s,
  with room to spare ([starting the server](../reference/rest-api.md#starting-the-server)). Raise
  it with the limit, and where requests wait.
- **Where it listens.** The server listens on `127.0.0.1:8080` and speaks plain HTTP: put a proxy
  in front of it for TLS, and set `server.publicUrl` to the address callers reach
  ([where it listens](../reference/rest-api.md#where-it-listens)).
- **The sandbox.** The browser's sandbox works with `NoNewPrivileges`, as in the container image.
  systemd settings that limit namespaces, such as `RestrictNamespaces=` or `PrivateUsers=`, keep
  it from setting up its sandbox, and the server then does not start.
- **Other hardening is untested.** No other setting of systemd was tried with this unit, not
  `ProtectSystem=strict` or `PrivateTmp=` either. After adding one, [check the unit](#check) again
  with a render. The server must still read its home, where the browser is, and write to `jobs.dir`
  and the system's temporary folder.

## Check it { #check }

```bash
sudo -u pagestone -H /opt/pagestone/node_modules/.bin/pagestone install-browser --check
curl --fail-with-body http://127.0.0.1:8080/readyz
curl --fail-with-body --json @invoice.json \
  --header "Authorization: Bearer <token>" http://127.0.0.1:8080/v1/render --output invoice.pdf
journalctl --unit pagestone --since today
```

`install-browser --check` starts the browser the way every print does, and exits with 4 and the
code `browser-sandbox` when the host does not let it set up its sandbox. `/readyz` answers 200
once the browser passed its check. `invoice.json` is any request, such as
[the repository's example](https://github.com/eizedev/pagestone/blob/main/examples/invoice.json).
The server logs one line per event to standard error, which the journal keeps
([operations and logs](../reference/operations.md)).

## Update { #update }

A new version may name another build of the browser, so install the package, check it
([check the package](quick-start.md#verify)), install the browser, then restart. `latest` stands for the version you want:

```bash
sudo npm install --prefix /opt/pagestone --omit=dev --ignore-scripts pagestone@latest
npm audit signatures --prefix /opt/pagestone --json --include-attestations
sudo -u pagestone -H /opt/pagestone/node_modules/.bin/pagestone install-browser
sudo systemctl restart pagestone
```

The stop cancels the server's jobs and removes their PDFs, so their callers get 404. After a bad
update, [go back](../upgrading.md#way-back) to the version before.
