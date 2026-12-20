// The webhook address a caller gives a job in the `Webhook-Url` header (#36), checked when the job
// is created: whether webhooks are on, the address's form, and the operator's list of hosts. Without
// that list, an address takes no port but 443: a job's status tells whether a port answered, so any
// port would let a caller probe the ports of every public host from the server. The network rules
// apply again when the message is sent (send.ts), as a host name may resolve to another address by
// then.
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import type { WebhookSettings } from "../../engine/index.ts";
import { HttpProblem } from "../problem.ts";
import type { JobWebhook } from "../jobs/store.ts";
import { reachable } from "./address.ts";
import { endpointIdOf } from "./keys.ts";

/** The header that names a job's webhook: neutral, as operators cannot rename it. */
const WEBHOOK_HEADER = "webhook-url";

/** The longest webhook address. */
const URL_LENGTH = 2048;

const invalid = (
  detail: string,
  hint = "Give an https address without a user name or password, of at most 2048 characters.",
) => new HttpProblem({ code: "webhook-invalid", detail, hint });

/** Why `text` cannot be a webhook address, or its address. */
function addressOf(text: string): URL {
  if (text.length > URL_LENGTH) throw invalid("The webhook address is too long.");
  if (!URL.canParse(text)) throw invalid("The webhook address is no address.");
  const url = new URL(text);
  if (url.protocol !== "https:") throw invalid("A webhook address must start with https://.");
  if (url.username !== "" || url.password !== "") {
    throw invalid("A webhook address may hold no user name or password.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) !== 0 && !reachable(host)) {
    throw invalid("A webhook never reaches a private, loopback, link-local or metadata address.");
  }
  return url;
}

/**
 * The webhook of a new job from `message`'s Webhook-Url header, undefined without one, or the 422
 * problem: webhooks are off, the address is wrong, or its host is not on webhooks.allowedHosts.
 */
export function webhookOf(
  message: IncomingMessage,
  settings: WebhookSettings,
): JobWebhook | undefined {
  const given = message.headersDistinct[WEBHOOK_HEADER];
  if (given === undefined) return undefined;
  if (!settings.enabled) {
    throw new HttpProblem({
      code: "webhooks-off",
      detail: "This server sends no webhooks; the operator has not switched them on.",
      hint: "Leave out the Webhook-Url header and ask for the job's status instead.",
    });
  }
  const [text = "", ...more] = given;
  if (more.length > 0) throw invalid("A job takes one Webhook-Url header.");
  const url = addressOf(text.trim());
  const { allowedHosts } = settings;
  // the URL parser drops the default port, so "https://host:443/" has none either
  if (allowedHosts.length === 0 && url.port !== "") {
    throw invalid(
      "Without webhooks.allowedHosts, a webhook address takes no port but 443.",
      "Leave out the port, or ask the operator to list the host in webhooks.allowedHosts.",
    );
  }
  // "example.com." is example.com: one trailing dot is dropped, on both sides
  const host = (name: string) => name.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (allowedHosts.length > 0 && !allowedHosts.some((each) => host(each) === host(url.hostname))) {
    throw new HttpProblem({
      code: "webhook-host-not-allowed",
      detail: "The webhook's host is not one the operator allows.",
      hint: "The operator lists the hosts a webhook may reach in webhooks.allowedHosts.",
    });
  }
  return { url: url.href, endpointId: endpointIdOf(url.href), state: "pending", attempts: 0 };
}
