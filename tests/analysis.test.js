import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseABIF } from '../js/abif.js';
import { buildProfile } from '../js/profile.js';
import { plurality, irv, irvOutcomes, irvFlows, EXHAUSTED, batchGroup, borda } from '../js/methods/simple.js';
import { pairwise, condorcetWinner, condorcetLoser, rankedPairs, schulze, minimax, copeland } from '../js/methods/condorcet.js';
import { analyzeCSP, cspBallot, leaderBallot, pollAssumptionBallot, DEFAULT_SETTINGS } from '../js/approval.js';
import { pollDynamics, nextPolls, STRATEGIES } from '../js/leader.js';
import { EXAMPLES } from '../js/examples.js';
import { irvMonotonicity } from '../js/methods/monotonicity.js';
import { lpMinimize } from '../js/lp.js';

const ex = (id) => EXAMPLES.find((e) => e.id === id).abif;
const load = (text) => {
  const parsed = parseABIF(text);
  assert.deepEqual(parsed.errors, []);
  const profile = buildProfile(parsed);
  const ids = (arr) => arr.map((i) => profile.cands[i].id).sort();
  const idx = (id) => profile.index.get(id);
  return { parsed, profile, ids, idx };
};

// ---------- parser ----------

test('parser: metadata, declarations, comments, quoting', () => {
  const p = parseABIF(`# header
{"title": "Demo"}
{version: "0.1"}   # trailing comment
=A:[Alpha Party]
B:"Beta # Group"
12: A > B = [C D] # note
5:
3:A/5, B/3, [C D]/0
`);
  assert.deepEqual(p.errors, []);
  assert.equal(p.meta.title, 'Demo');
  assert.equal(p.meta.version, '0.1');
  assert.deepEqual(p.candidates, [
    { id: 'A', name: 'Alpha Party' }, { id: 'B', name: 'Beta # Group' }, { id: 'C D', name: 'C D' },
  ]);
  assert.deepEqual(p.ballots.map((b) => [b.count, b.tiers]), [
    [12, [['A'], ['B', 'C D']]],
    [5, []],
    [3, [['A'], ['B']]], // score 0 = lowest rating, treated as unlisted
  ]);
});

test('parser: ballots may reference full names; errors carry line numbers', () => {
  const p = parseABIF(`=M:[Memphis, TN]
1:[Memphis, TN]>Nash
2:A>A
3 A>B
4:A,B
`);
  assert.deepEqual(p.ballots[0].tiers, [['M'], ['Nash']]);
  assert.deepEqual(p.errors.map((e) => e.line), [3, 4, 5]);
});

// ---------- classic methods ----------

test('Tennessee: plurality Memphis, IRV Knoxville, Condorcet Nashville', () => {
  const { profile, ids } = load(ex('tennessee'));
  assert.deepEqual(ids(plurality(profile).winners), ['Memph']);
  assert.deepEqual(ids(irv(profile).winners), ['Knox']);
  const P = pairwise(profile);
  assert.equal(profile.cands[condorcetWinner(P)].id, 'Nash');
  assert.equal(profile.cands[condorcetLoser(P)].id, 'Memph');
  for (const m of [rankedPairs, schulze, minimax, copeland]) assert.deepEqual(ids(m(P).winners), ['Nash']);
  assert.deepEqual(rankedPairs(P).ranking.map(ids), [['Nash'], ['Chat'], ['Knox'], ['Memph']]);
  assert.deepEqual(ids(borda(profile).winners), ['Nash']);
});

test('four-way: plurality D, IRV A, Borda B, Condorcet C', () => {
  const { profile, ids } = load(ex('four-way'));
  assert.deepEqual(ids(plurality(profile).winners), ['D']);
  assert.deepEqual(ids(irv(profile).winners), ['A']);
  assert.deepEqual(ids(borda(profile).winners), ['B']);
  assert.equal(profile.cands[condorcetWinner(pairwise(profile))].id, 'C');
});

test('poll dynamics: LeGrand example has a leader-rule cycle beside a fixed point', () => {
  const { profile, idx } = load(ex('legrand-cycle'));
  assert.equal(condorcetWinner(pairwise(profile)), idx('B'));
  const d = pollDynamics(profile, DEFAULT_SETTINGS);
  const k = (L, C) => `${idx(L)}|${idx(C)}`;
  assert.deepEqual(d.fixed.map((nd) => nd.key), [k('B', 'C')]);
  const cycle = d.attractors.find((c) => c.length > 1);
  assert.deepEqual([...cycle].sort(), [k('A', 'B'), k('C', 'B'), k('D', 'B')].sort());
});

