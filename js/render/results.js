// Builds the result cards from analysis output.
import { h, fmt, pct, card, bar } from './dom.js';
import { typeLabel } from '../profile.js';
import { pollGraph } from './graph.js';
import { CONDORCET_METHODS } from '../methods/condorcet.js';

const DOC = (anchor, text = 'How this works') => h('a', { class: 'doclink', href: `docs.html#${anchor}`, target: '_blank', rel: 'noopener' }, text, ' ↗');

export function names(profile) {
  const id = (i) => profile.cands[i].id;
  const list = (arr) => (arr.length ? arr.map(id).join(', ') : '—');
  const chip = (i, cls = '') => h('span', { class: `chip ${cls}`, title: profile.cands[i].name }, id(i));
  const chips = (arr, cls) => (arr.length ? arr.map((i) => chip(i, cls)) : h('span', { class: 'muted' }, '—'));
  const setStr = (set) => (set.size ? `{${[...set].sort((a, b) => a - b).map(id).join(', ')}}` : '∅ (abstain)');
  return { id, list, chip, chips, setStr };
}

// ---------- Summary ----------
export function summaryCard(profile, r) {
  const N = names(profile);
  const winRow = (label, anchor, winners, extra) =>
    h('tr', {}, h('th', {}, h('a', { href: `#${anchor}` }, label)),
      h('td', {}, N.chips(winners, winners.length > 1 ? 'tie' : 'win'), winners.length > 1 ? h('span', { class: 'muted small' }, ' tie') : null),
      h('td', { class: 'muted small' }, extra ?? ''));
  const csp = r.csp.rows;
  const unique = csp.filter((x) => x.status === 'unique').map((x) => x.x);
  const stable = csp.filter((x) => x.stability === 'stable' || x.stability === 'strong').map((x) => x.x);
  const fixedLeaders = [...new Set(r.dyn.fixed.map((n) => n.L))];
  const showNames = profile.cands.some((c) => c.name !== c.id);

  return card('summary', 'Summary', `${fmt(profile.total)} ballots · ${profile.n} candidates · ${profile.types.length} distinct preference orders`,
    h('table', { class: 'tbl summary' },
      h('tbody', {},
        winRow(`Condorcet: ${CONDORCET_METHODS[r.settings.condorcet].name}`, 'condorcet', r.cond.winners,
          r.cw !== null ? `${N.id(r.cw)} is the Condorcet winner` : 'no Condorcet winner'),
        winRow('Instant-runoff (IRV)', 'irv', r.irv.winners, `${r.irv.rounds.length} round${r.irv.rounds.length > 1 ? 's' : ''}`),
        winRow('Plurality', 'plurality', r.plur.winners),
        winRow('Borda count', 'borda', r.borda.winners),
        h('tr', {}, h('th', {}, h('a', { href: '#csp' }, 'Approval: unique AV outcomes')), h('td', {}, N.chips(unique, 'win')),
          h('td', { class: 'muted small' }, 'winners of their own critical strategy profile')),
        h('tr', {}, h('th', {}, h('a', { href: '#csp' }, 'Approval: stable outcomes')), h('td', {}, N.chips(stable, 'win')),
          h('td', { class: 'muted small' }, 'Nash-stable at their CSP')),
        h('tr', {}, h('th', {}, h('a', { href: '#leader' }, 'Leader rule: fixed-point leaders')), h('td', {}, N.chips(fixedLeaders, 'win')),
          h('td', { class: 'muted small' }, `${r.dyn.fixed.length} self-consistent poll${r.dyn.fixed.length === 1 ? '' : 's'}`)))),
    showNames ? h('details', { class: 'legend' }, h('summary', {}, 'Candidate names'),
      h('ul', { class: 'cand-list' }, profile.cands.map((c) => h('li', {}, h('code', {}, c.id), ' ', c.name)))) : null);
}

// ---------- Ballots ----------
export function ballotsCard(profile) {
  const types = [...profile.types].sort((a, b) => b.count - a.count);
  return card('ballots', 'Preference orders', 'Ballots grouped by the weak order they express. Unranked candidates are tied at the bottom.',
    h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', { class: 'num' }, 'Share'), h('th', {}, 'Order'))),
      h('tbody', {}, types.map((t) => h('tr', {},
        h('td', { class: 'num' }, fmt(t.count)), h('td', { class: 'num muted' }, pct(t.count, profile.total)),
        h('td', {}, h('code', {}, typeLabel(profile, t))))))),
    DOC('ballots', 'How ballots are read'));
}

