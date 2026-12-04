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
// Elimination ties: lowest tally in the most recent earlier round that separates them, then last in file order.
export function irv(profile) {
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
    const round = { tallies: t, exhausted, continuing: live, eliminated: null };
    rounds.push(round);

    const leaders = argmaxSet(t, live);
    if (live.length === 1 || (leaders.length === 1 && t[leaders[0]] > active / 2 + EPS)) { winners = leaders; break; }
    if (live.length === 2) { winners = leaders; break; }

    const minV = Math.min(...live.map((i) => t[i]));
    let losers = live.filter((i) => t[i] <= minV + EPS);
    if (losers.length > 1) {
      tieBreakUsed = true;
      for (let r = rounds.length - 2; r >= 0 && losers.length > 1; r--) {
        const rt = rounds[r].tallies;
        const m = Math.min(...losers.map((i) => rt[i]));
        losers = losers.filter((i) => rt[i] <= m + EPS);
      }
      if (losers.length > 1) losers = [Math.max(...losers)];
    }
    round.eliminated = losers[0];
    continuing.delete(losers[0]);
  }
  return { rounds, winners, tieBreakUsed };
}