test('real-world and literature examples: plurality / IRV / Condorcet', () => {
  const cases = [
    // [id, plurality, IRV, Condorcet winner]
    ['ak2022special', 'Peltola', 'Peltola', 'Begich'],
    ['ak2022general', 'Peltola', 'Peltola', 'Peltola'],
    ['burlington2009', 'Wright', 'Kiss', 'Montroll'],
    ['oakland2022', 'Resnick', 'Hutchinson', null],
    ['sass', 'B', 'C', 'B'],
    ['tims1985', 'C', 'C', 'C'],
  ];
  for (const [id, plur, ir, cw] of cases) {
    const { profile, ids } = load(ex(id));
    assert.deepEqual(ids(plurality(profile).winners), [plur], `${id} plurality`);
    assert.deepEqual(ids(irv(profile).winners), [ir], `${id} IRV`);
    const c = condorcetWinner(pairwise(profile));
    assert.equal(c === null ? null : profile.cands[c].id, cw, `${id} Condorcet`);
  }
});

test('Brams–Sanver Example 3: fixed rules miss the Condorcet winner', () => {
  const { profile, ids } = load('6:a>b>c\n4:b>a>c\n4:b>c>a\n3:c>a>b\n');
  assert.deepEqual(ids(plurality(profile).winners), ['b']);
  assert.deepEqual(ids(rankedPairs(pairwise(profile)).winners), ['a']);
});

test('ties and truncation: Borda gives unlisted 0, ties half', () => {
  const { profile, idx } = load('=D:[D]\n1:A>B=C\n');
  const s = borda(profile).scores;
  // 3 listed + D unlisted. A: 3 below. B, C: 1 below (D) + 0.5 tie.
  assert.deepEqual([s[idx('A')], s[idx('B')], s[idx('C')], s[idx('D')]], [3, 1.5, 1.5, 0]);
});

test('IRV batch elimination: hopeless candidates go out together, same winner', () => {
  const { profile, ids } = load(ex('sass'));
  const b = irv(profile), q = irv(profile, { batch: false });
  assert.deepEqual(ids(b.rounds[0].eliminated), ['D', 'F', 'G']); // 1 + 1 + 1 < 4
  assert.ok(b.rounds[0].batch && !b.tieBreakUsed);
  assert.ok(q.tieBreakUsed && q.rounds.length === b.rounds.length + 2);
  for (const e of EXAMPLES) {
    const p = load(e.abif).profile;
    assert.deepEqual(irv(p).winners, irv(p, { batch: false }).winners, e.id);
  }
  assert.deepEqual(batchGroup([1, 2, 4, 10], [0, 1, 2, 3]), [0, 1, 2]); // the largest group: 1+2+4 = 7 < 10
  assert.deepEqual(batchGroup([1, 2, 4, 6], [0, 1, 2, 3]), [0, 1]); // 1+2 < 4, but 7 is not below 6
  assert.equal(batchGroup([1, 2, 3, 5], [0, 1, 2, 3]), null); // 1+2 = 3 is not fewer than 3, nor 6 than 5
});

test('IRV outcomes over every tie-break', () => {
  assert.deepEqual(load(ex('bs7')).ids(irvOutcomes(load(ex('bs7')).profile)), ['a', 'b', 'c']);
  assert.deepEqual(load(ex('sass')).ids(irvOutcomes(load(ex('sass')).profile, { batch: false })), ['C']);
});

test('IRV splits tied preferences and exhausts truncated ballots', () => {
  const { profile, ids } = load('=A:[A]\n=B:[B]\n=C:[C]\n4:A\n3:B=C\n2:C>B\n');
  const r = irv(profile);
  assert.deepEqual(r.rounds[0].tallies, [4, 1.5, 3.5]);
  assert.deepEqual(ids(r.rounds[0].eliminated), ['B']);
  assert.deepEqual(ids(r.winners), ['C']); // C: 3.5+1.5 = 5 > 4
});

