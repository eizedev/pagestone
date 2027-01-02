---
title: Offer a report for download in a web application
description: A visitor clicks Download and gets their report as a PDF - the backend of a web application asks a running Pagestone server for a report by its name, with the values and data of that customer.
---

# Offer a report for download in a web application

A customer opens your portal, clicks "Download" and gets their service report. The backend of the
portal asks a running Pagestone server for it. The server keeps the
[report under its name](../concepts/reports.md), so the backend sends only values and data.

A running server fits here: its print browser is already open, so no visitor waits for it to start.
The visitor's own browser never talks to Pagestone, which
[refuses requests from web pages](../reference/rest-api.md#host-and-origin).

## Try it { #try }

You need Node.js 24.15 or later for the sample portal, and the files of the
[monthly service reports](service-reports.md#print), step 1.

1. In the folder `service-reports`, start the server with the folder of the reports:

    === "Docker on Linux"

        ```bash
        curl -fsSLO https://raw.githubusercontent.com/eizedev/pagestone/v0.5.0/docker/seccomp.json
        docker run --rm --read-only --tmpfs /tmp:size=512m,mode=1777 \
          --memory 2g --memory-swap 2g --pids-limit 512 \
          --cap-drop ALL --security-opt no-new-privileges --security-opt seccomp=seccomp.json \
          --volume "$PWD/reports:/reports:ro" --env PAGESTONE_REPORTS_DIR=/reports \
          --env PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true --publish 127.0.0.1:8080:8080 \
          ghcr.io/eizedev/pagestone:0.5
        ```

    === "npm on Linux or macOS"

        ```bash
        PAGESTONE_REPORTS_DIR=reports pagestone-server
        ```

2. In a second terminal, in the same folder, start the portal:

    ```bash
    curl -fsSLO https://pagestone.dev/assets/recipes/service-reports/portal.mts
    node portal.mts
    ```

3. Open <http://127.0.0.1:3000/> and click "Download". You get the report of Harbour & Sons for that
   month.

## What the portal sends { #request }

This is all of it, for one customer and one month:

```json
{
  "schemaVersion": 1,
  "report": "service-report",
  "values": {
    "customer": "Lakeside Clinic",
    "period": "November 2026",
    "target": "99.95",
    "lowest": "100",
    "status": "met"
  },
  "data": [
    {
      "name": "services",
      "format": "json",
      "content": "[{\"service\": \"Patient portal\", \"availability\": \"100\", \"outages\": \"0\", \"downtime\": \"0\"}]"
    }
  ]
}
```

It goes to `POST /v1/render`, and the answer is the PDF. Every language that can send a web request can
do the same. The sample takes the numbers from the two CSV files, with the same
[checks](service-reports.md#wrong) as the monthly run, but only for the customer who asks. A wrong
number of another customer stops nobody else's download. A line with too few or too many columns, such as
one with a decimal comma, stops all of them until it is repaired. In your application, the numbers come from
your database.

## In your own application { #own }

The sample has no sign-in. It answers only your own computer, always as the same customer. In your
application, mind these points:

- **Take the customer from your sign-in**, never from the address of the page. Otherwise one customer
  can fetch another's report.
- **Give your application a [token](../reference/tokens.md)** when the server runs on another computer
  or others can reach it. The sample reads it from the variable `PAGESTONE_TOKEN`, and the server's
  address from `PAGESTONE_URL`.
- **Offer only months you have data for.** The sample lists the finished months in `availability.csv`.
- **Expect a busy server.** When many ask at once, Pagestone answers some with 429. The sample asks the
  customer to try again shortly.
- **Keep the reason of an error to yourself.** The sample writes it to its log and tells the customer
  only that the report could not be made.
- **For a report that takes longer than a visitor waits**, start a
  [job](../reference/rest-api.md#jobs) and offer the PDF later.

[The container image](../getting-started/container.md#the-server-in-the-image) and
[the npm server as a service](../getting-started/service.md) say how to run the server for real.

## What was tested { #tested }

Every change to Pagestone starts the server with Docker on Linux, on amd64 and arm64, and downloads a
report through the portal. The npm way, with a click in a browser, was tried by hand on macOS.
