// Normalized preference profile.
//
// Every ballot becomes a weak order over *all* candidates: the tiers it lists, followed by an
// implicit bottom tier holding every candidate the ballot does not mention.
// Candidates are referred to by index (0..n-1) internally.

export function buildProfile(parsed) {
  const cands = parsed.candidates;
  const n = cands.length;
  const index = new Map(cands.map((c, i) => [c.id, i]));

  const ballots = parsed.ballots.map((b) => {
    const rank = new Array(n).fill(b.tiers.length); // unlisted -> implicit bottom tier
    const listed = new Array(n).fill(false);
    b.tiers.forEach((tier, r) => tier.forEach((id) => { const i = index.get(id); rank[i] = r; listed[i] = true; }));
    return { count: b.count, tiers: b.tiers.map((t) => t.map((id) => index.get(id))), rank, listed };
  });

  // Voter types: ballots with the same weak order (after normalizing ranks), counts merged.
  const typeMap = new Map();
  for (const b of ballots) {
    const rank = denseRanks(b.rank);
    const key = rank.join(',');
    let t = typeMap.get(key);
    if (!t) { t = makeType(rank); typeMap.set(key, t); }
    t.count += b.count;
  }
  const types = [...typeMap.values()].filter((t) => t.count > 0);

  const total = ballots.reduce((s, b) => s + b.count, 0);
  const strict = types.every((t) => t.tiers.every((tier) => tier.length === 1));

  return { n, cands, index, ballots, types, total, strict };
}

function denseRanks(rank) {
  const vals = [...new Set(rank)].sort((a, b) => a - b);
  const m = new Map(vals.map((v, i) => [v, i]));
  return rank.map((r) => m.get(r));
}

function makeType(rank) {
  const nT = rank.length ? Math.max(...rank) + 1 : 0;
  const tiers = Array.from({ length: nT }, () => []);
  rank.forEach((r, i) => tiers[r].push(i));
  return {
    count: 0,
    rank,
    tiers,                           // full weak order incl. implicit bottom tier
    top: tiers[0] ?? [],
    bottom: tiers[nT - 1] ?? [],
    allIndifferent: nT <= 1,
  };
}

export const prefers = (t, a, b) => t.rank[a] < t.rank[b];
export const indifferent = (t, a, b) => t.rank[a] === t.rank[b];

// Human-readable weak order using candidate ids, e.g. "A > B = C > D".
export function typeLabel(profile, t) {
  return t.tiers.map((tier) => tier.map((i) => profile.cands[i].id).join(' = ')).join(' > ');
}

// Indices of max entries (within eps) of an array, optionally restricted to a subset.
export function argmaxSet(vals, among = null, eps = 1e-9) {
  const idx = among ?? vals.map((_, i) => i);
  if (!idx.length) return [];
  const m = Math.max(...idx.map((i) => vals[i]));
  return idx.filter((i) => vals[i] >= m - eps);
}
