// The webhooks of the jobs (#36, docs/reference/webhooks.md): one signed POST when a job succeeds
// or fails, in the shape of Standard Webhooks. A delivery has up to five attempts within about
// 15 minutes; deliveries run beside the renders and take no render slot, at most MAX_SENDING at
// once, the rest wait in memory. Like the jobs, they do not outlive the process. Each attempt
// writes a `webhook` line to the log that names the host and nothing else of the address.
import { randomBytes } from "node:crypto";
import type { JobRecord, JobWebhook } from "../jobs/store.ts";
import type { Log } from "../log.ts";
import { signatureOf, type SigningKey } from "./keys.ts";
import { send, type Attempt, type SendMeans } from "./send.ts";

/** At most this many attempts are sent at once. */
const MAX_SENDING = 4;

/**
 * The pause before each attempt after the first: they grow, and the fifth attempt comes about
 * 15 minutes after the first, well within a job's time to live.
 */
const RETRY_DELAYS_MS: readonly number[] = Object.freeze([30_000, 120_000, 300_000, 450_000]);

/** What the webhooks need: the keys, the words for the request, the log and where status goes. */
export interface WebhooksOptions {
  readonly keys: readonly SigningKey[];
  /** The User-Agent header: the branding's webhookUserAgent. */
  readonly userAgent: string;
  /** The address callers reach the server at (server.publicUrl); empty for the path alone. */
  readonly publicUrl: string;
  readonly log: Log;
  /** Called after each attempt with the webhook's new status, for the job's record. */
  readonly onChange: (jobId: string, webhook: JobWebhook) => void;
  readonly delaysMs?: readonly number[];
  readonly means?: SendMeans;
  readonly now?: () => number;
}

/** One message on its way, with what stays the same over its attempts. */
interface Delivery {
  readonly jobId: string;
  readonly url: URL;
  readonly host: string;
  readonly messageId: string;
  readonly body: string;
  webhook: JobWebhook;
}

export class Webhooks {
  readonly #options: WebhooksOptions;
  readonly #delays: readonly number[];
  readonly #now: () => number;
  /** Deliveries whose next attempt may go now, oldest first. */
  readonly #ready: Delivery[] = [];
  /** The pauses before later attempts. */
  readonly #waiting = new Set<NodeJS.Timeout>();
  /** The attempts that run. */
  readonly #sending = new Set<Promise<void>>();
  #closed = false;
  /** Ends the attempts that run when the server stops. */
  readonly #stop = new AbortController();

  constructor(options: WebhooksOptions) {
    this.#options = options;
    this.#delays = options.delaysMs ?? RETRY_DELAYS_MS;
    this.#now = options.now ?? Date.now;
  }

  /** The public keys a receiver verifies with, newest first, as `whpk_...`. */
  get publicKeys(): readonly string[] {
    return this.#options.keys.map((key) => key.published);
  }

  /** Starts the delivery of a finished job's webhook; a job without one, or cancelled, sends none. */
  enqueue(record: JobRecord): void {
    const { webhook } = record;
    if (webhook === undefined || this.#closed) return;
    if (record.state !== "succeeded" && record.state !== "failed") {
      this.#options.onChange(record.id, { ...webhook, state: "skipped" });
      return;
    }
    const url = new URL(webhook.url);
    this.#ready.push({
      jobId: record.id,
      url,
      host: url.hostname,
      messageId: `msg_${randomBytes(16).toString("base64url")}`,
      body: this.#bodyOf(record),
      webhook,
    });
    this.#pump();
  }

  /** The message of a finished job: its type, when it finished, and where its status is. */
  #bodyOf(record: JobRecord): string {
    const status = `${this.#options.publicUrl}/v1/jobs/${record.id}`;
    return JSON.stringify({
      type: `job.${record.state}`,
      timestamp: new Date(record.finishedAt ?? this.#now()).toISOString(),
      data: { id: record.id, state: record.state, status },
    });
  }

  /** Starts the next attempts while fewer than MAX_SENDING run. */
  #pump(): void {
    while (!this.#closed && this.#sending.size < MAX_SENDING && this.#ready.length > 0) {
      const delivery = this.#ready.shift() as Delivery;
      const sending = this.#attempt(delivery).finally(() => {
        this.#sending.delete(sending);
        this.#pump();
      });
      this.#sending.add(sending);
    }
  }

  /** Sends one attempt of `delivery`, records how it went, and plans the next if there is one. */
  async #attempt(delivery: Delivery): Promise<void> {
    const timestamp = Math.floor(this.#now() / 1000);
    const { keys, userAgent } = this.#options;
    const headers = {
      "content-type": "application/json",
      "user-agent": userAgent,
      "webhook-id": delivery.messageId,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": signatureOf(keys, {
        endpointId: delivery.webhook.endpointId,
        messageId: delivery.messageId,
        timestamp,
        body: delivery.body,
      }),
    };
    const { url, body } = delivery;
    const attempt = await send(url, headers, body, this.#options.means, this.#stop.signal);
    if (this.#closed) return;
    const attempts = delivery.webhook.attempts + 1;
    const last = attempt.outcome === "retry" && attempts > this.#delays.length;
    const state =
      attempt.outcome === "delivered"
        ? "delivered"
        : attempt.outcome === "retry" && !last
          ? "pending"
          : "failed";
    delivery.webhook = {
      url: delivery.webhook.url,
      endpointId: delivery.webhook.endpointId,
      state,
      attempts,
      ...(attempt.reason === undefined ? {} : { reason: attempt.reason }),
    };
    this.#logAttempt(delivery, attempt);
    this.#options.onChange(delivery.jobId, delivery.webhook);
    if (state === "pending") this.#later(delivery, this.#delays[attempts - 1] ?? 0);
  }

  /** Puts `delivery` back in line after `ms`. */
  #later(delivery: Delivery, ms: number): void {
    const timer = setTimeout(() => {
      this.#waiting.delete(timer);
      this.#ready.push(delivery);
      this.#pump();
    }, ms);
    timer.unref();
    this.#waiting.add(timer);
  }

  /** The `webhook` line of one attempt: the job, the host, the attempt and how it went. */
  #logAttempt({ jobId, host, webhook }: Delivery, attempt: Attempt): void {
    const level = webhook.state === "delivered" ? "info" : "warn";
    const words = {
      delivered: "delivered",
      pending: "will be tried again",
      failed: "failed",
    } as const;
    const said = webhook.state === "skipped" ? "skipped" : words[webhook.state];
    this.#options.log.write(level, "webhook", `webhook ${said}`, {
      jobId,
      host,
      attempt: webhook.attempts,
      state: webhook.state,
      outcome: webhook.state === "delivered" ? "ok" : "error",
      status: attempt.status,
      code: attempt.code,
      reason: attempt.reason,
    });
  }

  /** Drops every delivery that waits, and ends the attempts that run. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#stop.abort();
    for (const timer of this.#waiting) clearTimeout(timer);
    this.#waiting.clear();
    this.#ready.length = 0;
    await Promise.allSettled([...this.#sending]);
  }
}