test('IRV flows add up to each round\'s tallies', () => {
  const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
  const check = (profile, res, label) => {
    const flows = irvFlows(profile, res);
    assert.equal(flows.length, res.rounds.length - 1, label);
    flows.forEach((links, k) => {
      const [a, b] = [res.rounds[k], res.rounds[k + 1]];
      const out = new Map(), into = new Map();
      for (const l of links) {
        out.set(l.from, (out.get(l.from) ?? 0) + l.v);
        into.set(l.to, (into.get(l.to) ?? 0) + l.v);
        if (l.from !== EXHAUSTED && !a.eliminated.includes(l.from)) assert.equal(l.to, l.from, `${label}: survivors keep their votes`);
      }
      for (const c of a.continuing) near(out.get(c) ?? 0, a.tallies[c], `${label} r${k + 1} out of ${c}`);
      for (const c of b.continuing) near(into.get(c) ?? 0, b.tallies[c], `${label} r${k + 2} into ${c}`);
      near(out.get(EXHAUSTED) ?? 0, a.exhausted, `${label} r${k + 1} exhausted out`);
      near(into.get(EXHAUSTED) ?? 0, b.exhausted, `${label} r${k + 2} exhausted in`);
    });
  };
  for (const e of EXAMPLES) {
    const p = load(e.abif).profile;
    check(p, irv(p), e.id);
    check(p, irv(p, { batch: false }), `${e.id} (one at a time)`);
  }
  // A tied tier: B=C ballots give B and C half each; when B goes, only B's half moves (to C).
  const { profile, idx } = load('=A:[A]\n=B:[B]\n=C:[C]\n4:A\n3:B=C\n2:C>B\n1:B\n');
  const [links] = irvFlows(profile, irv(profile));
  const v = (f, t) => links.find((l) => l.from === f && l.to === t)?.v ?? 0;
  near(v(idx('B'), idx('C')), 1.5, 'B→C');
  near(v(idx('B'), EXHAUSTED), 1, 'B→exhausted');
  near(v(idx('C'), idx('C')), 3.5, 'C stays');
});

// ---------- CSP (Brams & Sanver 2006) ----------

const status = (id) => {
  const { profile, ids } = load(ex(id));
  const a = analyzeCSP(profile);
  const out = {};
  for (const r of a.rows) out[profile.cands[r.x].id] = r.status === 'unique' ? r.stability : r.status;
  return { out, a, profile, ids };
};

test('Example 1: a stable, b strongly stable, c tied, d not an outcome', () => {
  const { out } = status('bs1');
  assert.deepEqual(out, { a: 'stable', b: 'strong', c: 'tied', d: 'none' });
});

test('Example 1: critical strategy profile of a matches the paper', () => {
  const { profile, ids, idx } = load(ex('bs1'));
  const a = analyzeCSP(profile);
  const row = a.rows[idx('a')];
  // Ca(P) = (a, a, a, bca, bca, d, d): a 5, b 2, c 2, d 2
  assert.deepEqual(row.ballots.map((b) => ids([...b])), [['a'], ['a', 'b', 'c'], ['d']]);
  assert.deepEqual(row.tallies, [5, 2, 2, 2]);
});

test('Example 2: Condorcet loser a is an AV outcome; all three are outcomes', () => {
  const { out } = status('bs2');
  assert.notEqual(out.a, 'none');
  assert.notEqual(out.b, 'none');
  assert.notEqual(out.c, 'none');
  assert.equal(out.b, 'strong');
});

test('Example 5: a and b unstable, c strongly stable', () => {
  const { out } = status('bs5');
  assert.deepEqual(out, { a: 'unstable', b: 'unstable', c: 'strong' });
});

test('Example 7: Condorcet cycle, every non-tied outcome unstable', () => {
  const { out } = status('bs7');
  assert.deepEqual(out, { a: 'unstable', b: 'unstable', c: 'unstable' });
});

test('Example 8: Condorcet loser a is stable; b strongly stable', () => {
  const { out } = status('bs8');
  assert.equal(out.a, 'stable');
  assert.equal(out.b, 'strong');
});

// ---------- stability explanations & coalitions ----------