// ---------- Pairwise ----------
export function pairwiseCard(profile, r) {
  const N = names(profile);
  const P = r.P;
  const n = profile.n;
  return card('pairwise', 'Pairwise matrix', 'Row candidate vs. column candidate: number of voters preferring the row candidate.',
    h('div', { class: 'scroll' },
      h('table', { class: 'tbl matrix' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), [...Array(n).keys()].map((j) => h('th', { title: profile.cands[j].name }, N.id(j))))),
        h('tbody', {}, [...Array(n).keys()].map((i) => h('tr', {},
          h('th', { title: profile.cands[i].name }, N.id(i)),
          [...Array(n).keys()].map((j) => {
            if (i === j) return h('td', { class: 'diag' }, '');
            const cls = P[i][j] > P[j][i] ? 'win' : P[i][j] < P[j][i] ? 'loss' : 'draw';
            return h('td', { class: `num ${cls}`, title: `${N.id(i)} vs ${N.id(j)}: ${P[i][j]}–${P[j][i]} (margin ${P[i][j] - P[j][i]})` }, fmt(P[i][j]));
          })))))),
    h('p', { class: 'small' },
      'Condorcet winner: ', r.cw !== null ? N.chip(r.cw, 'win') : h('span', { class: 'muted' }, 'none'),
      ' · Condorcet loser: ', r.cl !== null ? N.chip(r.cl, 'loss') : h('span', { class: 'muted' }, 'none'),
      ' · Smith set: ', N.chips(r.smith)));
}

// ---------- Condorcet ranking ----------
export function condorcetCard(profile, r) {
  const N = names(profile);
  const m = r.cond;
  const method = CONDORCET_METHODS[r.settings.condorcet];
  const rows = [];
  let pos = 1;
  for (const tier of m.ranking) {
    rows.push(h('tr', {}, h('td', { class: 'num' }, tier.length > 1 ? `${pos}=` : pos), h('td', {}, N.chips(tier, pos === 1 ? 'win' : '')),
      m.scores ? h('td', { class: 'num' }, fmt(m.scores[tier[0]])) : null));
    pos += tier.length;
  }
  let extra = null;
  if (m.pairs) {
    extra = h('details', {}, h('summary', {}, `Ranked Pairs lock-in order (${m.pairs.length} pairs)`),
      h('table', { class: 'tbl compact' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Pair'), h('th', { class: 'num' }, 'Margin'), h('th', { class: 'num' }, 'For'), h('th', {}, ''))),
        h('tbody', {}, m.pairs.map((p) => h('tr', { class: p.locked ? '' : 'skipped' },
          h('td', {}, `${N.id(p.a)} › ${N.id(p.b)}`), h('td', { class: 'num' }, fmt(p.margin)), h('td', { class: 'num' }, fmt(p.wv)),
          h('td', { class: 'small' }, p.locked ? 'locked' : 'skipped (would create a cycle)'))))));
  }
  return card('condorcet', `Condorcet ranking — ${method.name}`, 'Change the method in the settings bar.',
    h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, '#'), h('th', {}, 'Candidate'), m.scores ? h('th', { class: 'num' }, m.scoreLabel) : null)),
      h('tbody', {}, rows)),
    m.notes.map((t) => h('p', { class: 'note' }, t)), extra, DOC('condorcet'));
}

