import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ipToInt,
  intToIp,
  parseCidr,
  maskFor,
  cidrInfo,
  subdivide,
  contains,
  formatCidr,
  formatCount,
} from "../cidr.js";

test("ipToInt parses dotted-quad", () => {
  assert.equal(ipToInt("0.0.0.0"), 0);
  assert.equal(ipToInt("255.255.255.255"), 0xFFFFFFFF);
  assert.equal(ipToInt("10.0.0.1"), 0x0A000001);
  assert.equal(ipToInt("192.168.1.1"), 0xC0A80101);
});

test("ipToInt rejects malformed input", () => {
  assert.equal(ipToInt("10.0.0"), null);          // 3 octets
  assert.equal(ipToInt("10.0.0.0.0"), null);      // 5 octets
  assert.equal(ipToInt("256.0.0.0"), null);       // octet out of range
  assert.equal(ipToInt("10.0.0.a"), null);        // non-numeric
  assert.equal(ipToInt("10.0.0.-1"), null);       // negative
  assert.equal(ipToInt(""), null);
  assert.equal(ipToInt(null), null);
  assert.equal(ipToInt(42), null);
});

test("intToIp formats uint32", () => {
  assert.equal(intToIp(0), "0.0.0.0");
  assert.equal(intToIp(0xFFFFFFFF), "255.255.255.255");
  assert.equal(intToIp(0x0A000001), "10.0.0.1");
});

test("intToIp rejects non-uint32", () => {
  assert.equal(intToIp(-1), null);
  assert.equal(intToIp(0x100000000), null);
  assert.equal(intToIp(1.5), null);
  assert.equal(intToIp(null), null);
});

test("ipToInt and intToIp round-trip", () => {
  for (const s of ["10.0.0.1", "172.16.0.0", "192.168.1.255", "8.8.8.8"]) {
    assert.equal(intToIp(ipToInt(s)), s);
  }
});

test("parseCidr accepts well-formed input", () => {
  const r = parseCidr("10.0.0.0/16");
  assert.equal(r.ip, 0x0A000000);
  assert.equal(r.prefix, 16);
  assert.deepEqual(parseCidr("0.0.0.0/0"), { ip: 0, prefix: 0 });
  assert.deepEqual(parseCidr("255.255.255.255/32"), { ip: 0xFFFFFFFF, prefix: 32 });
});

test("parseCidr rejects malformed input", () => {
  assert.equal(parseCidr("10.0.0.0"), null);       // no slash
  assert.equal(parseCidr("10.0.0.0/"), null);      // empty prefix
  assert.equal(parseCidr("10.0.0.0/33"), null);    // prefix > 32
  assert.equal(parseCidr("10.0.0.0/-1"), null);
  assert.equal(parseCidr("not.an.ip/16"), null);
  assert.equal(parseCidr(""), null);
  assert.equal(parseCidr(null), null);
});

test("parseCidr trims surrounding whitespace", () => {
  assert.deepEqual(parseCidr("  10.0.0.0/16  "), { ip: 0x0A000000, prefix: 16 });
});

test("maskFor handles the boundary prefixes 0 and 32", () => {
  assert.equal(maskFor(0), 0);                  // /0 → all zeros
  assert.equal(maskFor(32), 0xFFFFFFFF);        // /32 → all ones
  assert.equal(maskFor(24), 0xFFFFFF00);
  assert.equal(maskFor(16), 0xFFFF0000);
  assert.equal(maskFor(8), 0xFF000000);
  assert.equal(maskFor(1), 0x80000000);
});

test("cidrInfo computes the standard /24 block", () => {
  const info = cidrInfo(0xC0A80100, 24);   // 192.168.1.0/24
  assert.equal(intToIp(info.network),     "192.168.1.0");
  assert.equal(intToIp(info.broadcast),   "192.168.1.255");
  assert.equal(intToIp(info.firstUsable), "192.168.1.1");
  assert.equal(intToIp(info.lastUsable),  "192.168.1.254");
  assert.equal(intToIp(info.mask),        "255.255.255.0");
  assert.equal(intToIp(info.wildcard),    "0.0.0.255");
  assert.equal(info.total, 256);
  assert.equal(info.usable, 254);
});