test('Example 1: why a is stable, and the coalition that breaks strong stability', () => {
  const { a, profile, ids } = status('bs1');
  const row = a.rows[0]; // a
  const label = (k) => profile.types[k].tiers.map((t) => ids(t).join('=')).join('>');
  const why = Object.fromEntries(row.why.map((w) => [label(w.type), [w.verdict, w.shortfall]]));
  assert.deepEqual(why, { 'a>b>c>d': ['content', undefined], 'b>c>a>d': ['short', 1], 'd>b>c>a': ['short', 1] });
  assert.equal(row.closest.shortfall, 1);
  // CSP(a): a 5, b 2. The b>c>a>d voters drop a ({b}); the d>b>c>a voters add b ({b, d}): b 4, a 3.
  assert.deepEqual(ids([row.coalition.y]), ['b']);
  assert.deepEqual(ids(row.coalition.winners), ['b']);
  assert.equal(row.coalition.members.length, 2);
  assert.equal(a.rows[1].coalition, null); // b is the Condorcet winner with strict preferences: not searched
});

test('Example 8: stable a is broken by a coalition for the Condorcet winner b', () => {
  const { a, ids } = status('bs8');
  assert.deepEqual(ids(a.rows[0].coalition.winners), ['b']);
});

test('coalitions report only groups that switch ballots', () => {
  const { a, profile } = status('burlington2009');
  const row = a.rows[profile.index.get('Kiss')];
  assert.equal(row.stability, 'stable');
  for (const k of row.coalition.members) assert.notDeepEqual([...row.coalition.ballots.get(k)].sort(), [...row.ballots[k]].sort());
});

test('ties: no coalition found for C; a group with no better ballot keeps its current one', () => {
  const { a, out, profile } = status('ties');
  assert.equal(out.C, 'stable');
  assert.equal(out.B, 'strong'); // Condorcet winner, weak preferences, coalition search finds nothing
  const row = a.rows[profile.index.get('C')];
  assert.equal(row.coalition, null);
  // D > A = B = C ranks C last; admissibility leaves {D} as its only ballot. Not "content": D trails C by 60.
  const k = profile.types.findIndex((t) => t.count === 15);
  const w = row.why.find((x) => x.type === k);
  assert.equal(w.verdict, 'short');
  assert.equal(w.shortfall, 60);
  assert.equal(w.ballot, row.ballots[k]);
});

// ---------- indifference handling ----------

test('CSP with ties: Brams vs strict sincerity; admissibility repair', () => {
  const { profile, ids, idx } = load('=A:[A]\n=B:[B]\n=C:[C]\n=D:[D]\n1:A>B=C>D\n1:A=B>C\n');
  const [t1, t2] = profile.types;
  const S = DEFAULT_SETTINGS;
  assert.deepEqual(ids([...cspBallot(t1, idx('C'), S)]), ['A', 'C']);
  assert.deepEqual(ids([...cspBallot(t1, idx('C'), { ...S, sincerity: 'strict' })]), ['A', 'B', 'C']);
  // A=B top tier: admissibility forces approving B too
  assert.deepEqual(ids([...cspBallot(t2, idx('A'), S)]), ['A', 'B']);
  assert.deepEqual(ids([...cspBallot(t2, idx('A'), { ...S, admissible: false })]), ['A']);
});

test('leader rule: L~C both least favourite is never approved when admissible', () => {
  const { profile, ids, idx } = load('=A:[A]\n=B:[B]\n=C:[C]\n1:A>B=C\n1:A=B>C\n');
  const [t1, t2] = profile.types;
  const S = DEFAULT_SETTINGS;
  assert.deepEqual(ids([...leaderBallot(t1, idx('B'), idx('C'), S)]), ['A']);
  assert.deepEqual(ids([...leaderBallot(t1, idx('B'), idx('C'), { ...S, admissible: false })]), ['A', 'B']);
  // L~C both top: approve both
  assert.deepEqual(ids([...leaderBallot(t2, idx('A'), idx('B'), S)]), ['A', 'B']);
  // leader rule proper: C > X > L approves C and X
  const p2 = load('=L:[L]\n=C:[C]\n=X:[X]\n1:C>X>L\n');
  assert.deepEqual(p2.ids([...leaderBallot(p2.profile.types[0], p2.idx('L'), p2.idx('C'), S)]), ['C', 'X']);
});

// ---------- poll dynamics ----------