// ---------- IRV ----------
export function irvCard(profile, r) {
  const N = names(profile);
  const { rounds, winners, tieBreakUsed } = r.irv;
  const order = [...Array(profile.n).keys()].sort((a, b) => {
    const ea = rounds.findIndex((x) => x.eliminated === a), eb = rounds.findIndex((x) => x.eliminated === b);
    return (eb === -1 ? 1e9 : eb) - (ea === -1 ? 1e9 : ea) || rounds[0].tallies[b] - rounds[0].tallies[a];
  });
  return card('irv', 'Instant-runoff voting', 'Lowest candidate is eliminated each round; ballots transfer to their next listed preference.',
    h('div', { class: 'scroll' },
      h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Candidate'), rounds.map((_, k) => h('th', { class: 'num' }, `Round ${k + 1}`)))),
        h('tbody', {},
          order.map((i) => h('tr', {}, h('th', {}, N.chip(i, winners.includes(i) ? 'win' : '')),
            rounds.map((rd) => {
              if (!rd.continuing.includes(i)) return h('td', { class: 'num muted' }, '');
              const elim = rd.eliminated === i;
              const active = rd.continuing.reduce((s, c) => s + rd.tallies[c], 0);
              return h('td', { class: `num ${elim ? 'elim' : ''}`, title: pct(rd.tallies[i], active) + ' of continuing votes' }, fmt(rd.tallies[i]), elim ? ' ✕' : '');
            }))),
          h('tr', { class: 'muted' }, h('th', {}, 'Exhausted'), rounds.map((rd) => h('td', { class: 'num' }, fmt(rd.exhausted))))))),
    tieBreakUsed ? h('p', { class: 'note' }, 'An elimination tie occurred; it was broken by earlier-round tallies, then by candidate file order.') : null,
    DOC('irv'));
}

// ---------- Plurality & Borda ----------
function barTable(profile, vals, winners, max, fmtV = fmt, denom = null) {
  const N = names(profile);
  const order = [...Array(profile.n).keys()].sort((a, b) => vals[b] - vals[a] || a - b);
  return h('table', { class: 'tbl bars' }, h('tbody', {}, order.map((i) => h('tr', {},
    h('th', {}, N.chip(i, winners.includes(i) ? 'win' : '')),
    h('td', { class: 'num' }, fmtV(vals[i])),
    denom ? h('td', { class: 'num muted' }, pct(vals[i], denom)) : null,
    h('td', { class: 'barcell' }, bar(vals[i], max, winners.includes(i) ? 'win' : ''))))));
}

export function pluralityCard(profile, r) {
  const { tallies, winners, blank } = r.plur;
  return card('plurality', 'Plurality', 'First preferences only (a tie for first splits the vote equally).',
    barTable(profile, tallies, winners, Math.max(...tallies), fmt, profile.total - blank),
    blank ? h('p', { class: 'small muted' }, `${fmt(blank)} blank ballots.`) : null, DOC('plurality'));
}

export function bordaCard(profile, r) {
  const { scores, winners, max } = r.borda;
  return card('borda', 'Borda count', `n−1 = ${max} points for a first preference down to 0; ties share points, unranked candidates get 0.`,
    barTable(profile, scores, winners, Math.max(...scores)),
    h('p', { class: 'small muted' }, `Maximum possible: ${fmt(max * profile.total)}.`), DOC('borda'));
}

// ---------- Approval: shared ----------
// One row per voter type: how many voters, their preference, and the approval ballot they cast.
function ballotTable(profile, N, ballots) {
  return h('table', { class: 'tbl compact' },
    h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', {}, 'Preference'), h('th', {}, 'Approves'))),
    h('tbody', {}, profile.types.map((t, k) => h('tr', {},
      h('td', { class: 'num' }, fmt(t.count)), h('td', {}, h('code', {}, typeLabel(profile, t))), h('td', {}, h('code', {}, N.setStr(ballots[k])))))));
}

// ---------- Approval: CSP ----------
const STATUS = {
  unique: ['Unique AV outcome', 'win'],
  tied: ['Tied AV outcome', 'tie'],
  none: ['Not an AV outcome', 'loss'],
};
const STAB = {
  strong: ['Strongly stable', 'win'],
  stable: ['Stable', 'ok'],
  unstable: ['Unstable', 'loss'],
};

