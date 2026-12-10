// IRV monotonicity failures.
//
// Three kinds of change, each on some voters' ballots:
//  - up:   the IRV winner W is moved higher, and W loses.
//  - down: a losing candidate L is moved lower (or off the ballot), and L wins.
//  - pass: other candidates are moved higher, each past L on a ballot that ranked L, and L wins. L is lowered
//          here too, but the jumping candidate also passes whoever else it jumps over. This is the looser reading
//          of "ranking L lower". Different ballots may move different candidates. The jumping candidate never
//          gains on W (that would simply be voting against the winner).
// Only the moved candidate changes place; everyone else keeps their order.
//
// Rank limit. If every ballot in the file ranks at most r < n candidates, changed ballots are held to r ranks:
// a candidate added to a full ballot bumps the ballot's last choice off.
//
// Search. Take a round of the actual count in which m candidates remain (the "stage" S). From then on a
// ballot only matters through its ranking of S (its "pattern"). For each job (kind, moved candidate, target):
//  - one pattern at a time: the smallest k that flips the result, for each way of moving the candidate.
//    Along a fixed elimination path every tally is linear in k, so only the values of k where a comparison
//    crosses need checking. Exact, and right for small elections.
//  - mixed patterns (small stages only): for every way the count could end (an elimination order, then a
//    majority or the final two-way round), a linear program finds the
//    fewest changed ballots, across patterns, that produce it, in whole ballots (a small branch and bound).
// Every hit is then applied to real ballots and confirmed by recounting the whole election.
// The k reported is the fewest voters the search found, not a proven minimum.
//
// Ties. A result counts only if it doesn't depend on how an elimination tie is broken: every way of breaking
// it must give the same winner (both in the search and in the recount). The check is skipped when the actual
// winner depends on a tie-break. Counts use the same batch-elimination rule as the actual count (base.batch).

import { irv, irvOutcomes } from './simple.js';
import { lpMinimize } from '../lp.js';

const EPS = 1e-9;
const SWEEP_BUDGET = 200000; // ballot moves examined per stage
const LP_MAX_STAGE = 5;      // mixed search: stages of at most this many candidates…
const LP_MAX_VARS = 400;     // …with at most this many variables per linear program…
const LP_MAX_SOLVES = 1500;  // …and at most this many programs per election (last rounds first)
const BB_MAX_NODES = 24;     // branch-and-bound nodes per way the count could end

export function irvMonotonicity(profile, base = irv(profile), { rankLimit = true } = {}) {
  const { n } = profile;
  const longest = Math.max(0, ...profile.ballots.filter((b) => b.count > 0).map((b) => b.tiers.length));
  const limit = rankLimit && longest < n ? longest : Infinity;
  const out = {
    winner: null, majority: false, stages: [], full: false, upward: [], downward: [], skipped: null,
    limit: Number.isFinite(limit) ? limit : null, longest,
  };
  if (base.winners.length !== 1) { out.skipped = 'tie'; return out; }
  // A failure must not depend on how a tie is broken; when the actual winner does, nearly every change would too.
  const possible = irvOutcomes(profile, { batch: base.batch });
  if (!possible || possible.length !== 1) { out.skipped = 'tiebreak'; return out; }
  const W = base.winners[0];
  out.winner = W;
  const r0 = base.rounds[0];
  const active0 = r0.continuing.reduce((s, i) => s + r0.tallies[i], 0);
  if (r0.tallies[W] > active0 / 2 + EPS) { out.majority = true; return out; }

  const elimRound = new Array(n).fill(Infinity);
  base.rounds.forEach((rd, r) => rd.eliminated.forEach((c) => { elimRound[c] = r; }));
  // Stages: who is left before each elimination. A batch is taken one at a time here; eliminating one by one
  // passes through those sets (lowest first, any order among ties) and picks the same winner.
  const stageSets = [];
  for (const rd of base.rounds) {
    let S = rd.continuing;
    stageSets.push(S);
    for (const c of [...rd.eliminated].sort((a, b) => rd.tallies[a] - rd.tallies[b]).slice(0, -1)) { S = S.filter((x) => x !== c); stageSets.push(S); }
  }

  const hits = [];
  const sweepBest = new Map(); // key → fewest voters a confirmed one-pattern sweep needed
  const lpBudget = { left: LP_MAX_SOLVES };
  for (const S of stageSets.reverse()) {
    if (S.length < 3) continue;
    const stage = makeStage(profile, S, W, limit, base.batch);
    if (!stage) break; // too much work from here back
    out.stages.push(S.length);
    for (const hit of sweepStage(stage).sort((a, b) => a.k - b.k)) {
      hits.push(hit);
      const key = hitKey(hit);
      if (hit.k < (sweepBest.get(key) ?? Infinity) && confirm(profile, base, hit, elimRound, limit)) sweepBest.set(key, hit.k);
    }
    if (S.length <= LP_MAX_STAGE) hits.push(...mixStage(stage, sweepBest, lpBudget));
  }
  out.full = out.stages.includes(n);

  // Confirm by full recount, fewest voters first; keep the best per (kind, new winner or target).
  const best = new Map();
  for (const hit of hits.sort((a, b) => a.k - b.k || a.parts.length - b.parts.length || a.S.length - b.S.length)) {
    const key = hitKey(hit);
    if (best.has(key)) continue;
    const v = confirm(profile, base, hit, elimRound, limit);
    if (v) best.set(key, v);
  }
  const found = [...best.values()].sort((a, b) => a.k - b.k);
  out.upward = found.filter((x) => x.kind === 'up');
  // The looser reading is only worth showing where it needs fewer voters than a strict lowering.
  const strictK = new Map(found.filter((x) => x.kind === 'down').map((x) => [x.cand, x.k]));
  out.downward = found.filter((x) => x.kind === 'down' || (x.kind === 'pass' && x.k < (strictK.get(x.cand) ?? Infinity)))
    .sort((a, b) => a.cand - b.cand || (a.kind === 'down' ? -1 : 1));
  return out;
}

