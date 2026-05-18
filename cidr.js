// Pure IPv4 CIDR calculator.
//
// DOM-free. All math is on **unsigned 32-bit integers**. JavaScript
// numbers are floats, so we use `>>> 0` after every bit-shift to coerce
// to uint32 — without it, the high bit flips negative and everything
// downstream breaks.

// ─────────── parse / format ───────────

// Parse an IPv4 address. Returns the uint32 representation or `null` on
// any malformation (non-numeric octet, > 255, wrong octet count, etc).
//
//   ipToInt("10.0.0.1")     === 0x0A000001 === 167772161
//   ipToInt("192.168.1.1")  === 0xC0A80101 === 3232235777
export function ipToInt(ip) {
  if (typeof ip !== "string") return null;
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const v = Number(part);
    if (v < 0 || v > 255) return null;
    n = (n * 256) + v;
  }
  // Coerce to uint32 explicitly. Number values up to 2^32-1 are fine;
  // we just want to make sure the bit-pattern interpretation is
  // consistent with later >>> 0 operations.
  return n >>> 0;
}

export function intToIp(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xFFFFFFFF) return null;
  return [
    (n >>> 24) & 0xFF,
    (n >>> 16) & 0xFF,
    (n >>> 8) & 0xFF,
    n & 0xFF,
  ].join(".");
}

// Parse `a.b.c.d/n` into `{ ip, prefix }`. The `/n` portion must be
// 0..32. Returns `null` on malformed input.
export function parseCidr(cidr) {
  if (typeof cidr !== "string") return null;
  const trimmed = cidr.trim();
  const slash = trimmed.indexOf("/");
  if (slash < 0) return null;
  const ipStr = trimmed.slice(0, slash);
  const prefixStr = trimmed.slice(slash + 1);
  const ip = ipToInt(ipStr);
  if (ip === null) return null;
  if (!/^\d+$/.test(prefixStr)) return null;
  const prefix = Number(prefixStr);
  if (prefix < 0 || prefix > 32) return null;
  return { ip, prefix };
}

// Build the netmask for a prefix length. Returns uint32.
//
//   maskFor(24) === 0xFFFFFF00
//   maskFor(0)  === 0
//   maskFor(32) === 0xFFFFFFFF
//
// `(0xFFFFFFFF << (32 - prefix))` overflows to 0 for prefix=0 because
// JS's << operator is mod 32. The branch handles that edge case.
export function maskFor(prefix) {
  if (prefix === 0) return 0;
  return (0xFFFFFFFF << (32 - prefix)) >>> 0;
}

// ─────────── info ───────────

// All the derived data for one CIDR, ready for display.
//
// `network`:       the lowest address in the range (prefix bits, zeros after).
// `broadcast`:     the highest address in the range (prefix bits, ones after).
// `mask`/`wildcard`: the standard subnet mask and its complement.
// `firstUsable`/`lastUsable`: the first and last host addresses, applying
//                  the classical /31 + /32 exceptions:
//                    - /32 → single host, first == last == network.
//                    - /31 → point-to-point link per RFC 3021: both
//                      addresses are usable, no network/broadcast reserve.
//                    - /30 and wider → first = network + 1, last =
//                      broadcast - 1, reserving the two endpoints.
// `total`:         total addresses in the range (2^(32-prefix)).
// `usable`:        usable host count after the network/broadcast reserve.
export function cidrInfo(ip, prefix) {
  if (typeof ip !== "number" || prefix < 0 || prefix > 32) return null;
  const mask = maskFor(prefix);
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const total = prefix === 0 ? 0x100000000 : 1 << (32 - prefix);

  let firstUsable, lastUsable, usable;
  if (prefix === 32) {
    firstUsable = network;
    lastUsable = network;
    usable = 1;
  } else if (prefix === 31) {
    // RFC 3021: a /31 has 2 usable addresses (point-to-point links).
    firstUsable = network;
    lastUsable = broadcast;
    usable = 2;
  } else {
    firstUsable = (network + 1) >>> 0;
    lastUsable = (broadcast - 1) >>> 0;
    usable = total - 2;
  }

  return {
    prefix,
    mask,
    wildcard: (~mask >>> 0),
    network,
    broadcast,
    firstUsable,
    lastUsable,
    total,           // total addresses
    usable,          // usable host count
  };
}

// Subdivide a CIDR into smaller CIDRs of `newPrefix`. Returns an array
// of `{ ip, prefix }` covering the entire input range. `limit` caps
// the number of returned subnets to avoid generating millions for
// extreme subdivisions (e.g. /8 → /24 = 65 536 subnets).
//
// Throws on invalid input (newPrefix <= prefix, or out of range).
export function subdivide(ip, prefix, newPrefix, limit = 256) {
  if (newPrefix <= prefix || newPrefix > 32) {
    throw new Error("newPrefix must be greater than current prefix and ≤ 32");
  }
  const mask = maskFor(prefix);
  const network = (ip & mask) >>> 0;
  const step = newPrefix === 32 ? 1 : (1 << (32 - newPrefix));
  const count = 1 << (newPrefix - prefix);
  const take = Math.min(count, limit);
  const subnets = [];
  for (let i = 0; i < take; i++) {
    subnets.push({
      ip: (network + i * step) >>> 0,
      prefix: newPrefix,
    });
  }
  return { subnets, total: count, truncated: count > take };
}

// True if the given CIDR contains the given IP address.
export function contains(cidrIp, prefix, testIp) {
  const mask = maskFor(prefix);
  return ((cidrIp & mask) >>> 0) === ((testIp & mask) >>> 0);
}

// Format a CIDR as `a.b.c.d/n`.
export function formatCidr(ip, prefix) {
  return `${intToIp(ip)}/${prefix}`;
}

// Format a total-address count for display.
//   1                 → "1"
//   256               → "256"
//   65 536            → "65,536"
//   1 048 576         → "1,048,576"
//   4 294 967 296     → "4,294,967,296"
export function formatCount(n) {
  if (!Number.isFinite(n)) return "—";
  // Number.prototype.toLocaleString handles all the grouping commas.
  return n.toLocaleString("en-US");
}