export function cspCard(profile, r) {
  const N = names(profile);
  const a = r.csp;
  const s = a.settings;
  const rows = a.rows.map((row) => {
    const [st, stc] = STATUS[row.status];
    const stab = row.stability ? STAB[row.stability] : null;
    const tallyStr = [...Array(profile.n).keys()].sort((p, q) => row.tallies[q] - row.tallies[p] || p - q)
      .map((i) => h('span', { class: `tally ${row.winners.includes(i) ? 'top' : ''}` }, `${N.id(i)} ${fmt(row.tallies[i])}`));
    const detail = h('details', {}, h('summary', {}, 'Ballots'),
      ballotTable(profile, N, row.ballots),
      row.deviation ? h('p', { class: 'small' }, 'Profitable deviation: the ', fmt(profile.types[row.deviation.type].count), ' voter(s) with ',
        h('code', {}, typeLabel(profile, profile.types[row.deviation.type])), ' switch to ', h('code', {}, N.setStr(row.deviation.ballot)),
        ', electing ', N.chips(row.deviation.winners), '.') : null);
    return h('tr', {},
      h('th', {}, N.chip(row.x, row.status === 'unique' ? 'win' : '')),
      h('td', {}, h('span', { class: `badge ${stc}` }, st),
        row.status === 'none' ? h('span', { class: 'small muted' }, ' beaten by ', N.list(row.beatenBy)) : null,
        row.status === 'tied' ? h('span', { class: 'small muted' }, ' with ', N.list(row.winners.filter((w) => w !== row.x))) : null),
      h('td', {}, stab ? h('span', { class: `badge ${stab[1]}` }, stab[0], row.stability === 'strong' && !a.strictPrefs ? '*' : '') : h('span', { class: 'muted' }, '—')),
      h('td', { class: 'tallies' }, tallyStr),
      h('td', {}, detail));
  });

  return card('csp', 'Approval voting: critical strategy profiles',
    'CSP(X): voters who rank X last approve only their top choice; everyone else approves X and the candidates they prefer to X. X can win under sincere approval voting exactly when it wins at CSP(X).',
    h('div', { class: 'scroll' },
      h('table', { class: 'tbl csp' },
        h('thead', {}, h('tr', {}, h('th', {}, 'X'), h('th', {}, 'Outcome at CSP(X)'), h('th', {}, 'Stability'), h('th', {}, 'Approval tally at CSP(X)'), h('th', {}, ''))),
        h('tbody', {}, rows))),
    h('p', { class: 'small muted' },
      `Settings: ${s.sincerity === 'brams' ? 'Brams–Fishburn sincerity' : 'strict sincerity'}, admissibility ${s.admissible ? 'enforced' : 'not enforced'}. `,
      'Stable: no group of identical voters can switch to another sincere ballot and get an outcome they prefer. Strongly stable: no coalition can (Brams–Sanver Prop. 10: the unique Condorcet winner).'),
    !a.strictPrefs ? h('p', { class: 'note' }, '* Some ballots contain ties or unranked candidates. The strong-stability label uses Brams–Sanver Prop. 10, which is proved for strict preferences, so treat it as indicative. Nash stability is still checked exhaustively.') : null,
    a.truncated ? h('p', { class: 'note' }, 'Some tied groups were too large to enumerate every subset; only whole-tier and single-candidate deviations were checked for them.') : null,
    DOC('csp'));
}