// Results are reported per new winner (up) or per target (down, pass).
const hitKey = (hit) => (hit.job.kind === 'up' ? `up:${hit.newWinner}` : `${hit.job.kind}:${hit.job.target}`);

// ---------- stage setup ----------

const restrict = (tiers, inS) => tiers.map((t) => t.filter(inS)).filter((t) => t.length);
const keyOf = (tiers) => tiers.map((t) => [...t].sort((x, y) => x - y).join(',')).join('>');

function makeStage(profile, S, W, limit, batch) {
  const local = new Map(S.map((c, i) => [c, i]));
  const inS = (c) => local.has(c);
  const map = new Map();
  for (const b of profile.ballots) {
    if (!b.count) continue;
    const tiers = restrict(b.tiers, inS);
    const key = keyOf(tiers);
    let p = map.get(key);
    if (!p) { p = { tiers, key, count: 0, ballots: [] }; map.set(key, p); }
    p.count += b.count;
    p.ballots.push(b);
  }
  const all = [...map.values()];
  const patterns = all.filter((p) => p.tiers.length); // exhausted by this stage: nothing to move

  const jobs = [{ kind: 'up', mover: W, target: W }];
  for (const L of S) {
    if (L === W) continue;
    jobs.push({ kind: 'down', mover: L, target: L });
    jobs.push({ kind: 'pass', mover: null, target: L }); // any candidate but W may jump past L
  }

  // Options: (pattern, moved candidate, move, resulting pattern), each with the real ballots it applies to.
  // Built once per moved candidate; each job then picks the options that fit it.
  let work = 0;
  for (const p of patterns) work += p.ballots.length;
  if (work * S.length * (S.length + 1) > SWEEP_BUDGET) return null;
  const options = [];
  for (const p of patterns) {
    for (const c of S) {
      for (const mv of movesFor(S, p.tiers, c)) {
        const groups = new Map();
        for (const b of p.ballots) {
          const to = restrict(moveOnBallot(b.tiers, c, mv, limit), inS);
          const key = keyOf(to);
          if (key === p.key) continue; // the rank limit undid the move
          let g = groups.get(key);
          if (!g) { g = { mover: c, kind: mv.kind, passes: mv.passes, gains: mv.gains, pattern: p, move: mv, to, count: 0, ballots: [] }; groups.set(key, g); }
          g.count += b.count;
          g.ballots.push(b);
        }
        options.push(...groups.values());
      }
    }
  }
  for (const job of jobs) {
    job.options = options.filter((o) => (job.kind === 'pass'
      ? o.kind === 'raise' && o.mover !== W && o.passes.has(job.target) && !o.gains.has(W) // never at the winner's expense
      : o.mover === job.mover && o.kind === (job.kind === 'up' ? 'raise' : 'lower')));
  }

  const cache = new Map();
  // Tallies (indexed by position in S) when the candidates in bitmask C continue.
  const tally = (C) => {
    let t = cache.get(C);
    if (!t) { t = new Float64Array(S.length); for (const p of all) addVote(t, p.tiers, C, local, p.count); cache.set(C, t); }
    return t;
  };
  // Tallies are multiples of 1/L, L the lcm of tie sizes, so "strictly ahead" means "ahead by at least 1/L".
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let L = 1;
  for (const p of all) for (const t of p.tiers) L = (L * t.length) / gcd(L, t.length);
  for (const o of options) for (const t of o.to) L = (L * t.length) / gcd(L, t.length);
  return { S, W, batch, local, jobs, tally, full: (1 << S.length) - 1, unit: L <= 5040 ? 1 / L : 1e-4 };
}

