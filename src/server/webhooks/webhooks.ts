// The webhooks of the jobs (#36, docs/reference/webhooks.md): one signed POST when a job succeeds
// or fails, in the shape of Standard Webhooks. A delivery has up to five attempts within about
// 15 minutes; deliveries run beside the renders and take no render slot, at most MAX_SENDING at
// once, the rest wait in memory, and callers take turns, as in the render wait list. A delivery
// lives no longer than its job: removing the job drops it (drop), so the jobs' limits bound the
// deliveries too. Like the jobs, they do not outlive the process. Each attempt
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
 * 15 minutes after the first, within a job's default time to live of one hour.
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
  readonly owner: string;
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
  /** The pauses before later attempts, by the job. */
  readonly #waiting = new Map<string, NodeJS.Timeout>();
  /** The attempts that run, with the owner of each. */
  readonly #sending = new Map<Promise<void>, string>();
  #closed = false;
  /** The jobs whose attempt runs, and those of them dropped meanwhile, which plan no next one. */
  readonly #inFlight = new Set<string>();
  readonly #dropped = new Set<string>();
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
      owner: record.owner,
      url,
      host: url.hostname,
      messageId: `msg_${randomBytes(16).toString("base64url")}`,
      body: this.#bodyOf(record),
      webhook,
    });
    this.#pump();
  }

  /**
   * The message of a finished job: its type, when it finished, where its status is, and the
   * report's warnings, of a job that printed with them or stopped on them.
   */
  #bodyOf(record: JobRecord): string {
    const status = `${this.#options.publicUrl}/v1/jobs/${record.id}`;
    const warnings = record.warnings ?? record.problem?.warnings;
    const data = { id: record.id, state: record.state, status };
    return JSON.stringify({
      type: `job.${record.state}`,
      timestamp: new Date(record.finishedAt ?? this.#now()).toISOString(),
      data: warnings === undefined ? data : { ...data, warnings },
    });
  }

  /**
   * Starts the next attempts while fewer than MAX_SENDING run: the oldest of an owner who has the
   * fewest attempts running, so a caller whose receivers are slow holds up no other caller.
   */
  #pump(): void {
    while (!this.#closed && this.#sending.size < MAX_SENDING && this.#ready.length > 0) {
      const running = (owner: string) =>
        [...this.#sending.values()].filter((each) => each === owner).length;
      let next = 0;
      this.#ready.forEach((delivery, index) => {
        if (running(delivery.owner) < running((this.#ready[next] as Delivery).owner)) next = index;
      });
      const [delivery] = this.#ready.splice(next, 1) as [Delivery];
      const sending = this.#attempt(delivery)
        // an attempt records its own failures; one that throws ends its delivery
        .catch(() => undefined)
        .finally(() => {
          this.#sending.delete(sending);
          this.#pump();
        });
      this.#sending.set(sending, delivery.owner);
    }
  }

  /** Drops the delivery of a job that was removed or expired: its status is gone with it. */
  drop(jobId: string): void {
    const at = this.#ready.findIndex((delivery) => delivery.jobId === jobId);
    if (at !== -1) this.#ready.splice(at, 1);
    if (this.#inFlight.has(jobId)) this.#dropped.add(jobId);
    clearTimeout(this.#waiting.get(jobId));
    this.#waiting.delete(jobId);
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
    const { url, body, jobId } = delivery;
    this.#inFlight.add(jobId);
    const attempt = await send(url, headers, body, this.#options.means, this.#stop.signal).finally(
      () => this.#inFlight.delete(jobId),
    );
    if (this.#dropped.delete(jobId) || this.#closed) return;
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
      this.#waiting.delete(delivery.jobId);
      this.#ready.push(delivery);
      this.#pump();
    }, ms);
    timer.unref();
    this.#waiting.set(delivery.jobId, timer);
  }

  /** The `webhook` line of one attempt: the job, the host, the attempt and how it went. */
  #logAttempt({ jobId, host, webhook }: Delivery, attempt: Attempt): void {
    const level = webhook.state === "delivered" ? "info" : "warn";
    const words = {
      delivered: "delivered",
      pending: "will be tried again",
      failed: "failed",
    } as const;
    const said = words[webhook.state as keyof typeof words];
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
    for (const timer of this.#waiting.values()) clearTimeout(timer);
    this.#waiting.clear();
    this.#ready.length = 0;
    await Promise.allSettled([...this.#sending.keys()]);
  }
}
