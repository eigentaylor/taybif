// Pairwise matrix and Condorcet methods. Every method returns
//   { ranking: [[i...], ...] (tiers, best first), winners: [i...], notes: [string] , ... }

export function pairwise(profile) {
  const { n } = profile;
  const P = Array.from({ length: n }, () => new Array(n).fill(0));
  for (const b of profile.ballots) {
    for (let a = 0; a < n; a++) for (let c = 0; c < n; c++) if (b.rank[a] < b.rank[c]) P[a][c] += b.count;
  }
  return P;
}

export function condorcetWinner(P) {
  const n = P.length;
  for (let a = 0; a < n; a++) {
    let ok = true;
    for (let b = 0; b < n && ok; b++) if (a !== b && !(P[a][b] > P[b][a])) ok = false;
    if (ok) return a;
  }
  return null;
}

export function condorcetLoser(P) {
  const n = P.length;
  if (n < 2) return null;
  for (let a = 0; a < n; a++) {
    let ok = true;
    for (let b = 0; b < n && ok; b++) if (a !== b && !(P[a][b] < P[b][a])) ok = false;
    if (ok) return a;
  }
  return null;
}

// Smith set: smallest set whose members all beat-or-tie... we use the standard "beats" definition:
// the smallest nonempty set S such that every member of S beats every non-member.
export function smithSet(P) {
  const n = P.length;
  // Copeland-style ordering then grow: candidates sorted by wins; take minimal dominating prefix.
  const wins = [...Array(n).keys()].map((a) => P[a].reduce((s, v, b) => s + (a !== b && v > P[b][a] ? 1 : 0), 0));
  const order = [...Array(n).keys()].sort((a, b) => wins[b] - wins[a] || a - b);
  for (let k = 1; k <= n; k++) {
    const S = order.slice(0, k);
    const rest = order.slice(k);
    if (S.every((a) => rest.every((b) => P[a][b] > P[b][a]))) return S.sort((a, b) => a - b);
  }
  return order;
}

// Peel a strict partial order (better(a,b) true if a is above b) into tiers.
function peel(n, better) {
  const left = new Set([...Array(n).keys()]);
  const tiers = [];
  while (left.size) {
    const tier = [...left].filter((a) => ![...left].some((b) => b !== a && better(b, a)));
    if (!tier.length) { tiers.push([...left]); break; } // shouldn't happen for acyclic relations
    tiers.push(tier);
    tier.forEach((a) => left.delete(a));
  }
  return tiers;
}

// Ranked Pairs (Tideman), margins. Pairs sorted by margin, then winning votes, then file order.
export function rankedPairs(P) {
  const n = P.length;
  const pairs = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const m = P[a][b] - P[b][a];
    if (m > 0) pairs.push({ a, b, margin: m, wv: P[a][b] });
  }
  pairs.sort((x, y) => y.margin - x.margin || y.wv - x.wv || x.a - y.a || x.b - y.b);
  const adj = Array.from({ length: n }, () => new Set());
  const reach = (s, t) => { // is t reachable from s?
    const st = [s], seen = new Set([s]);
    while (st.length) { const u = st.pop(); if (u === t) return true; for (const v of adj[u]) if (!seen.has(v)) { seen.add(v); st.push(v); } }
    return false;
  };
  const log = [];
  for (const p of pairs) {
    const locked = !reach(p.b, p.a);
    if (locked) adj[p.a].add(p.b);
    log.push({ ...p, locked });
  }
  // The processing order of equally strong pairs only matters if one of them was skipped:
  // if every pair in a group was locked, any order would have locked them all.
  const sameKey = (x, y) => x.margin === y.margin && x.wv === y.wv;
  const tieBreakUsed = log.some((p) => !p.locked && log.some((q) => q !== p && sameKey(p, q)));
  const closure = (a, b) => reach(a, b) && a !== b;
  const ranking = peel(n, closure);
  return {
    ranking, winners: ranking[0], pairs: log,
    notes: tieBreakUsed ? ['Some equally strong pairs conflicted; they were processed in candidate file order, which affected the ranking.'] : [],
  };
}

// Schulze (winning votes).
export function schulze(P) {
  const n = P.length;
  const p = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i !== j && P[i][j] > P[j][i] ? P[i][j] : 0)));
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (i !== k) for (let j = 0; j < n; j++) {
    if (j !== i && j !== k) p[i][j] = Math.max(p[i][j], Math.min(p[i][k], p[k][j]));
  }
  const ranking = peel(n, (a, b) => p[a][b] > p[b][a]);
  return { ranking, winners: ranking[0], strengths: p, notes: [] };
}

// Minimax (margins): rank by the size of each candidate's worst pairwise defeat (smaller is better).
export function minimax(P) {
  const n = P.length;
  const worst = [...Array(n).keys()].map((a) => {
    let w = -Infinity;
    for (let b = 0; b < n; b++) if (b !== a) w = Math.max(w, P[b][a] - P[a][b]);
    return n > 1 ? w : 0;
  });
  return { ranking: tiersByScore(worst, false), winners: tiersByScore(worst, false)[0], scores: worst, scoreLabel: 'worst margin', notes: [] };
}

// Copeland: 1 point per pairwise win, 1/2 per pairwise tie.
export function copeland(P) {
  const n = P.length;
  const s = [...Array(n).keys()].map((a) => {
    let v = 0;
    for (let b = 0; b < n; b++) if (b !== a) v += P[a][b] > P[b][a] ? 1 : P[a][b] === P[b][a] ? 0.5 : 0;
    return v;
  });
  const ranking = tiersByScore(s, true);
  return { ranking, winners: ranking[0], scores: s, scoreLabel: 'Copeland score', notes: [] };
}

function tiersByScore(s, highIsGood) {
  const vals = [...new Set(s)].sort((a, b) => (highIsGood ? b - a : a - b));
  return vals.map((v) => s.map((x, i) => [x, i]).filter(([x]) => x === v).map(([, i]) => i));
}

export const CONDORCET_METHODS = {
  rp: { name: 'Ranked Pairs', run: rankedPairs },
  schulze: { name: 'Schulze', run: schulze },
  minimax: { name: 'Minimax (margins)', run: minimax },
  copeland: { name: 'Copeland', run: copeland },
};