function addVote(t, tiers, C, local, w) {
  for (const tier of tiers) {
    const live = tier.filter((c) => C & (1 << local.get(c)));
    if (live.length) { for (const c of live) t[local.get(c)] += w / live.length; return; }
  }
}

// Change in tallies (continuing set C) per ballot moved from `from` to `to`.
function slopeOf(stage, from, to, C) {
  const s = new Float64Array(stage.S.length);
  addVote(s, to, C, stage.local, 1);
  addVote(s, from, C, stage.local, -1);
  return s;
}

// Same, cached on the option.
function optionSlope(stage, opt, C) {
  opt.slopes ??= new Map();
  let s = opt.slopes.get(C);
  if (!s) { s = slopeOf(stage, opt.pattern.tiers, opt.to, C); opt.slopes.set(C, s); }
  return s;
}

// Does the stage result w count as a failure for this job?
const isFailure = (job, w, W) => (job.kind === 'up' ? w !== W : w === job.target);

// ---------- moves ----------

const rankOf = (ts) => { const r = new Map(); ts.forEach((t, i) => t.forEach((x) => r.set(x, i))); return r; };
// > 0: a above b. Unlisted candidates share the bottom.
const above = (rk, len, a, b) => Math.sign((rk.get(b) ?? len) - (rk.get(a) ?? len));

// Every pure raise or lowering of candidate c within a pattern (as its own tier at each gap, or dropped).
// passes: candidates the voter ranked that c goes from not above to above (used by the pass jobs);
// gains: every candidate c improves against, ranked or not.
function movesFor(S, tiers, c) {
  const before = rankOf(tiers);
  const rest = tiers.map((t) => t.filter((x) => x !== c)).filter((t) => t.length);
  const options = [];
  for (let j = 0; j <= rest.length; j++) options.push({ gap: j, tiers: [...rest.slice(0, j), [c], ...rest.slice(j)] });
  if (before.has(c)) options.push({ gap: null, tiers: rest });
  const res = [];
  for (const o of options) {
    const after = rankOf(o.tiers);
    let up = false, down = false;
    const passes = new Set(), gains = new Set();
    for (const x of S) {
      if (x === c) continue;
      const a = above(before, tiers.length, c, x), b = above(after, o.tiers.length, c, x);
      if (b > a) { up = true; gains.add(x); if (a <= 0 && b > 0 && before.has(x)) passes.add(x); } else if (b < a) down = true;
    }
    if (up !== down) res.push({ ...o, rest, kind: up ? 'raise' : 'lower', passes, gains });
  }
  return res;
}

// ---------- one pattern at a time: exact sweep over k ----------

function sweepStage(stage) {
  const hits = [];
  for (const job of stage.jobs) {
    for (const opt of job.options) {
      const r = smallestK(stage, opt, job);
      if (r) hits.push({ job, k: r.k, newWinner: stage.S[r.winner], S: stage.S, parts: [{ option: opt, k: r.k }] });
    }
  }
  return hits;
}

function smallestK(stage, opt, job) {
  const slope = (C) => optionSlope(stage, opt, C);
  let k = 1;
  for (let guard = 0; k <= opt.count && guard < 10000; guard++) {
    const r = runAt(stage, slope, k);
    if (!r.ambiguous && isFailure(job, stage.S[r.winner], stage.W)) return { k, winner: r.winner };
    if (!Number.isFinite(r.next)) return null;
    k = Math.max(k + 1, Math.ceil(r.next - EPS)); // a whole-number crossing is itself checked (a tie there may not matter)
  }
  return null;
}

