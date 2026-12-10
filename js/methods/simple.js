// Plurality, IRV and Borda.
import { argmaxSet } from '../profile.js';

const EPS = 1e-9;

// Plurality: each ballot's vote is split equally across its top listed tier.
export function plurality(profile) {
  const t = new Array(profile.n).fill(0);
  let blank = 0;
  for (const b of profile.ballots) {
    if (!b.tiers.length) { blank += b.count; continue; }
    const top = b.tiers[0];
    for (const i of top) t[i] += b.count / top.length;
  }
  return { tallies: t, blank, winners: argmaxSet(t) };
}

// Borda: a listed candidate scores 1 for each candidate ranked strictly below it (unlisted included)
// and 1/2 for each other candidate tied with it. Unlisted candidates score 0.
// With complete strict rankings this is the usual n-1, n-2, ..., 0.
export function borda(profile) {
  const { n } = profile;
  const s = new Array(n).fill(0);
  for (const b of profile.ballots) {
    for (let i = 0; i < n; i++) {
      if (!b.listed[i]) continue;
      let below = 0, tied = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        if (b.rank[j] > b.rank[i]) below++;
        else if (b.rank[j] === b.rank[i]) tied++;
      }
      s[i] += b.count * (below + tied / 2);
    }
  }
  return { scores: s, max: n - 1, winners: argmaxSet(s) };
}

// Instant-runoff voting.
// Each ballot counts for its highest listed tier among continuing candidates (split equally if tied);
// a ballot with no listed continuing candidate is exhausted (unlisted is not the same as ranked).
// Batch elimination (on by default): the largest group of lowest candidates whose combined votes are fewer than
// the next candidate's is eliminated at once. None of them could catch up, so the winner is the same as
// eliminating them one by one, but no tie-break among them is needed.
// Elimination ties: lowest tally in the most recent earlier round that separates them, then last in file order.
// round.eliminated lists the candidates eliminated that round (empty in the last round).
export function irv(profile, { batch = true } = {}) {
  const { n } = profile;
  const continuing = new Set([...Array(n).keys()]);
  const rounds = [];
  let tieBreakUsed = false;
  let winners = [];

  while (continuing.size > 0) {
    const t = new Array(n).fill(0);
    let exhausted = 0;
    for (const b of profile.ballots) {
      let placed = false;
      for (const tier of b.tiers) {
        const live = tier.filter((i) => continuing.has(i));
        if (live.length) { live.forEach((i) => (t[i] += b.count / live.length)); placed = true; break; }
      }
      if (!placed) exhausted += b.count;
    }
    const live = [...continuing];
    const active = live.reduce((s, i) => s + t[i], 0);
    const round = { tallies: t, exhausted, continuing: live, eliminated: [] };
    rounds.push(round);

    const leaders = argmaxSet(t, live);
    if (live.length === 1 || (leaders.length === 1 && t[leaders[0]] > active / 2 + EPS)) { winners = leaders; break; }
    if (live.length === 2) { winners = leaders; break; }

    const group = batch ? batchGroup(t, live) : null;
    if (group) {
      round.eliminated = group;
      round.batch = true;
      group.forEach((i) => continuing.delete(i));
      continue;
    }
    const minV = Math.min(...live.map((i) => t[i]));
    let losers = live.filter((i) => t[i] <= minV + EPS);
    if (losers.length > 1) {
      tieBreakUsed = true;
      round.tied = [...losers];
      for (let r = rounds.length - 2; r >= 0 && losers.length > 1; r--) {
        const rt = rounds[r].tallies;
        const m = Math.min(...losers.map((i) => rt[i]));
        losers = losers.filter((i) => rt[i] <= m + EPS);
      }
      if (losers.length > 1) losers = [Math.max(...losers)];
    }
    round.eliminated = [losers[0]];
    continuing.delete(losers[0]);
  }
  return { rounds, winners, tieBreakUsed, batch };
}

