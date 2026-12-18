import assert from "node:assert/strict";
import { test } from "node:test";
import { addressAllowed, ownAddress } from "../../src/server/webhooks/address.ts";

test("a webhook reaches public addresses", () => {
  for (const address of [
    "8.8.8.8",
    "100.63.255.255",
    "172.15.0.1",
    "172.32.0.1",
    "192.0.2.1",
    "198.20.0.1",
    "223.255.255.255",
    "2606:4700::1111",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "2002:808:808::",
    "::8.8.8.8",
  ]) {
    assert.equal(addressAllowed(address), true, address);
  }
});

test("a webhook never reaches loopback, private, shared, link-local, multicast or metadata addresses", () => {
  for (const address of [
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.192",
    "192.168.1.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "100.100.100.200",
    "168.63.129.16",
    "::",
    "::1",
    "[::1]",
    "fd00:ec2::254",
    "fc00::1",
    "fec0::1",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
  ]) {
    assert.equal(addressAllowed(address), false, address);
  }
});

test("nor an IPv6 form that carries such an IPv4 address", () => {
  for (const address of [
    // mapped, in both spellings, and SIIT
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:0:a9fe:a9fe",
    // NAT64, and the local NAT64 with the address at its second place
    "64:ff9b::a00:1",
    "64:ff9b:1:7f00:1::",
    // 6to4, Teredo's server and its client (stored inverted), IPv4-compatible
    "2002:7f00:1::",
    "2001:0:7f00:1::",
    "2001:0:808:808::80ff:fffe",
    "::127.0.0.1",
  ]) {
    assert.equal(addressAllowed(address), false, address);
  }
});

test("a text that is no IP address is refused", () => {
  for (const text of ["example.com", "", "999.1.1.1", "::g"]) {
    assert.equal(addressAllowed(text), false, text);
  }
});

test("nor an address of the server's own interfaces, such as its host's public address", () => {
  const interfaces = ["198.51.100.7", "2001:db8:5::7"];
  // the URL parser writes a mapped address in hex: [::ffff:c633:6407]
  const forms = ["198.51.100.7", "::ffff:198.51.100.7", "[::ffff:c633:6407]", "64:ff9b::c633:6407"];
  for (const address of [...forms, "2002:c633:6407::1", "[2001:db8:5:0::7]"]) {
    assert.equal(ownAddress(address, interfaces), true, address);
  }
  assert.equal(ownAddress("198.51.100.8", interfaces), false);
});