// Counts the stage with k ballots moved, the way irv() does (batch elimination if stage.batch).
// Returns the winner (index in S), or ambiguous if it depends on how a tie is broken (every way is followed), and
// `next`: the first k past which some comparison on any followed path changes sign (the loop resumes there).
function runAt(stage, slope, k) {
  const m = stage.S.length;
  let next = Infinity, steps = 0;
  // d (with slope ds per ballot) is a comparison now; note where it changes sign. Equal now and moving apart:
  // the next whole k already differs.
  const watch = (d, ds) => {
    if (Math.abs(d) <= EPS) { if (Math.abs(ds) > EPS) next = Math.min(next, k); }
    else if (d > 0 ? ds < -EPS : ds > EPS) next = Math.min(next, k + Math.abs(d / ds));
  };
  const memo = new Map();
  const from = (C) => { // winner from continuing set C, or -1 if it depends on a tie-break
    if (!memo.has(C)) memo.set(C, ++steps > 2000 ? -1 : step(C));
    return memo.get(C);
  };
  const step = (C) => {
    const live = [];
    for (let i = 0; i < m; i++) if (C & (1 << i)) live.push(i);
    const b = stage.tally(C), sl = slope(C);
    const t = live.map((i) => b[i] + k * sl[i]), s = live.map((i) => sl[i]);
    const n = live.length;
    // A majority of the votes still in play ends the count (later ties among the rest don't matter).
    const half = t.reduce((u, v) => u + v, 0) / 2, halfSlope = s.reduce((u, v) => u + v, 0) / 2;
    let x = 0;
    for (let q = 0; q < n; q++) { if (n > 2) watch(t[q] - half, s[q] - halfSlope); if (t[q] > t[x]) x = q; }
    if (n > 2 && t[x] - half > EPS) return live[x];
    if (n === 2) {
      const [w, l] = t[0] >= t[1] ? [0, 1] : [1, 0];
      watch(t[w] - t[l], s[w] - s[l]);
      return t[w] - t[l] <= EPS ? -1 : live[w];
    }
    let e = 0;
    for (let q = 1; q < n; q++) if (t[q] < t[e]) e = q;
    if (stage.batch) {
      // Who is in the batch depends on the order of everyone and on each running total against the next one.
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) watch(t[p] - t[q], s[p] - s[q]);
      const order = [...Array(n).keys()].sort((p, q) => t[p] - t[q]);
      let sum = 0, sumS = 0, group = 0;
      for (let j = 1; j < n; j++) {
        sum += t[order[j - 1]]; sumS += s[order[j - 1]];
        const d = t[order[j]] - sum;
        watch(d, s[order[j]] - sumS);
        if (d > EPS) group = j;
      }
      if (group >= 2) { let D = C; for (let j = 0; j < group; j++) D &= ~(1 << live[order[j]]); return from(D); }
    } else {
      for (let q = 0; q < n; q++) if (q !== e) watch(t[q] - t[e], s[q] - s[e]);
    }
    // A tie for last: follow every way of breaking it; the result stands only if they all agree.
    const tied = live.filter((_, q) => t[q] - t[e] <= EPS);
    let w = null;
    for (const c of tied) {
      const r = from(C & ~(1 << c));
      if (r === -1 || (w !== null && r !== w)) return -1;
      w = r;
    }
    return w;
  };
  const w = from(stage.full);
  return w === -1 ? { ambiguous: true, next } : { winner: w, next };
}

// ---------- mixed patterns: one linear program per job and way the count could end ----------

function mixStage(stage, sweepBest, budget) {
  const { S, W } = stage;
  const m = S.length;
  const hits = [];
  for (const job of stage.jobs) {
    const vars = job.options;
    if (vars.length < 2 || vars.length > LP_MAX_VARS) continue; // one option is already covered by the sweep
    const caps = [...new Set(vars.map((v) => v.pattern))];
    for (const { prefix, w } of endings(m)) {
      if (!isFailure(job, S[w], W)) continue;
      // A mix changes at least two ballots, so it can't beat a sweep that already needs two or fewer.
      if ((sweepBest.get(hitKey({ job, newWinner: S[w] })) ?? Infinity) <= 2) continue;
      const parts = solveOrder(stage, vars, caps, prefix, w, budget);
      if (parts) hits.push({ job, k: parts.reduce((s, x) => s + x.k, 0), newWinner: S[w], S, parts });
    }
  }
  return hits;
}

