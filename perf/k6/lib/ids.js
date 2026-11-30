import exec from 'k6/execution';
import { randomBytes } from 'k6/crypto';
import { SCENARIO_IDS } from './config.js';

// Every random draw comes from k6/crypto (a CSPRNG), never Math.random: the ids must not be
// predictable and this keeps CodeQL's insecure-randomness rule satisfied. The load shape (account
// and amount picks) uses the same helper only for that reason; its cost is negligible here.
/** Uniform float in [0, 1) with 53 random bits. */
export function random() {
  const w = new Uint32Array(randomBytes(8));
  return ((w[0] >>> 11) * 4294967296 + w[1]) / 9007199254740992;
}

function hex(n, width) {
  return n.toString(16).padStart(width, '0').slice(-width);
}

/** Random 8-hex-digit run prefix: ids from different runs never collide, even on a reused database. */
export function newRunId() {
  return hex(Math.floor(random() * 0x100000000), 8);
}

/**
 * A valid UUID that is unique by construction: run prefix, scenario number, a sub-id
 * (for several ids per iteration) and the scenario-wide iteration counter.
 */
export function uuid(run, scenario, sub) {
  const n = exec.scenario.iterationInTest;
  return `${run}-${hex(SCENARIO_IDS[scenario], 4)}-4${hex(sub, 3)}-a000-${hex(n, 12)}`;
}

/** Ids for setup-time objects (accounts, funding and replay transfers). */
export function setupUuid(run, kind, n) {
  return `${run}-0000-4${hex(kind, 3)}-a000-${hex(n, 12)}`;
}

export function rnd(n) {
  return Math.floor(random() * n);
}

export function pick(list) {
  return list[rnd(list.length)];
}

/** Two different elements of the list. */
export function pickPair(list) {
  const a = rnd(list.length);
  let b = rnd(list.length - 1);
  if (b >= a) {
    b += 1;
  }
  return [list[a], list[b]];
}

/** `count` distinct elements of the list (partial Fisher-Yates on a copy of the indices). */
export function pickDistinct(list, count) {
  const idx = list.map((_, i) => i);
  const out = [];
  for (let i = 0; i < count; i++) {
    const j = i + rnd(idx.length - i);
    const t = idx[i];
    idx[i] = idx[j];
    idx[j] = t;
    out.push(list[idx[i]]);
  }
  return out;
}

export function amount(min, max) {
  return String(min + rnd(max - min + 1));
}
