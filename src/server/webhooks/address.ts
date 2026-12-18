// Which IP addresses a webhook may connect to (#36, docs/reference/webhooks.md#what-a-webhook-may-reach).
// The rules are those of pivotkit's guarded fetch (pivotkit-server's sources/fetch.js and
// pivotkit-node's net.js, MIT, by the same author), which have been through its privacy reviews,
// without its setting for private addresses: a webhook never reaches one in this version.
import { isIPv4, isIPv6 } from "node:net";
import { networkInterfaces } from "node:os";

/** An IP address as its bytes, or null. Brackets and a zone ("%eth0") are dropped first. */
function ipBytes(text: string): { v: 4 | 6; bytes: number[] } | null {
  const address = text.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (isIPv4(address)) return { v: 4, bytes: address.split(".").map(Number) };
  if (!isIPv6(address)) return null;
  let tail: number[] = [];
  let head = address;
  // a dotted IPv4 address at the end ("::ffff:169.254.169.254") is the last two groups
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (dotted?.[1] !== undefined) {
    const [a = 0, b = 0, c = 0, d = 0] = dotted[1].split(".").map(Number);
    tail = [(a << 8) | b, (c << 8) | d];
    head = address.slice(0, -dotted[1].length);
    head = head.endsWith("::") ? head : head.slice(0, -1);
  }
  const [left = "", right] = head.includes("::") ? head.split("::") : [head, undefined];
  const groups = (part: string) =>
    part
      .split(":")
      .filter((group) => group !== "")
      .map((group) => parseInt(group, 16));
  const l = groups(left);
  const r = right === undefined ? [] : groups(right);
  const missing = Math.max(8 - l.length - r.length - tail.length, 0);
  const words =
    right === undefined
      ? [...l, ...tail]
      : [...l, ...new Array<number>(missing).fill(0), ...r, ...tail];
  if (words.length !== 8) return null;
  return { v: 6, bytes: words.flatMap((word) => [word >> 8, word & 255]) };
}

/** A range of addresses: the bytes it starts with and how many of their bits count. */
interface Range {
  readonly bytes: readonly number[];
  readonly bits: number;
}

/** The range of `cidr`, such as "10.0.0.0/8". */
function range(cidr: string): Range {
  const [address = "", bits = ""] = cidr.split("/");
  return { bytes: ipBytes(address)?.bytes ?? [], bits: Number(bits) };
}

/** Whether `bytes` lie in `range`. */
function within(bytes: readonly number[], { bytes: start, bits }: Range): boolean {
  for (let bit = 0; bit < bits; bit += 8) {
    const mask = (0xff << (8 - Math.min(8, bits - bit))) & 0xff;
    const index = bit / 8;
    if (((bytes[index] ?? 0) & mask) !== ((start[index] ?? 0) & mask)) return false;
  }
  return true;
}

/**
 * The IPv4 ranges a webhook never reaches: "this network", private, shared (carrier-grade NAT),
 * loopback, link-local with the cloud metadata service, IETF protocol assignments, benchmarking,
 * multicast, reserved and broadcast, and the metadata services of clouds outside link-local.
 */
const V4_REFUSED: readonly Range[] = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "224.0.0.0/3",
  "100.100.100.200/32",
  "168.63.129.16/32",
].map(range);

/**
 * The IPv6 ranges a webhook never reaches, beside those that carry an IPv4 address: unspecified
 * and loopback, unique local (with a cloud's metadata service, fd00:ec2::254), the old site-local,
 * link-local and multicast.
 */
const V6_REFUSED: readonly Range[] = [
  "::/127",
  // the local NAT64 of RFC 8215, which reaches the operator's own IPv4 network
  "64:ff9b:1::/48",
  "fc00::/7",
  "fec0::/10",
  "fe80::/10",
  "ff00::/8",
].map(range);

/**
 * The IPv6 ranges that carry IPv4 addresses, with where each carries them: mapped and SIIT,
 * NAT64, 6to4, Teredo (its server, and its client stored inverted), and the deprecated
 * IPv4-compatible ::/96.
 */
const CARRIERS: readonly { range: Range; carried: (b: readonly number[]) => number[][] }[] = [
  { range: range("::ffff:0:0/96"), carried: (b) => [b.slice(12)] },
  { range: range("::ffff:0:0:0/96"), carried: (b) => [b.slice(12)] },
  { range: range("64:ff9b::/96"), carried: (b) => [b.slice(12)] },
  { range: range("2002::/16"), carried: (b) => [b.slice(2, 6)] },
  { range: range("2001::/32"), carried: (b) => [b.slice(4, 8), b.slice(12).map((x) => x ^ 0xff)] },
  { range: range("::/96"), carried: (b) => [b.slice(12)] },
];

const v4Refused = (bytes: readonly number[]) => V4_REFUSED.some((each) => within(bytes, each));

/**
 * Whether a webhook may connect to `address`: never to loopback, private, shared, link-local,
 * multicast, unspecified, broadcast or metadata addresses, nor to an IPv6 form that carries one of
 * these IPv4 addresses. A text that is no IP address is refused.
 *
 * @internal exported for its tests, which check the ranges without the host's own interfaces
 */
export function addressAllowed(address: string): boolean {
  const ip = ipBytes(address);
  if (ip === null) return false;
  if (ip.v === 4) return !v4Refused(ip.bytes);
  const { bytes } = ip;
  if (V6_REFUSED.some((each) => within(bytes, each))) return false;
  const carrier = CARRIERS.find((each) => within(bytes, each.range));
  return carrier === undefined || !carrier.carried(bytes).some(v4Refused);
}

/** The text of an address as its bytes, to compare two forms of one address. */
const keyOf = (address: string) => ipBytes(address)?.bytes.join(".") ?? address;

/**
 * Whether `address` is one of the server's own, such as a public address of its host: a
 * connection to it reaches every service on the host, also one a firewall keeps from the outside.
 * An IPv4 address counts in its mapped IPv6 form too.
 *
 * @internal exported for its tests, which give it addresses in place of the host's interfaces
 */
export function ownAddress(
  address: string,
  own: readonly string[] = interfaceAddresses(),
): boolean {
  const unmapped = address.replace(/^\[?::ffff:(\d+\.\d+\.\d+\.\d+)\]?$/i, "$1");
  return own.some((each) => keyOf(each) === keyOf(unmapped));
}

/** The addresses of the server's network interfaces, read at each call: they can change. */
const interfaceAddresses = () =>
  Object.values(networkInterfaces()).flatMap((each) => (each ?? []).map(({ address }) => address));

/** Whether a webhook may connect to `address`: an address addressAllowed allows, not the server's own. */
export const reachable = (address: string): boolean =>
  addressAllowed(address) && !ownAddress(address);
