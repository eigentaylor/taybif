// Approval-voting analyses: sincere ballot construction, critical strategy profiles (Brams & Sanver 2006),
// outcome classification and stability.
//
// Settings (shared by every approval analysis):
//   sincerity:  'brams'  – approve X and everything strictly preferred to X (Brams–Fishburn sincere)
//               'strict' – approve everything weakly preferred to X (strictly sincere, Alós-Ferrer & Buckenmaier)
//   leaderTie:  'approve' | 'skip' – leader rule: what to do with L when indifferent between L and C
//   admissible: true – repair every ballot to be admissible: add the whole top tier, drop the whole bottom tier
//               (a voter indifferent among all candidates abstains). The repair never breaks sincerity.

import { pairwise, condorcetWinner } from './methods/condorcet.js';
import { argmaxSet } from './profile.js';

export const DEFAULT_SETTINGS = { sincerity: 'brams', leaderTie: 'approve', admissible: true };

const SUBSET_CAP = 12; // max tier size for which all subsets are enumerated in Brams-sincere deviations

// ---------- ballot construction ----------

export function repair(t, set, s) {
  if (t.allIndifferent) return new Set();
  if (!s.admissible) return set;
  const out = new Set(set);
  t.top.forEach((i) => out.add(i));
  t.bottom.forEach((i) => out.delete(i));
  return out;
}

// Ballot of voter type t in the critical strategy profile of candidate x.
export function cspBallot(t, x, s) {
  if (t.allIndifferent) return new Set();
  const rx = t.rank[x];
  if (rx === t.tiers.length - 1) return repair(t, new Set(t.top), s); // x is (one of) their least favourite: approve top tier
  const set = new Set();
  t.rank.forEach((r, i) => { if (r < rx || (s.sincerity === 'strict' && r === rx)) set.add(i); });
  set.add(x);
  return repair(t, set, s);
}

// Leader rule (Laslier 2009) with leader L and challenger C:
// approve everything preferred to L, and L itself iff L is preferred to C.
export function leaderBallot(t, L, C, s) {
  if (t.allIndifferent) return new Set();
  const rL = t.rank[L], rC = t.rank[C];
  const set = new Set();
  t.rank.forEach((r, i) => { if (r < rL) set.add(i); });
  const approveL = rL < rC || (rL === rC && s.leaderTie === 'approve');
  if (approveL) {
    set.add(L);
    if (s.sincerity === 'strict') t.rank.forEach((r, i) => { if (r === rL) set.add(i); });
  }
  return repair(t, set, s);
}

// All sincere (and, if required, admissible) ballots of type t, deduplicated.
export function sincereBallots(t, s) {
  if (t.allIndifferent) return { ballots: [new Set()], truncated: false };
  const out = new Map();
  let truncated = false;
  const add = (set) => {
    const b = repair(t, set, s);
    const key = [...b].sort((a, c) => a - c).join(',');
    if (!out.has(key)) out.set(key, b);
  };
  add(new Set());
  const prefix = [];
  for (const tier of t.tiers) {
    if (s.sincerity === 'brams' && tier.length > 1) {
      if (tier.length > SUBSET_CAP) {
        truncated = true;
        tier.forEach((i) => add(new Set([...prefix, i])));
      } else {
        for (let mask = 1; mask < (1 << tier.length) - 1; mask++) {
          add(new Set([...prefix, ...tier.filter((_, k) => mask & (1 << k))]));
        }
      }
    }
    prefix.push(...tier);
    add(new Set(prefix));
  }
  return { ballots: [...out.values()], truncated };
}

// ---------- tallying ----------

export function tallyTypes(n, types, ballots) {
  const v = new Array(n).fill(0);
  types.forEach((t, k) => ballots[k].forEach((i) => (v[i] += t.count)));
  return v;
}

const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

// Kelly extension: is outcome set W strictly better than the single winner x for type t?
// (every w in W is at least as good as x, and some w is strictly better)
export function kellyBetter(t, W, x) {
  return W.every((w) => t.rank[w] <= t.rank[x]) && W.some((w) => t.rank[w] < t.rank[x]);
}

// ---------- CSP classification ----------

export function analyzeCSP(profile, s = DEFAULT_SETTINGS) {
  const { n, types } = profile;
  const P = pairwise(profile);
  const cw = condorcetWinner(P);
  let truncatedAny = false;

  const rows = [];
  for (let x = 0; x < n; x++) {
    const ballots = types.map((t) => cspBallot(t, x, s));
    const tallies = tallyTypes(n, types, ballots);
    const winners = argmaxSet(tallies);
    const row = { x, ballots, tallies, winners, status: null, stability: null, deviation: null, beatenBy: [] };

    if (!winners.includes(x)) {
      row.status = 'none';
      row.beatenBy = winners;
    } else if (winners.length > 1) {
      row.status = 'tied';
    } else {
      row.status = 'unique';
      // Nash stability at CSP(x): can all voters of one type switch to another sincere ballot
      // and produce an outcome they prefer (Kelly extension)?
      outer: for (let k = 0; k < types.length; k++) {
        const t = types[k];
        const { ballots: opts, truncated } = sincereBallots(t, s);
        truncatedAny ||= truncated;
        for (const B of opts) {
          if (sameSet(B, ballots[k])) continue;
          const v = tallies.slice();
          ballots[k].forEach((i) => (v[i] -= t.count));
          B.forEach((i) => (v[i] += t.count));
          const W = argmaxSet(v);
          if (kellyBetter(t, W, x)) { row.deviation = { type: k, ballot: B, winners: W, tallies: v }; break outer; }
        }
      }
      if (row.deviation) row.stability = 'unstable';
      else if (cw === x) row.stability = 'strong';
      else row.stability = 'stable';
    }
    rows.push(row);
  }
  return { rows, condorcetWinner: cw, strictPrefs: profile.strict, truncated: truncatedAny, settings: s };
}
