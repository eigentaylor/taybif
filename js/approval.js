// Approval-voting analyses: sincere ballot construction, critical strategy profiles (Brams & Sanver 2006),
// outcome classification and stability.
//
// Settings (shared by every approval analysis):
//   sincerity:  'brams'  – approve X and everything strictly preferred to X (Brams–Fishburn sincere)
//               'strict' – approve everything weakly preferred to X (strictly sincere, Alós-Ferrer & Buckenmaier)
//   leaderTie:  'approve' | 'skip' – voter indifferent between the two poll frontrunners: leader rule approves
//               (or skips) the leader L; poll assumption approves both (or neither)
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

// Poll assumption with frontrunners A and B (order irrelevant): approve the preferred frontrunner and
// everything preferred to it. If A ~ B, approve both (leaderTie 'approve') or neither ('skip').
// Unlike the leader rule, a C > X > L voter approves only C.
export function pollAssumptionBallot(t, A, B, s) {
  if (t.allIndifferent) return new Set();
  const rA = t.rank[A], rB = t.rank[B], rp = Math.min(rA, rB);
  const set = new Set();
  t.rank.forEach((r, i) => { if (r < rp) set.add(i); });
  if (rA !== rB || s.leaderTie === 'approve') {
    if (rA === rp) set.add(A);
    if (rB === rp) set.add(B);
    if (s.sincerity === 'strict') t.rank.forEach((r, i) => { if (r === rp) set.add(i); });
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
    const row = {
      x, ballots, tallies, winners, status: null, stability: null, deviation: null, beatenBy: [],
      why: null, closest: null, coalition: null,
    };

    if (!winners.includes(x)) {
      row.status = 'none';
      row.beatenBy = winners;
    } else if (winners.length > 1) {
      row.status = 'tied';
    } else {
      row.status = 'unique';
      // Nash stability at CSP(x): can all voters of one type switch to another sincere ballot
      // and produce an outcome they prefer (Kelly extension)? While checking, record each type's
      // best failed attempt so a stable outcome can be explained.
      const why = [];
      for (let k = 0; k < types.length && !row.deviation; k++) {
        const t = types[k];
        if (t.allIndifferent || t.rank[x] === 0) { why.push({ type: k, verdict: 'content' }); continue; }
        const { ballots: opts, truncated } = sincereBallots(t, s);
        truncatedAny ||= truncated;
        // x still wins with tally v: how far behind x is the strongest candidate this type prefers to x?
        const gap = (B, v, W) => {
          let target = -1;
          for (let y = 0; y < n; y++) if (t.rank[y] < t.rank[x] && (target < 0 || v[y] > v[target])) target = y;
          return { type: k, verdict: 'short', ballot: B, tallies: v, winners: W, target, shortfall: v[x] - v[target] };
        };
        // Start from the current ballot: if no switch narrows the gap, keeping it is their best try.
        let backfire = null, short = gap(ballots[k], tallies, winners);
        for (const B of opts) {
          if (sameSet(B, ballots[k])) continue;
          const v = tallies.slice();
          ballots[k].forEach((i) => (v[i] -= t.count));
          B.forEach((i) => (v[i] += t.count));
          const W = argmaxSet(v);
          if (kellyBetter(t, W, x)) { row.deviation = { type: k, ballot: B, winners: W, tallies: v }; break; }
          if (W.length !== 1 || W[0] !== x) {
            // Outcome changes, but not in this type's favour: keep the change that is best for them.
            const best = Math.min(...W.map((w) => t.rank[w]));
            if (!backfire || best < backfire.best) backfire = { type: k, verdict: 'backfire', ballot: B, tallies: v, winners: W, best };
          } else {
            const g = gap(B, v, W);
            if (g.shortfall < short.shortfall) short = g;
          }
        }
        why.push(backfire ?? short);
      }
      if (row.deviation) row.stability = 'unstable';
      else {
        row.why = why;
        row.closest = why.filter((w) => w.verdict === 'short').reduce((a, b) => (!a || b.shortfall < a.shortfall ? b : a), null);
        if (cw === x && profile.strict) row.stability = 'strong';
        else {
          // Not the Condorcet winner (or ties make Prop. 10 only indicative): look for a coalition.
          row.coalition = findCoalition(profile, row, P, s);
          row.stability = cw === x && !row.coalition ? 'strong' : 'stable';
        }
      }
    }
    rows.push(row);
  }
  return { rows, condorcetWinner: cw, strictPrefs: profile.strict, truncated: truncatedAny, settings: s };
}

// The smallest sincere (and, if enforced, admissible) ballot of type t that approves y:
// y plus everything strictly preferred to it (plus y's whole tier under strict sincerity).
export function minSincere(t, y, s) {
  const set = new Set([y]);
  t.rank.forEach((r, i) => { if (r < t.rank[y] || (s.sincerity === 'strict' && r === t.rank[y])) set.add(i); });
  return repair(t, set, s);
}

// Coalition counterexample to strong stability at CSP(x). For each rival y (biggest pairwise margin over x
// first), every voter type preferring y to x casts its smallest sincere ballot containing y, which is the best
// ballot for y against every other candidate. Members for whom the result is not better than x drop out and the
// rest try again. Returns the first coalition whose every member gains, or null. A heuristic: not exhaustive.
export function findCoalition(profile, row, P, s) {
  const { n, types } = profile;
  const x = row.x;
  const rivals = [...Array(n).keys()].filter((y) => y !== x)
    .sort((a, b) => (P[b][x] - P[x][b]) - (P[a][x] - P[x][a]) || a - b);
  for (const y of rivals) {
    const members = new Set(types.map((_, k) => k).filter((k) => types[k].rank[y] < types[k].rank[x]));
    while (members.size >= 2) {
      const ballots = types.map((t, k) => (members.has(k) ? minSincere(t, y, s) : row.ballots[k]));
      const tallies = tallyTypes(n, types, ballots);
      const winners = argmaxSet(tallies);
      const losers = [...members].filter((k) => !kellyBetter(types[k], winners, x));
      if (!losers.length) {
        // Report only the groups that actually switch ballots; the others need no coordination.
        const changed = [...members].filter((k) => !sameSet(ballots[k], row.ballots[k]));
        if (!changed.length) break;
        return { y, members: changed, ballots: new Map(changed.map((k) => [k, ballots[k]])), tallies, winners };
      }
      losers.forEach((k) => members.delete(k));
    }
  }
  return null;
}
