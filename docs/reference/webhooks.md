---
title: Webhooks
description: A signed message from the Pagestone REST server when a job succeeds or fails - asking for one with Webhook-Url, verifying it with Standard Webhooks libraries, retries, what a webhook may reach, and the operator's settings.
---

# Webhooks

A [job](rest-api.md#jobs) can tell its caller when it is done, so the caller need not ask for its
status again and again. The caller names an address, and the server sends one signed `POST` there
when the job succeeds or fails. Webhooks are off until the operator switches them on
([settings](#settings)).

## Asking for one

Send the address in the `Webhook-Url` header when you create the job:

```bash
curl --fail-with-body --json @request.json -H 'Webhook-Url: https://hooks.example.com/pdf' \
  http://127.0.0.1:8080/v1/jobs
```

The address must be `https:`, hold no user name or password, and have at most 2,048 characters.
It names no port but 443 unless the operator lists the webhook hosts
([settings](#settings)).
The job's status shows its webhook, without the address:

```json
{
  "id": "G7nqkK2v1wq0b8Qy4m3ZrA",
  "state": "succeeded",
  "webhook": { "endpointId": "ep_l4tKz...", "state": "delivered", "attempts": 1 }
}
```

`state` is `pending` until the message is delivered, `delivered`, or `failed` once the delivery
has ended without it ([deliveries](#deliveries)); `reason` then says why the last attempt failed,
such as the receiver's status, never its body or its headers. A
cancelled job sends no message, and its webhook shows `skipped`. Keep `endpointId`: you verify the
message with it. Without a webhook, nothing changes: the caller polls the job's status.

A job whose header the server refuses gets 422 and is not created: `webhooks-off`,
`webhook-invalid` or `webhook-host-not-allowed`, each with what to do on the
[problems](problems.md#the-rest-server-and-mcp) page.

## The message

The message has the shape of [Standard Webhooks](https://www.standardwebhooks.com/):

```json
{
  "type": "job.succeeded",
  "timestamp": "2026-12-18T10:15:00.000Z",
  "data": { "id": "<job id>", "state": "succeeded", "status": "https://reports.example.com/v1/jobs/<job id>" }
}
```

- `type` is `job.succeeded` or `job.failed`, and `timestamp` is when the job finished.
- `status` is the job's status address. It starts with `server.publicUrl`; without it, it is the
  path alone, `/v1/jobs/<job id>`. A failed job's problem and the PDF are only there, behind the
  caller's sign-in: the message holds neither.
- `warnings` lists the report's [warnings](problems.md#how-warnings-arrive), for a job that printed
  with them or failed on them (`render-warnings`); left out without warnings. They hold codes,
  places and hints, never a value of the data. On a server
  [without sign-in](rest-api.md#running-without-sign-in), the job's ID is all it takes to fetch
  the PDF, so give such a job a webhook only to a receiver you trust.
- `User-Agent` is the [branding](branding.md) setting `webhookUserAgent`.

## Verifying a webhook

Anyone can send a request to your receiver, so verify each message before you trust it. The
headers are those of Standard Webhooks: `webhook-id`, `webhook-timestamp` and `webhook-signature`.
The signature is Ed25519 (`v2a`) over the endpoint ID, the message ID, the timestamp and the body.

1. Fetch the server's public keys from `GET /v1/webhook-keys`, which needs no token. Keep them; the
   newest comes first.
2. Verify with the body as it arrived, byte for byte, the headers, the keys and the job's
   `endpointId`. Never take the endpoint ID from the request.
3. Accept a job ID you created yourself only, and each `webhook-id` once: a retry sends the same
   one. Any caller of the server may name your address as its webhook.

The official Standard Webhooks libraries verify `v2a`. Each refuses a message whose signature does
not match, or whose timestamp is more than five minutes off, so a recorded message cannot be sent
again later:

```js
// JavaScript: npm install standardwebhooks
import { WebhookAsymmetric } from "standardwebhooks";
new WebhookAsymmetric(endpointId, publicKeys).verify(body, headers);
```

```python
# Python: pip install "standardwebhooks[asymmetric]"
from standardwebhooks import WebhookAsymmetric
WebhookAsymmetric(endpoint_id, public_keys).verify(body, headers)
```

```go
// Go
import standardwebhooks "github.com/standard-webhooks/standard-webhooks/libraries/go"
wh, err := standardwebhooks.NewWebhookAsymmetric(endpointID, publicKeys)
err = wh.Verify(body, headers)
```

```csharp
// C#: dotnet add package StandardWebhooks.StandardWebhooks
new StandardWebhooks.WebhookAsymmetric(endpointId, publicKeys).Verify(body, headers);
```

## Deliveries

- An attempt has 5 s to connect and 10 s in all. A `2xx` answer delivers the message.
- A network error, a timeout, `429` or a `5xx` is tried again, up to 5 attempts in about 15 minutes,
  with growing pauses. Any other answer, a redirect included, ends the delivery.
- At most 4 attempts run at once, beside the renders, and take no render slot. With sign-in, the
  callers take turns, so one whose receivers are slow holds up no other caller. Without sign-in,
  all callers are one ([running without sign-in](rest-api.md#running-without-sign-in)).
- At most 2 host names are looked up at once, through the system's resolver, which reads
  `/etc/hosts`. A lookup holds one of the threads the server's file access uses until the resolver
  answers, also past the attempt's time limit. Further attempts wait their turn within their own
  5 s to connect; an attempt still waiting then is tried again like any other timeout.
  Node.js has 4 such threads by default (`UV_THREADPOOL_SIZE`), so the lookups leave 2 free.
- A delivery lives no longer than its job: removing the job with `DELETE`, or its expiry after
  `jobs.ttlMs`, drops the attempts still to come; one already under way ends on its own. With a
  `jobs.ttlMs` under about 16 minutes, the job can expire before its last attempt.
- Deliveries live in memory, like jobs: a stop or a restart ends the attempts that run and drops
  those that wait. The caller can still ask for the job's status.
- Each attempt writes a `webhook` line to the [log](operations.md#events): the `jobId`, the
  webhook's `host` and nothing else of its address, the attempt, and how it went.

## What a webhook may reach

A webhook never reaches the server's own host or private network:

- **Refused addresses**: loopback, private and shared ranges, link-local, multicast, unspecified and
  broadcast addresses, and the cloud metadata addresses. So are the addresses of the server's own
  network interfaces, and IPv6 forms that carry one of the refused IPv4 addresses (mapped, NAT64 on its
  well-known prefixes, 6to4, Teredo). No setting allows them.
- **What it can reach**: port 443 of any public address, and any port of a host in
  `webhooks.allowedHosts`. That includes other hosts of the operator's with public addresses and,
  when the server runs in a container, the public address of the host it runs on. On an IPv6
  network whose DNS64 uses a prefix of its own, or on a host with an ISATAP tunnel, a name can
  carry a private IPv4 address in an address that looks public. In each case, set `webhooks.allowedHosts`.
- **Where it is checked**: in the connection's own DNS lookup, so a name that answers differently
  the second time cannot pass, and once more on the address the socket reached. A name with one
  refused address among others is refused. An IP address in the address is refused when the job
  is created.
- **Redirects**: none is followed.
- **The answer**: only its status counts; its body is not read.

A refused address fails the delivery at once, and so does a host name that does not exist. Their
`reason` is the same, and never says what the host resolved to, so a job's status tells a caller
nothing of the server's own network. [Network requests](../network-requests.md) lists the webhook among the
server's connections.

## Settings

The [configuration](configuration.md#the-webhooks-settings) lists the keys and their variables.

- **`webhooks.enabled`**: off by default. Once it is on, a caller may give a job a webhook.
- **`webhooks.keyFiles`**: up to 4 signing keys, Ed25519 private keys in PEM, such as container
  secrets. The server does not start with webhooks on and no key, or with a key it cannot read:
  it never sends an unsigned webhook. Make a key with
  `openssl genpkey -algorithm ed25519 -out webhook-key.pem` and keep it readable by the server's
  user only.
- **Rotation**: list the new key first and keep the old one. Every key signs each message, so a
  receiver keeps verifying with the old key until it has fetched the new one from
  `/v1/webhook-keys`. Then remove the old key. The server reads its keys when it starts, so each
  change takes a restart.
- **`webhooks.allowedHosts`**: if set, a webhook may reach only these host names, up to 256,
  on any port. Write an international name in its `xn--` form, as an address holds it. Listing a
  host for one port opens all of its ports. Without the list, a webhook may reach port 443 of any
  host with a public address. So any caller may have the server send up to 5 signed messages per
  job to any public `https:` host. The job's `reason` tells the caller whether the host answered:
  the receiver's status, or how the connection failed. A server
  [without sign-in](rest-api.md#running-without-sign-in) that listens beyond loopback therefore
  does not start with webhooks on and no list: list the hosts, or set up [sign-in](tokens.md).
  Behind a proxy on the same machine, the server listens on loopback and cannot tell whether the
  proxy signs callers in. If it does not, list the hosts too.
- **`server.publicUrl`**: the address callers reach the server at, such as
  `https://reports.example.com`, with a path if a proxy serves it under one. Behind a proxy, only
  the operator knows it, so the server never builds it from a request's `Host` header.