// ---------- Approval: leader-rule dynamics ----------
export function leaderCard(profile, r, ui) {
  const N = names(profile);
  const d = r.dyn;
  const pollStr = (k) => k.split('|').map((i) => N.id(+i)).join(' › ');
  const many = d.nodes.length > 30;
  const hide = ui.hideSources ?? many;

  // Clicking a node shows that poll's ballots and tally below the graph.
  if (ui.selectedPoll && !d.byKey.has(ui.selectedPoll)) ui.selectedPoll = null;
  const detail = h('div', { class: 'poll-detail-wrap' });
  let graph = null;
  const select = (key) => {
    ui.selectedPoll = key === ui.selectedPoll ? null : key;
    graph?.select(ui.selectedPoll);
    showDetail();
  };
  const showDetail = () => {
    const n = ui.selectedPoll && d.byKey.get(ui.selectedPoll);
    if (!n) { detail.replaceChildren(); return; }
    const top = Math.max(...n.tallies);
    const fixed = n.next.includes(n.key);
    detail.replaceChildren(h('div', { class: 'poll-detail' },
      h('h3', {}, 'Poll ', h('span', { class: `badge ${fixed ? 'win' : ''}` }, pollStr(n.key)),
        fixed ? h('span', { class: 'small muted' }, 'fixed point') : null,
        h('button', { class: 'linkbtn close', type: 'button', title: 'Close', onclick: () => select(n.key) }, '×')),
      h('p', { class: 'small' }, 'Approval tally: ',
        [...Array(profile.n).keys()].sort((p, q) => n.tallies[q] - n.tallies[p] || p - q)
          .map((i) => h('span', { class: `tally ${n.tallies[i] === top ? 'top' : ''}` }, `${N.id(i)} ${fmt(n.tallies[i])}`))),
      h('p', { class: 'small' }, n.next.length > 1 ? 'Next polls (tie): ' : 'Next poll: ',
        n.next.map((k, j) => [j ? ' ' : null,
          h('button', { class: 'linkbtn', type: 'button', title: 'Show this poll', onclick: () => select(k) }, pollStr(k))])),
      h('div', { class: 'scroll' }, ballotTable(profile, N, n.ballots))));
  };
  const graphWrap = h('div', { class: 'graph-wrap' });
  const draw = (hs) => {
    graph = pollGraph(profile, d, { hideSources: hs, selected: ui.selectedPoll, onSelect: select });
    graphWrap.replaceChildren(graph);
  };
  draw(hide);
  showDetail();
  const toggle = h('label', { class: 'check small' },
    h('input', { type: 'checkbox', checked: hide, onchange: (e) => { ui.hideSources = e.target.checked; draw(e.target.checked); } }),
    ' Hide polls that no poll leads to');

  const cycles = d.cycles.map((comp) => h('li', {}, h('span', { class: 'badge tie' }, comp.map(pollStr).join(' · '))));
  const attractors = d.attractors.map((comp) => h('li', {},
    h('span', { class: `badge ${comp.length === 1 ? 'win' : 'tie'}` }, comp.length === 1 ? pollStr(comp[0]) : `{ ${comp.map(pollStr).join(' · ')} }`)));

  const table = h('details', {}, h('summary', {}, `All ${d.nodes.length} polls`),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl compact' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Leader'), h('th', {}, 'Challenger'), h('th', {}, 'Approval tally'), h('th', {}, 'Next poll(s)'))),
      h('tbody', {}, d.nodes.map((n) => h('tr', { class: n.next.includes(n.key) ? 'fixedrow' : '' },
        h('td', {}, N.chip(n.L)), h('td', {}, N.chip(n.C)),
        h('td', { class: 'tallies' }, [...Array(profile.n).keys()].sort((p, q) => n.tallies[q] - n.tallies[p] || p - q)
          .map((i) => h('span', { class: 'tally' }, `${N.id(i)} ${fmt(n.tallies[i])}`))),
        h('td', {}, n.next.map(pollStr).join(' / '), n.next.includes(n.key) ? h('span', { class: 'badge win' }, 'fixed') : null)))))));

  return card('leader', 'Approval voting: leader-rule poll dynamics',
    'Each node is a poll (leader › challenger). Every voter approves the candidates they prefer to the leader, plus the leader if they prefer it to the challenger. Arrows point to the poll the resulting tally produces; ties in first or second place give several arrows.',
    h('div', { class: 'dyn-summary' },
      h('div', {}, h('h3', {}, 'Fixed points'), d.fixed.length
        ? h('ul', {}, d.fixed.map((n) => h('li', {}, h('span', { class: 'badge win' }, pollStr(n.key)))))
        : h('p', { class: 'muted' }, 'None — no poll reproduces itself.')),
      h('div', {}, h('h3', {}, 'Cycles'), cycles.length ? h('ul', {}, cycles) : h('p', { class: 'muted' }, 'None')),
      h('div', {}, h('h3', {}, 'Attractors'), attractors.length ? h('ul', {}, attractors) : h('p', { class: 'muted' }, 'None'),
        h('p', { class: 'small muted' }, 'Groups of polls the dynamics can enter but never leave.'))),
    h('div', { class: 'graph-controls' }, toggle,
      h('span', { class: 'legend-inline small' },
        h('span', { class: 'dot fixed' }), ' fixed point ', h('span', { class: 'dot attractor' }), ' attractor ', h('span', { class: 'dot source' }), ' unreachable')),
    graphWrap,
    h('p', { class: 'small muted' }, `L~C indifference: ${r.settings.leaderTie === 'approve' ? 'approve L' : "don't approve L"}. Hover a node to highlight its arrows; click it to see the ballots cast in that poll.`),
    detail,
    table, DOC('leader'));
}
