---
title: Monthly service reports, one per customer
description: A worked example from start to end - a customer list and the availability of each service become one PDF per customer each month, with one command or on a schedule, and wrong data stops the run.
---

# Monthly service reports, one per customer

At the start of each month, every customer gets a PDF: how available were their services, and was the
agreed target met? This example prints them all with one command. All customers and numbers are
invented.

## Who does what { #parts }

| Step | Who does it |
| --- | --- |
| Measure the availability of each service | your monitoring |
| Check the data and decide whether the target was met | a script, which you adapt |
| Print one PDF per customer | Pagestone |
| Check the PDFs and send them | you, or your own tools |

Pagestone fetches no data, calculates no availability and sends no mail.

## Print the sample { #print }

You need no server. [Print without a server](../getting-started/without-a-server.md#needs) says what
Docker and npm each take.

1. Get the files:

    ```bash
    mkdir -p service-reports/reports && cd service-reports
    for file in reports/service-report.json customers.csv availability.csv service-reports.mts print.sh; do
      curl -fsSL -o "$file" "https://pagestone.dev/assets/recipes/service-reports/$file"
    done
    ```

2. Print the reports for November 2026:

    === "Docker on Linux"

        ```bash
        curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.6.0/docker/seccomp.json
        chmod +x print.sh
        ./print.sh 2026-11
        ```

        `seccomp.json` lets the print browser
        [set up its sandbox](../getting-started/host.md#the-seccomp-profile). Run `print.sh` as a normal
        user, not as root: the browser refuses to start as root.

    === "npm on Linux or macOS"

        [Install Pagestone](../getting-started/quick-start.md#install) and its print browser first.

        ```bash
        node service-reports.mts 2026-11
        ```

        Use this line wherever this page says `print.sh`.

The folder `pdfs/2026-11` now holds three PDFs. Harbour & Sons missed the target, so their report says
so. The two others say that the target was met. A second run for the same month replaces
them.

## Make it yours { #adapt }

| File | What it holds |
| --- | --- |
| `customers.csv` | one line per customer: a short `id`, the name, the services with `;` between them, and the agreed target in percent |
| `availability.csv` | one line per month, customer and service, from your monitoring: the availability in percent, the outages and the minutes of downtime |
| `reports/service-report.json` | the report: its texts, its [template](../concepts/templates.md) if you name one, and the data it needs |
| `service-reports.mts` | the checks and the rule for the target |

- **The texts** are all in `service-report.json`, also the two sentences for a target that was met or
  missed. Where it says `{{customer}}`, the script gives a [named value](../concepts/values.md).
- **The rule:** the target counts as met when every service met it. The figure at the top is the worst
  service. An average could hide a service that missed the target.
- **Another language:** translate the texts, and change `locale` in `service-report.json` and
  `LANGUAGE` in the script, such as to `de-DE`.
- **Percentages** print with up to three digits after the point. The script cuts off any more and never
  rounds up, so that a missed target never looks met.
- **From Excel**, save as "CSV UTF-8". The files need commas between the columns and a decimal point.
  Excel takes both separators from the regional settings of the system. Look at the file in a text
  editor before the first run. If it has semicolons or decimal commas, change these settings and save
  it again.

Keep the files in a Git repository. Then you see who changed a target, and when.

## When the data is wrong { #wrong }

The script checks its files before it prints. It stops, prints no report, leaves earlier PDFs as they
are and says why when:

- a file is empty, is not UTF-8, or a column is missing or has a new name
- the month is not over, or `availability.csv` has no rows for it
- a customer's service has no row, two rows, or a name that is not in `customers.csv`
- an availability or a target is no percentage, or a target has more than three digits after the point
- a number of outages or minutes is blank or negative
- a customer's name or one of their services is blank

```text
availability.csv has no column availability. Its first line names them.
```

Pagestone checks the page itself. A report with a [warning](../reference/problems.md) does not print,
such as when a service has an emoji in its name, which Pagestone's fonts do not have. The other
customers' reports still print, and the command ends with exit code 1. It names each report that did not
print. When an earlier run left a PDF of it, that PDF stays, and the message says so.

Nobody notices a wrong number that looks right. Compare the first reports with your monitoring.

## Every month on a server { #schedule }

A systemd timer runs `print.sh` on a Linux server with Docker. It keeps a log, and catches up when the
server was off at the time.

1. Move the folder to `/opt`, and give it to a user of its own who may use Docker. That right is as
   strong as root's, so nobody should sign in as this user:

    ```bash
    sudo mv ../service-reports /opt/service-reports
    sudo useradd --system --groups docker service-reports
    sudo chown -R service-reports /opt/service-reports
    ```

2. Write `/etc/systemd/system/service-reports.service`. Put in the address where your monitoring
   offers `availability.csv`:

    ```ini
    [Unit]
    Description=Monthly service reports
    Wants=network-online.target
    After=network-online.target docker.service

    [Service]
    Type=oneshot
    User=service-reports
    WorkingDirectory=/opt/service-reports
    ExecStartPre=-/usr/bin/docker pull ghcr.io/eizedev/pagestone:0.6
    ExecStart=/usr/bin/curl -fsS -o availability.csv https://monitoring.example/availability.csv
    ExecStart=/opt/service-reports/print.sh
    ```

    Docker keeps the image it has, so the unit pulls it before each run and gets the
    [security fixes](../getting-started/container.md#published-images). When the pull fails, the `-`
    lets the run go on with the image that is there, and the log says so.

    Without a month, `print.sh` takes the last one. When the download of the data fails, nothing prints.

3. Write `/etc/systemd/system/service-reports.timer`. The months are in UTC. On the second, the
   month is over everywhere:

    ```ini
    [Unit]
    Description=Service reports on the second of each month

    [Timer]
    OnCalendar=*-*-02 06:00:00
    Persistent=true

    [Install]
    WantedBy=timers.target
    ```

4. Switch the timer on, and print last month's reports now to see that it works:

    ```bash
    sudo systemctl daemon-reload
    sudo systemctl enable --now service-reports.timer
    sudo systemctl start service-reports.service
    journalctl --unit service-reports.service
    ```

The PDFs are in `/opt/service-reports/pdfs`. A run that failed shows in `systemctl --failed`.

## Where to go from here { #next }

- [Offer the report for download](web-application.md) in a web application, with the same files.
- [Print the reports in GitLab CI](gitlab-ci.md), every month.

## What was tested { #tested }

Every change to Pagestone runs the commands with Docker on Linux, on amd64 and arm64. The two unit files
are checked with `systemd-analyze verify`, and their commands run by hand. The timer has not run on a
server for a month. The npm way was tried by hand on macOS.