// Where each ballot's vote goes between consecutive rounds of an irv() result, for a Sankey diagram.
// flows[k] lists { from, to, v } for round k → k+1; from/to are candidate indexes or EXHAUSTED.
// A ballot split over a tied tier keeps each surviving share where it was; only the shares held by eliminated
// candidates move, spread over the ballot's new holders in proportion to what each gains (or to Exhausted).
export const EXHAUSTED = -1;
export function irvFlows(profile, res) {
  const holders = (b, live) => {
    for (const tier of b.tiers) {
      const t = tier.filter((i) => live.has(i));
      if (t.length) return new Map(t.map((i) => [i, 1 / t.length]));
    }
    return new Map([[EXHAUSTED, 1]]);
  };
  const flows = [];
  for (let k = 0; k + 1 < res.rounds.length; k++) {
    const now = new Set(res.rounds[k].continuing), next = new Set(res.rounds[k + 1].continuing);
    const acc = new Map();
    const add = (from, to, v) => {
      if (v <= EPS) return;
      const key = `${from}>${to}`;
      const f = acc.get(key);
      if (f) f.v += v; else acc.set(key, { from, to, v });
    };
    for (const b of profile.ballots) {
      const p = holders(b, now), q = holders(b, next);
      let moving = 0;
      for (const [c, x] of p) {
        if (c === EXHAUSTED || next.has(c)) add(c, c, x * b.count); else moving += x;
      }
      if (moving <= EPS) continue;
      // What each new holder gains; survivors only ever gain (their tier shrank or is new to the ballot).
      const gains = [...q].map(([c, y]) => [c, y - (p.get(c) ?? 0)]).filter(([, g]) => g > EPS);
      for (const [from, x] of p) {
        if (from === EXHAUSTED || next.has(from)) continue;
        for (const [to, g] of gains) add(from, to, (x / moving) * g * b.count);
      }
    }
    flows.push([...acc.values()]);
  }
  return flows;
}

// Every winner IRV could produce under some way of breaking its elimination ties (same batch rule as irv).
// Returns sorted candidate indices; a two-way final tie gives both. null if there are too many ties to follow.
export function irvOutcomes(profile, { batch = true } = {}) {
  const memo = new Map();
  let states = 0;
  const from = (live) => {
    const key = live.join(',');
    if (memo.has(key)) return memo.get(key);
    if (++states > 5000) return null;
    const S = new Set(live);
    const t = new Array(profile.n).fill(0);
    for (const b of profile.ballots) {
      for (const tier of b.tiers) {
        const l = tier.filter((i) => S.has(i));
        if (l.length) { l.forEach((i) => (t[i] += b.count / l.length)); break; }
      }
    }
    const active = live.reduce((s, i) => s + t[i], 0);
    const leaders = argmaxSet(t, live);
    let res;
    if (live.length === 1 || (leaders.length === 1 && t[leaders[0]] > active / 2 + EPS) || live.length === 2) res = new Set(leaders);
    else {
      const group = batch ? batchGroup(t, live) : null;
      const minV = Math.min(...live.map((i) => t[i]));
      const outs = group ? [group] : live.filter((i) => t[i] <= minV + EPS).map((i) => [i]);
      res = new Set();
      for (const out of outs) {
        const r = from(live.filter((i) => !out.includes(i)));
        if (!r) return null;
        r.forEach((w) => res.add(w));
      }
    }
    memo.set(key, res);
    return res;
  };
  const r = from([...Array(profile.n).keys()]);
  return r ? [...r].sort((a, b) => a - b) : null;
}

// The largest group (two or more) of lowest candidates whose combined tally is below every other candidate's,
// in file order; null if there is none. Never everyone but one: that one would already have a majority.
export function batchGroup(t, live) {
  const order = [...live].sort((a, b) => t[a] - t[b] || b - a);
  let sum = 0, best = 0;
  for (let j = 1; j < order.length; j++) {
    sum += t[order[j - 1]];
    if (sum < t[order[j]] - EPS) best = j;
  }
  return best >= 2 ? order.slice(0, best).sort((a, b) => a - b) : null;
}