// Every way a count can end: candidates eliminated in order (prefix), then w wins, either the final two-way
// round or with a majority while more remain.
function* endings(m) {
  const all = [...Array(m).keys()];
  for (const w of all) {
    const go = function* (prefix) {
      yield { prefix: [...prefix], w };
      if (prefix.length === m - 2) return;
      for (const e of all) if (e !== w && !prefix.includes(e)) { prefix.push(e); yield* go(prefix); prefix.pop(); }
    };
    yield* go([]);
  }
}

// Eliminate prefix in order (indices into S), then w wins. Returns integer parts or null.
function solveOrder(stage, vars, caps, prefix, w, budget) {
  const m = stage.S.length;
  const cons = []; // { d0, a[] }: need d0 + a·x > 0
  let C = stage.full;
  const slopesAt = (C) => vars.map((v) => optionSlope(stage, v, C));
  for (const e of prefix) {
    const base = stage.tally(C), slopes = slopesAt(C);
    for (let i = 0; i < m; i++) {
      if (!(C & (1 << i)) || i === e) continue;
      cons.push({ d0: base[i] - base[e], a: slopes.map((s) => s[i] - s[e]) });
    }
    C &= ~(1 << e);
  }
  { // w beats everyone left combined: a majority (or, with two left, simply more votes)
    const base = stage.tally(C), slopes = slopesAt(C);
    let d0 = base[w];
    const a = slopes.map((s) => s[w]);
    for (let i = 0; i < m; i++) {
      if (!(C & (1 << i)) || i === w) continue;
      d0 -= base[i];
      slopes.forEach((s, j) => { a[j] -= s[i]; });
    }
    cons.push({ d0, a });
  }
  // Quick out: some comparison can't be won even by changing every available ballot.
  if (cons.some((q) => q.d0 + q.a.reduce((s, a, j) => s + Math.max(0, a) * vars[j].count, 0) <= EPS)) return null;
  const capRows = [
    ...caps.map((p) => ({ a: vars.map((v) => (v.pattern === p ? 1 : 0)), type: '<=', rhs: p.count })),
    // An option needs its own cap only when the rank limit split its pattern's ballots.
    ...vars.flatMap((v, j) => (v.count < v.pattern.count ? [{ a: vars.map((_, i) => (i === j ? 1 : 0)), type: '<=', rhs: v.count }] : [])),
  ];
  // Cost: one per ballot, plus a tiny penalty for each comparison a move works against. Among equally
  // small plans this prefers ballots whose change does nothing but the intended work.
  const cost = vars.map((_, j) => 1 + 1e-4 * cons.reduce((s, q) => s + Math.max(0, -q.a[j]), 0));
  const holds = (x) => cons.every((q) => q.d0 + q.a.reduce((s, a, j) => s + a * x[j], 0) > EPS);
  const trim = (x) => { // drop single ballots while the plan still works (most expensive moves first)
    const byCost = x.map((_, j) => j).sort((a, b) => cost[b] - cost[a]);
    for (let changed = true; changed;) {
      changed = false;
      for (const j of byCost) {
        if (!x[j]) continue;
        x[j]--;
        if (x.some((v) => v > 0) && holds(x)) changed = true; else x[j]++;
      }
    }
    return vars.map((v, j) => ({ option: v, k: x[j] })).filter((part) => part.k > 0);
  };
  const unit = (j, type, rhs) => ({ a: vars.map((_, i) => (i === j ? 1 : 0)), type, rhs });

  // Whole ballots: a small branch and bound. For whole-ballot plans, being ahead by stage.unit is the same as
  // being strictly ahead (see makeStage), and it keeps the LP's corners on whole numbers more often.
  const strict = cons.map((q) => ({ a: q.a, type: '>=', rhs: stage.unit - q.d0 }));
  let best = null;
  const stack = [[]];
  for (let nodes = 0; stack.length && nodes < BB_MAX_NODES; nodes++) {
    const bounds = stack.pop();
    if (budget.left-- <= 0) break;
    const sol = lpMinimize(cost, [...strict, ...capRows, ...bounds]);
    if (!sol || (best && sol.value >= best.value - 1e-9)) continue;
    const j = sol.x.findIndex((v) => Math.abs(v - Math.round(v)) > 1e-7);
    if (j === -1) { best = { x: sol.x.map((v) => Math.round(v)), value: sol.value }; continue; }
    stack.push([...bounds, unit(j, '>=', Math.ceil(sol.x[j]))], [...bounds, unit(j, '<=', Math.floor(sol.x[j]))]);
  }
  if (best && holds(best.x)) return trim(best.x);
  if (stack.length === 0 && !best) return null; // searched to the end: no whole-ballot plan

  // Too big to finish: round a widened LP up instead, and trim.
  for (const margin of [0.5, 2, 8]) {
    if (budget.left-- <= 0) return null;
    const sol = lpMinimize(cost, [...cons.map((q) => ({ a: q.a, type: '>=', rhs: margin - q.d0 })), ...capRows]);
    if (!sol) return null;
    const x = sol.x.map((v, j) => Math.min(vars[j].count, Math.ceil(v - 1e-7)));
    for (const p of caps) { // rounding up may overfill a pattern
      let over = vars.reduce((s, v, j) => s + (v.pattern === p ? x[j] : 0), 0) - p.count;
      for (let j = 0; over > 0 && j < vars.length; j++) if (vars[j].pattern === p && x[j] > 0) { const d = Math.min(x[j], over); x[j] -= d; over -= d; }
    }
    if (x.some((v) => v > 0) && holds(x)) return trim(x);
  }
  return null;
}