test('poll assumption: approve down to the preferred frontrunner', () => {
  const S = DEFAULT_SETTINGS;
  // C > X > L approves only C (the leader rule would add X), whichever frontrunner leads
  const p = load('=L:[L]\n=C:[C]\n=X:[X]\n1:C>X>L\n');
  const t = p.profile.types[0];
  assert.deepEqual(p.ids([...pollAssumptionBallot(t, p.idx('L'), p.idx('C'), S)]), ['C']);
  assert.deepEqual(p.ids([...pollAssumptionBallot(t, p.idx('C'), p.idx('L'), S)]), ['C']);
  // X > C > L with frontrunners L, C: X and C
  const q = load('=L:[L]\n=C:[C]\n=X:[X]\n1:X>C>L\n');
  assert.deepEqual(q.ids([...pollAssumptionBallot(q.profile.types[0], q.idx('L'), q.idx('C'), S)]), ['C', 'X']);
});

test('poll assumption: indifference between the frontrunners', () => {
  const { profile, ids, idx } = load('=A:[A]\n=B:[B]\n=C:[C]\n=D:[D]\n=E:[E]\n1:A>B=C=D>E\n1:A>B=C=D=E\n');
  const [t1, t2] = profile.types;
  const S = DEFAULT_SETTINGS;
  const pa = (t, s) => ids([...pollAssumptionBallot(t, idx('B'), idx('C'), s)]);
  assert.deepEqual(pa(t1, S), ['A', 'B', 'C']); // approve both
  assert.deepEqual(pa(t1, { ...S, leaderTie: 'skip' }), ['A']); // approve neither
  assert.deepEqual(pa(t1, { ...S, sincerity: 'strict' }), ['A', 'B', 'C', 'D']); // whole tier
  // both frontrunners least favourite: admissibility removes them
  assert.deepEqual(pa(t2, S), ['A']);
  assert.deepEqual(pa(t2, { ...S, admissible: false }), ['A', 'B', 'C']);
});

test('unordered next polls collapse ordered ties', () => {
  assert.deepEqual(nextPolls([5, 3, 3], true), ['0|1', '0|2']);
  assert.deepEqual(nextPolls([5, 5, 1], true), ['0|1']);
  assert.deepEqual(nextPolls([1, 5, 3], true), ['1|2']);
  assert.deepEqual(nextPolls([4, 4, 4], true), ['0|1', '0|2', '1|2']);
});

test('poll-assumption dynamics: unordered pairs, Tennessee fixed points', () => {
  const { profile, idx } = load(ex('tennessee'));
  const d = pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.poll);
  assert.equal(d.nodes.length, (profile.n * (profile.n - 1)) / 2);
  const k = (a, b) => [idx(a), idx(b)].sort((x, y) => x - y).join('|');
  // Memphis (42%) keeps second place against any rival: every pair with Memphis is self-consistent
  assert.deepEqual(d.fixed.map((n) => n.key).sort(), [k('Memph', 'Nash'), k('Memph', 'Chat'), k('Memph', 'Knox')].sort());
});

test('starting poll: admissible bullet votes, ties give several starts', () => {
  // Tennessee: Memphis leads first preferences, Nashville second; the leader rule ends at Nash > Memph
  const tn = load(ex('tennessee'));
  const k = (a, b) => `${tn.idx(a)}|${tn.idx(b)}`;
  const d = pollDynamics(tn.profile, DEFAULT_SETTINGS, STRATEGIES.leader);
  assert.deepEqual(d.start, [k('Memph', 'Nash')]);
  assert.deepEqual(d.startAttractors, [[k('Nash', 'Memph')]]);
  assert.ok(d.reach.has(k('Nash', 'Memph')));
  // A voter with A = B on top approves both (plurality would split): tallies A 3, B 3, C 2
  const { profile, idx } = load('=A:[A]\n=B:[B]\n=C:[C]\n3:A=B>C\n2:C>A>B\n');
  const A = idx('A'), B = idx('B');
  assert.deepEqual(pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.leader).start, [`${A}|${B}`, `${B}|${A}`]);
  assert.deepEqual(pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.poll).start, [`${Math.min(A, B)}|${Math.max(A, B)}`]);
});

test('poll-assumption labels put the frontrunner with more approvals first', () => {
  const { profile, idx } = load(ex('ak2022special'));
  const d = pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.poll);
  const node = d.nodes.find((n) => [n.L, n.C].sort().join() === [idx('Peltola'), idx('Begich')].sort().join());
  assert.ok(d.fixed.includes(node));
  assert.deepEqual(node.order, [idx('Begich'), idx('Peltola')]);
  // the leader rule keeps the polled order
  const dl = pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.leader);
  for (const n of dl.nodes) assert.deepEqual(n.order, [n.L, n.C]);
});