test("cidrInfo zeros the host bits of a non-aligned input IP", () => {
  // 10.0.5.7/24 should still produce network = 10.0.5.0.
  const info = cidrInfo(ipToInt("10.0.5.7"), 24);
  assert.equal(intToIp(info.network), "10.0.5.0");
  assert.equal(intToIp(info.broadcast), "10.0.5.255");
});

test("cidrInfo handles /31 per RFC 3021 (no network/broadcast reserve)", () => {
  const info = cidrInfo(ipToInt("10.0.0.0"), 31);
  assert.equal(info.total, 2);
  assert.equal(info.usable, 2);
  assert.equal(intToIp(info.firstUsable), "10.0.0.0");
  assert.equal(intToIp(info.lastUsable),  "10.0.0.1");
});

test("cidrInfo handles /32 as a single host", () => {
  const info = cidrInfo(ipToInt("10.0.0.5"), 32);
  assert.equal(info.total, 1);
  assert.equal(info.usable, 1);
  assert.equal(intToIp(info.firstUsable), "10.0.0.5");
  assert.equal(intToIp(info.lastUsable),  "10.0.0.5");
  assert.equal(intToIp(info.network),     "10.0.0.5");
  assert.equal(intToIp(info.broadcast),   "10.0.0.5");
});

test("cidrInfo on /0 covers the entire IPv4 space", () => {
  const info = cidrInfo(0, 0);
  assert.equal(info.total, 0x100000000);   // 2^32
  assert.equal(intToIp(info.network), "0.0.0.0");
  assert.equal(intToIp(info.broadcast), "255.255.255.255");
});

test("subdivide splits a /16 into 256 /24 subnets", () => {
  const { subnets, total, truncated } = subdivide(ipToInt("10.0.0.0"), 16, 24, 1000);
  assert.equal(total, 256);
  assert.equal(truncated, false);
  assert.equal(subnets.length, 256);
  assert.equal(intToIp(subnets[0].ip), "10.0.0.0");
  assert.equal(intToIp(subnets[1].ip), "10.0.1.0");
  assert.equal(intToIp(subnets[255].ip), "10.0.255.0");
  for (const s of subnets) assert.equal(s.prefix, 24);
});

test("subdivide truncates beyond the limit", () => {
  const { subnets, total, truncated } = subdivide(ipToInt("10.0.0.0"), 16, 24, 4);
  assert.equal(total, 256);
  assert.equal(truncated, true);
  assert.equal(subnets.length, 4);
});

test("subdivide throws on invalid newPrefix", () => {
  assert.throws(() => subdivide(0, 16, 16), /greater than current prefix/);
  assert.throws(() => subdivide(0, 16, 15), /greater than current prefix/);
  assert.throws(() => subdivide(0, 16, 33), /greater than current prefix|32/);
});

test("subdivide /30 → /32 gives the 4 individual hosts", () => {
  const { subnets, total } = subdivide(ipToInt("10.0.0.0"), 30, 32, 100);
  assert.equal(total, 4);
  assert.deepEqual(subnets.map((s) => intToIp(s.ip)), [
    "10.0.0.0", "10.0.0.1", "10.0.0.2", "10.0.0.3",
  ]);
});

test("contains is true for an IP inside the prefix and false outside", () => {
  const net = ipToInt("10.0.0.0");
  assert.equal(contains(net, 8, ipToInt("10.255.0.5")), true);
  assert.equal(contains(net, 8, ipToInt("11.0.0.0")), false);
  // Boundary: network and broadcast addresses count as contained.
  assert.equal(contains(net, 24, ipToInt("10.0.0.255")), true);
  assert.equal(contains(net, 24, ipToInt("10.0.1.0")), false);
});

test("formatCidr stringifies", () => {
  assert.equal(formatCidr(ipToInt("10.0.0.0"), 24), "10.0.0.0/24");
});

test("formatCount adds grouping commas", () => {
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(256), "256");
  assert.equal(formatCount(65536), "65,536");
  assert.equal(formatCount(0x100000000), "4,294,967,296");
});

test("formatCount returns — for non-finite input", () => {
  assert.equal(formatCount(NaN), "—");
  assert.equal(formatCount(Infinity), "—");
});