// ---------- applying a hit to real ballots ----------

// Moves candidate c on one full ballot to the place mv gives it among S, then applies the rank limit.
function moveOnBallot(tiers, c, mv, limit) {
  const rest = tiers.map((t) => t.filter((x) => x !== c)).filter((t) => t.length);
  if (mv.gap === null) return rest;
  const at = (x) => rest.findIndex((t) => t.includes(x));
  const pos = mv.kind === 'raise'
    ? (mv.gap < mv.rest.length ? at(mv.rest[mv.gap][0]) : at(mv.rest[mv.rest.length - 1][0]) + 1)
    : at(mv.rest[mv.gap - 1][0]) + 1;
  const out = [...rest.slice(0, pos), [c], ...rest.slice(pos)];
  return out.length > limit ? out.slice(0, limit) : out;
}

// Round from which a ballot counts for someone in S. Ballots that join late disturb fewer earlier rounds.
function entryRound(b, S, elimRound) {
  let r = 0;
  for (const t of b.tiers) {
    if (t.some((c) => S.includes(c))) break;
    for (const c of t) r = Math.max(r, elimRound[c] + 1);
  }
  return r;
}

function applyHit(profile, hit, elimRound, order, limit) {
  const take = new Map(); // ballot → [{ q, option }]
  const used = (b) => (take.get(b) ?? []).reduce((s, x) => s + x.q, 0);
  for (const part of hit.parts) {
    const pick = [...part.option.ballots].sort((a, b) => order * (entryRound(b, hit.S, elimRound) - entryRound(a, hit.S, elimRound)));
    let left = part.k;
    for (const b of pick) {
      if (left <= 0) break;
      const q = Math.min(b.count - used(b), left);
      if (q <= 0) continue;
      if (!take.has(b)) take.set(b, []);
      take.get(b).push({ q, option: part.option });
      left -= q;
    }
    if (left > 0) return null; // options overlapping on the same ballots ran out
  }
  const ballots = [];
  const changes = [];
  for (const b of profile.ballots) {
    const list = take.get(b) ?? [];
    const q = list.reduce((s, x) => s + x.q, 0);
    if (b.count - q > 0) ballots.push(q ? { ...b, count: b.count - q } : b);
    for (const { q: qq, option } of list) {
      const tiers = moveOnBallot(b.tiers, option.mover, option.move, limit);
      ballots.push({ count: qq, tiers });
      changes.push({ count: qq, from: b.tiers, to: tiers, mover: option.mover });
    }
  }
  return { ballots, changes };
}

function confirm(profile, base, hit, elimRound, limit) {
  const W = base.winners[0];
  for (const order of [1, -1]) {
    const applied = applyHit(profile, hit, elimRound, order, limit);
    if (!applied) continue;
    const changed = { ...profile, ballots: applied.ballots };
    // The result must not depend on how a tie is broken: every way of breaking one gives the same winner.
    const possible = irvOutcomes(changed, { batch: base.batch });
    if (!possible || possible.length !== 1) continue;
    const after = irv(changed, { batch: base.batch });
    const w = possible[0];
    if (!isFailure(hit.job, w, W)) continue;
    return {
      kind: hit.job.kind, cand: hit.job.target, k: hit.k, newWinner: w, S: hit.S,
      movers: [...new Set(applied.changes.map((c) => c.mover))].sort((a, b) => a - b),
      changes: applied.changes, after, ballots: applied.ballots, // ballots: the whole election after the change
    };
  }
  return null;
}