test('poll-assumption dynamics: a Condorcet cycle gives a 3-cycle (bs7)', () => {
  const { profile } = load(ex('bs7'));
  const d = pollDynamics(profile, DEFAULT_SETTINGS, STRATEGIES.poll);
  assert.equal(d.attractors.length, 1);
  assert.equal(d.attractors[0].length, 3);
});


test('next polls branch on ties', () => {
  assert.deepEqual(nextPolls([5, 3, 3]), ['0|1', '0|2']);
  assert.deepEqual(nextPolls([5, 5, 1]), ['0|1', '1|0']);
});

test('poll dynamics: Condorcet winner leads at a fixed point (Example 5)', () => {
  const { profile, idx } = load(ex('bs5'));
  const d = pollDynamics(profile, DEFAULT_SETTINGS);
  assert.equal(d.nodes.length, 6);
  assert.ok(d.fixed.some((nd) => nd.L === idx('c')));
  assert.ok(d.attractors.length >= 1);
});

// ---------- IRV monotonicity ----------

const mono = (id, opts) => {
  const L = load(ex(id));
  const m = irvMonotonicity(L.profile, irv(L.profile), opts);
  const id_ = (i) => L.profile.cands[i].id;
  const sum = (s) => ({ kind: s.kind, k: s.k, cand: id_(s.cand), movers: s.movers.map(id_), newWinner: id_(s.newWinner) });
  return { ...L, m, up: m.upward.map(sum), down: m.downward.map(sum) };
};
const ballotStr = (profile, tiers) => tiers.map((t) => t.map((i) => profile.cands[i].id).join('=')).join('>');

test('monotonicity: Alaska 2022 special, Palin-only voters raising Peltola elect Begich', () => {
  const { up, down, m, profile } = mono('ak2022special');
  assert.deepEqual(up, [{ kind: 'up', k: 5164, cand: 'Peltola', movers: ['Peltola'], newWinner: 'Begich' }]);
  assert.deepEqual(down, []);
  assert.deepEqual(m.upward[0].changes.map((c) => [c.count, ballotStr(profile, c.from), ballotStr(profile, c.to)]),
    [[5164, 'Palin', 'Peltola>Palin']]);
  assert.ok(m.full);
  assert.equal(m.limit, null); // every ballot could rank all three
});

test('monotonicity: Burlington 2009 needs a mix of two ballot groups (741 voters)', () => {
  const { up, m } = mono('burlington2009');
  assert.deepEqual(up, [{ kind: 'up', k: 741, cand: 'Kiss', movers: ['Kiss'], newWinner: 'Montroll' }]);
  assert.equal(m.upward[0].changes.length, 2);
});

test('monotonicity: Oakland 2022, 38 voters lowering Resnick elect Resnick', () => {
  const { down } = mono('oakland2022');
  assert.deepEqual(down.filter((s) => s.kind === 'down'), [{ kind: 'down', k: 38, cand: 'Resnick', movers: ['Resnick'], newWinner: 'Resnick' }]);
});

test('monotonicity: Sass example, E moved up past B on one ballot elects B (as in the video)', () => {
  const { down, m, profile } = mono('sass');
  assert.equal(m.limit, 5);
  assert.deepEqual(down.find((s) => s.cand === 'B'), { kind: 'pass', k: 1, cand: 'B', movers: ['E'], newWinner: 'B' });
  const s = m.downward.find((x) => profile.cands[x.cand].id === 'B');
  assert.deepEqual(s.changes.map((c) => [ballotStr(profile, c.from), ballotStr(profile, c.to)]), [['G>D>A>B>E', 'G>D>E>A>B']]);
});

test('monotonicity: results that depend on a tie-break are not counted; harmless ties are', () => {
  // Raising C on one A-first ballot leaves A and E tied at 4; B wins only if A goes first.
  const { up } = mono('sass');
  assert.ok(!up.some((s) => s.k === 1));
  // Two B-first voters raising C leaves D, F and G tied for last with B's 3 votes, so no batch. Every order of
  // eliminating them still elects E, so it counts (with or without batch elimination).
  assert.deepEqual(up[0], { kind: 'up', k: 2, cand: 'C', movers: ['C'], newWinner: 'E' });
  const L = load(ex('sass'));
  const seq = irvMonotonicity(L.profile, irv(L.profile, { batch: false }));
  assert.equal(seq.upward[0].k, 2);
  // When the actual winner depends on a tie-break, the check is skipped.
  for (const id of ['bs1', 'bs2', 'bs7', 'bs8']) assert.equal(mono(id).m.skipped, 'tiebreak', id);
});

