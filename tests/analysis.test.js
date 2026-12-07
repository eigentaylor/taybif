import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseABIF } from '../js/abif.js';
import { buildProfile } from '../js/profile.js';
import { plurality, irv, borda } from '../js/methods/simple.js';
import { pairwise, condorcetWinner, condorcetLoser, rankedPairs, schulze, minimax, copeland } from '../js/methods/condorcet.js';
import { analyzeCSP, cspBallot, leaderBallot, DEFAULT_SETTINGS } from '../js/approval.js';
import { pollDynamics, nextPolls } from '../js/leader.js';
import { EXAMPLES } from '../js/examples.js';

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
    ['sass', 'B', 'C', 'B'],
    ['tims1985', 'C', 'C', 'C'],
  ];
  for (const [id, plur, ir, cw] of cases) {
    const { profile, ids } = load(ex(id));
    assert.deepEqual(ids(plurality(profile).winners), [plur], `${id} plurality`);
    assert.deepEqual(ids(irv(profile).winners), [ir], `${id} IRV`);
    assert.equal(profile.cands[condorcetWinner(pairwise(profile))].id, cw, `${id} Condorcet`);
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

test('IRV splits tied preferences and exhausts truncated ballots', () => {
  const { profile, ids } = load('=A:[A]\n=B:[B]\n=C:[C]\n4:A\n3:B=C\n2:C>B\n');
  const r = irv(profile);
  assert.deepEqual(r.rounds[0].tallies, [4, 1.5, 3.5]);
  assert.deepEqual(ids([r.rounds[0].eliminated]), ['B']);
  assert.deepEqual(ids(r.winners), ['C']); // C: 3.5+1.5 = 5 > 4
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