test('monotonicity: rank limit keeps changed ballots within the longest ballot', () => {
  const on = mono('sass').m, off = mono('sass', { rankLimit: false }).m;
  const longest = (m) => Math.max(...[...m.upward, ...m.downward].flatMap((s) => s.changes.map((c) => c.to.length)));
  assert.equal(longest(on), 5);
  assert.equal(off.limit, null);
  assert.equal(longest(off), 6);
});

test('monotonicity: none in Alaska general; first-round majority short-circuits', () => {
  assert.deepEqual(mono('ak2022general').up, []);
  assert.deepEqual(mono('ak2022general').down, []);
  const { profile } = load('6:A>B\n3:B>C\n2:C>B\n');
  assert.equal(irvMonotonicity(profile).majority, true);
});

test('monotonicity: every change moves only one candidate the right way, and the recount agrees', () => {
  const pos = (tiers) => { const r = new Map(); tiers.forEach((t, i) => t.forEach((x) => r.set(x, i))); return r; };
  // > 0: c above x (unlisted share the bottom)
  const rel = (tiers, c, x) => { const r = pos(tiers); return Math.sign((r.get(x) ?? tiers.length) - (r.get(c) ?? tiers.length)); };
  for (const e of EXAMPLES) {
    for (const [rankLimit, batch] of [[true, true], [false, true], [true, false]]) {
      const { profile } = load(e.abif);
      const base = irv(profile, { batch });
      const m = irvMonotonicity(profile, base, { rankLimit });
      for (const s of [...m.upward, ...m.downward]) {
        for (const ch of s.changes) {
          const c = ch.mover;
          const strip = (tiers) => tiers.map((t) => t.filter((x) => x !== c)).filter((t) => t.length);
          const a = strip(ch.from), b = strip(ch.to);
          const bumped = m.limit !== null && ch.to.length === m.limit && b.length < a.length;
          assert.deepEqual(b, bumped ? a.slice(0, b.length) : a, `${e.id}: others keep their order`);
          assert.ok(m.limit === null || ch.to.length <= m.limit, `${e.id}: rank limit`);
          if (s.kind !== 'pass') assert.equal(c, s.cand, `${e.id}: ${s.kind} moves the candidate itself`);
          else {
            const W = base.winners[0];
            assert.ok(c !== W && rel(ch.from, c, s.cand) <= 0 && rel(ch.to, c, s.cand) > 0, `${e.id}: passes the target`);
            assert.ok(rel(ch.to, c, W) <= rel(ch.from, c, W), `${e.id}: never gains on the winner`);
          }
          if (bumped) continue; // a bumped last choice changes its place relative to the unlisted
          for (let x = 0; x < profile.n; x++) {
            if (x === c) continue;
            const d = rel(ch.to, c, x) - rel(ch.from, c, x);
            assert.ok(s.kind === 'down' ? d <= 0 : d >= 0, `${e.id}: ${s.kind} move goes the right way`);
          }
        }
        assert.equal(s.changes.reduce((t, ch) => t + ch.count, 0), s.k, `${e.id}: k matches the changed ballots`);
        assert.deepEqual(s.after.winners, [s.newWinner]);
        assert.equal(s.after.batch, batch);
        assert.ok(s.kind === 'up' ? s.newWinner !== base.winners[0] : s.newWinner === s.cand);
      }
    }
  }
});

test('lp: two-phase simplex', () => {
  // min x + y  s.t. x + 2y >= 4, 3x + y >= 6  ->  x = 1.6, y = 1.2
  const r = lpMinimize([1, 1], [{ a: [1, 2], type: '>=', rhs: 4 }, { a: [3, 1], type: '>=', rhs: 6 }]);
  assert.ok(Math.abs(r.x[0] - 1.6) < 1e-9 && Math.abs(r.x[1] - 1.2) < 1e-9);
  assert.equal(lpMinimize([1], [{ a: [1], type: '>=', rhs: 5 }, { a: [1], type: '<=', rhs: 3 }]), null);
});
