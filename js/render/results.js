// Builds the result cards from analysis output.
import { h, fmt, pct, pctTag, card, bar, jumpTo, setChildren } from './dom.js';
import { typeLabel } from '../profile.js';
import { pollGraph } from './graph.js';
import { irvSankey, sankeyChart } from './sankey.js';
import { CONDORCET_METHODS } from '../methods/condorcet.js';

const DOC = (anchor, text = 'How this works') => h('a', { class: 'doclink', href: `docs.html#${anchor}`, target: '_blank', rel: 'noopener' }, text, ' ↗');

export function names(profile) {
  const id = (i) => profile.cands[i].id;
  const list = (arr) => (arr.length ? arr.map(id).join(', ') : '—');
  const chip = (i, cls = '') => h('span', { class: `chip ${cls}`, title: profile.cands[i].name }, id(i));
  const chips = (arr, cls) => (arr.length ? arr.map((i) => chip(i, cls)) : h('span', { class: 'muted' }, '—'));
  const chipBtn = (i, cls, onclick) =>
    h('button', { type: 'button', class: `chip chipbtn ${cls}`, title: `${profile.cands[i].name}: show details`, onclick }, id(i));
  const setStr = (set) => (set.size ? `{${[...set].sort((a, b) => a - b).map(id).join(', ')}}` : '∅ (abstain)');
  return { id, list, chip, chips, chipBtn, setStr };
}

const plural = (x, one, many = `${one}s`) => (x === 1 ? one : many);

// Approval tally strip, highest first, each with its share of all voters.
function tallySpans(profile, N, tallies, top = null) {
  const max = Math.max(...tallies);
  const isTop = (i) => (top ? top.includes(i) : tallies[i] === max);
  return [...Array(profile.n).keys()].sort((p, q) => tallies[q] - tallies[p] || p - q)
    .map((i) => h('span', { class: `tally ${isTop(i) ? 'top' : ''}` }, `${N.id(i)} ${fmt(tallies[i])} `, pctTag(tallies[i], profile.total)));
}

// "Before" and "after" tally strips for a deviation.
function tallyCompare(profile, N, before, beforeW, after, afterW) {
  return h('div', { class: 'tally-compare small' },
    h('span', { class: 'muted' }, 'Before'), h('div', { class: 'tallies' }, tallySpans(profile, N, before, beforeW)),
    h('span', { class: 'muted' }, 'After'), h('div', { class: 'tallies' }, tallySpans(profile, N, after, afterW)));
}

// ---------- Summary ----------
export function summaryCard(profile, r, ui) {
  const N = names(profile);
  const cardLink = (label, anchor) =>
    h('a', { href: `#${anchor}`, onclick: (e) => { e.preventDefault(); jumpTo(document.getElementById(anchor), 'start'); } }, label);
  // Jump to a candidate's row inside a card (rows carry data-cand="i" or "i j" for tiers).
  const toRow = (anchor) => (i) => () =>
    jumpTo(document.querySelector(`#${anchor} [data-cand~="${i}"]`) ?? document.getElementById(anchor));
  // isList: the row lists every qualifying candidate (approval rows), so several chips are not a tie.
  const chipCell = (winners, onPick, isList) => {
    const tie = !isList && winners.length > 1;
    return h('td', {}, winners.length ? winners.map((i) => N.chipBtn(i, tie ? 'tie' : 'win', onPick(i))) : h('span', { class: 'muted' }, '—'),
      tie ? h('span', { class: 'muted small' }, ' tie') : null);
  };
  const winRow = (label, anchor, winners, extra, onPick = toRow(anchor), isList = false) =>
    h('tr', {}, h('th', {}, cardLink(label, anchor)), chipCell(winners, onPick, isList), h('td', { class: 'muted small' }, extra ?? ''));

  const csp = r.csp.rows;
  const unique = csp.filter((x) => x.status === 'unique').map((x) => x.x);
  const stable = csp.filter((x) => x.stability === 'stable' || x.stability === 'strong').map((x) => x.x);
  const fixedLeaders = [...new Set(r.dyn.fixed.map((n) => n.L))];
  const pollWinners = fixedWinners(r.dynPoll);
  const showNames = profile.cands.some((c) => c.name !== c.id);
  const toCsp = (x) => () => jumpTo(ui.openCsp?.(x), 'start');
  const showPoll = (anchor, node) => {
    const sel = ui[anchor]?.selectPoll;
    if (!node || !sel) return;
    sel(node.key);
    jumpTo(document.querySelector(`#${anchor} .poll-detail`));
  };
  const toPoll = (L) => () => showPoll('leader', r.dyn.fixed.find((n) => n.L === L));
  const toPollPair = (x) => () => showPoll('poll-assumption', pollWinners.get(x));

  return card('summary', 'Summary', `${fmt(profile.total)} ballots · ${profile.n} candidates · ${profile.types.length} distinct preference orders`,
    h('table', { class: 'tbl summary' },
      h('tbody', {},
        winRow(`Condorcet: ${CONDORCET_METHODS[r.settings.condorcet].name}`, 'condorcet', r.cond.winners,
          r.cw !== null ? `${N.id(r.cw)} is the Condorcet winner` : 'no Condorcet winner'),
        winRow('Instant-runoff (IRV)', 'irv', r.irv.winners, [`${r.irv.rounds.length} ${plural(r.irv.rounds.length, 'round')}`,
          r.irvMono.upward.length || r.irvMono.downward.length ? [' · ', cardLink('not monotonic here', 'monotonicity')] : '']),
        winRow('Plurality', 'plurality', r.plur.winners),
        winRow('Borda count', 'borda', r.borda.winners),
        winRow('Approval: unique AV outcomes', 'csp', unique, 'winners of their own critical strategy profile', toCsp, true),
        winRow('Approval: stable outcomes', 'csp', stable, 'Nash-stable at their CSP', toCsp, true),
        winRow('Leader rule: fixed-point leaders', 'leader', fixedLeaders,
          `${r.dyn.fixed.length} self-consistent ${plural(r.dyn.fixed.length, 'poll')}`, toPoll, true),
        winRow('Poll assumption: fixed-point winners', 'poll-assumption', [...pollWinners.keys()].sort((a, b) => a - b),
          `${r.dynPoll.fixed.length} self-consistent ${plural(r.dynPoll.fixed.length, 'poll')}`, toPollPair, true))),
    h('p', { class: 'small muted' }, 'Click a candidate to jump to it.'),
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
  const T = profile.total;
  return card('pairwise', 'Pairwise matrix',
    `Row candidate vs. column candidate: voters preferring the row candidate, and their share of all ${fmt(T)} voters.`,
    h('div', { class: 'scroll' },
      h('table', { class: 'tbl matrix' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), [...Array(n).keys()].map((j) => h('th', { title: profile.cands[j].name }, N.id(j))))),
        h('tbody', {}, [...Array(n).keys()].map((i) => h('tr', {},
          h('th', { title: profile.cands[i].name }, N.id(i)),
          [...Array(n).keys()].map((j) => {
            if (i === j) return h('td', { class: 'diag' }, '');
            const cls = P[i][j] > P[j][i] ? 'win' : P[i][j] < P[j][i] ? 'loss' : 'draw';
            return h('td', {
              class: `num ${cls}`,
              title: `${N.id(i)} vs ${N.id(j)}: ${fmt(P[i][j])}–${fmt(P[j][i])} (${pct(P[i][j], T)}–${pct(P[j][i], T)}), margin ${fmt(P[i][j] - P[j][i])}`,
            }, fmt(P[i][j]), pctTag(P[i][j], T, true));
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
    rows.push(h('tr', { 'data-cand': tier.join(' ') }, h('td', { class: 'num' }, tier.length > 1 ? `${pos}=` : pos), h('td', {}, N.chips(tier, pos === 1 ? 'win' : '')),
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
const elimIn = (rd, i) => rd.eliminated.includes(i);
const sameSet = (x, y) => x.length === y.length && x.every((i) => y.includes(i));

// Round-by-round IRV table for an irv() result. Each cell shows the tally, what it gained from the previous
// round's eliminations, and a bar of its share of the votes still in play (the tick marks a majority).
// compare: another irv() result; cells that differ from its round with the same candidates left are marked.
// compareLabel names that count in the hover text ("as cast: 12").
//
// The table is built once with a row per candidate and a cell per round, then painted from a model, so it can be
// repainted with another count: rows slide to their new order, numbers count to their new values and bars resize.
function irvModel(profile, res, compare = null, compareLabel = 'as cast') {
  const { rounds, winners } = res;
  // Rows: last eliminated first (survivors on top), then by votes in the last round each appeared in.
  const out = (i) => { const r = rounds.findIndex((x) => elimIn(x, i)); return r === -1 ? rounds.length - 1 : r; };
  const lastVotes = (i) => rounds[out(i)].tallies[i] + (winners.includes(i) ? 1e9 : 0);
  const order = [...Array(profile.n).keys()].sort((a, b) => out(b) - out(a) || lastVotes(b) - lastVotes(a) || a - b);
  const twin = (rd) => compare?.rounds.find((x) => sameSet(x.continuing, rd.continuing)) ?? null;
  const cells = order.map((i) => rounds.map((rd, k) => {
    if (!rd.continuing.includes(i)) return null;
    const v = rd.tallies[i];
    const active = rd.continuing.reduce((s, c) => s + rd.tallies[c], 0);
    const tw = twin(rd);
    const diff = !!tw && Math.abs(tw.tallies[i] - v) > 1e-9;
    return {
      v, elim: elimIn(rd, i), gain: k > 0 ? v - rounds[k - 1].tallies[i] : 0, share: active > 0 ? (100 * v) / active : 0, diff,
      title: `${pct(v, active)} of continuing votes${diff ? ` · ${compareLabel}: ${fmt(tw.tallies[i])}` : ''}`,
    };
  }));
  const exhausted = rounds.map((rd, k) => ({ v: rd.exhausted, gain: k > 0 ? rd.exhausted - rounds[k - 1].exhausted : 0 }));
  return { order, cells, exhausted, winners, nRounds: rounds.length };
}

// Count a number from its shown value to v. Fractional tallies (weighted ballots) tween at two decimals.
function tweenNum(el, v, animate) {
  const from = Number(el.dataset.v ?? v);
  el.dataset.v = v;
  cancelAnimationFrame(Number(el.dataset.raf ?? 0));
  if (!animate || from === v) { el.textContent = fmt(v); return; }
  const whole = Number.isInteger(v) && Number.isInteger(from);
  const t0 = performance.now(), dur = 1000;
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur), e = 1 - (1 - p) ** 3;
    const x = from + (v - from) * e;
    el.textContent = fmt(p === 1 ? v : whole ? Math.round(x) : Math.round(x * 100) / 100);
    if (p < 1) el.dataset.raf = requestAnimationFrame(step);
  };
  el.dataset.raf = requestAnimationFrame(step);
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Build an empty IRV table with nRounds columns; paintIrv fills it.
function irvShell(profile, nRounds) {
  const N = names(profile);
  const cell = () => h('td', { class: 'num irvcell' },
    h('span', { class: 'iv' }), h('span', { class: 'ix' }, ' ✕'), h('span', { class: 'gain', title: 'Gained from the previous round' }),
    h('span', { class: 'pct block' }), h('div', { class: 'irvbar' }, h('span', {})));
  const rounds = [...Array(nRounds).keys()];
  return h('table', { class: 'tbl irv' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Candidate'), rounds.map((k) => h('th', { class: 'num' }, `Round ${k + 1}`)))),
    h('tbody', {},
      [...Array(profile.n).keys()].map((i) => h('tr', { 'data-cand': i }, h('th', {}, N.chip(i)), rounds.map(cell))),
      h('tr', { class: 'muted exh' }, h('th', {}, 'Exhausted'),
        rounds.map(() => h('td', { class: 'num' }, h('span', { class: 'iv' }), h('span', { class: 'gain' }), h('span', { class: 'pct block' }))))));
}

function paintIrv(profile, table, m, animate = false) {
  const T = profile.total;
  animate = animate && !reducedMotion();
  const tbody = table.tBodies[0];
  const rows = new Map([...tbody.rows].filter((tr) => tr.dataset.cand !== undefined).map((tr) => [Number(tr.dataset.cand), tr]));
  const exh = tbody.querySelector('tr.exh');
  const before = animate ? new Map([...rows].map(([i, tr]) => [i, tr.getBoundingClientRect().top])) : null;
  [...table.tHead.rows[0].cells].slice(1).forEach((th, k) => th.classList.toggle('gone', k >= m.nRounds));
  const gainText = (g) => (g > 1e-9 ? ` +${fmt(g)}` : '');
  m.order.forEach((i, r) => {
    const tr = rows.get(i);
    const won = m.winners.includes(i);
    tr.classList.toggle('winrow', won);
    tr.cells[0].firstChild.classList.toggle('win', won);
    [...tr.cells].slice(1).forEach((td, k) => {
      const c = m.cells[r][k] ?? null;
      td.classList.toggle('gone', !c);
      td.classList.toggle('elim', !!c?.elim);
      td.classList.toggle('diff', !!c?.diff);
      td.title = c ? c.title : '';
      const [iv, ix, gain, pctEl, barEl] = td.children;
      if (c) {
        tweenNum(iv, c.v, animate && !td.dataset.empty);
        gain.textContent = gainText(c.gain);
        pctEl.textContent = pct(c.v, T);
      }
      ix.hidden = !c?.elim;
      barEl.firstChild.style.width = `${c ? c.share : 0}%`;
      td.dataset.empty = c ? '' : '1';
    });
    tbody.insertBefore(tr, exh);
  });
  [...exh.cells].slice(1).forEach((td, k) => {
    const e = m.exhausted[k];
    td.classList.toggle('gone', !e);
    const [iv, gain, pctEl] = td.children;
    if (e) { tweenNum(iv, e.v, animate); gain.textContent = gainText(e.gain); pctEl.textContent = pct(e.v, T); }
  });
  if (!before) return;
  // FLIP: start each moved row where it was, then let it slide to its new place.
  for (const [i, tr] of rows) {
    const dy = before.get(i) - tr.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) continue;
    tr.style.transition = 'none';
    tr.style.transform = `translateY(${dy}px)`;
    void tr.offsetHeight;
    tr.style.transition = '';
    tr.style.transform = '';
  }
}

function irvTable(profile, res, compare = null) {
  const table = irvShell(profile, res.rounds.length);
  paintIrv(profile, table, irvModel(profile, res, compare));
  return h('div', { class: 'scroll' }, table);
}

// Two counts of the election (as cast, and after a monotonicity change), as a table or a Sankey, with a toggle
// between the counts that animates either view. Table cells and Sankey bars that differ from the other count are
// highlighted; the Sankey also traces the changed voters' ballots as a gold band. The Sankey is built on first use.
function irvCompare(profile, asCast, s) {
  const after = s.after;
  const counts = {
    cast: { label: 'As cast', model: irvModel(profile, asCast, after, 'after the change'),
      note: 'Highlighted cells are the ones the change alters; hover for the new number.' },
    after: { label: 'After the change', model: irvModel(profile, after, asCast, 'as cast'),
      note: 'Highlighted cells differ from the count as cast; hover for the original number.' },
  };
  const voters = `${fmt(s.k)} changed ${plural(s.k, 'voter')}`;
  const flowNote = `The gold band traces the changed ballots (${fmt(s.k)} ${plural(s.k, 'voter')}): as cast, then as changed. Outlined bars differ from the other count; hover for its number.`;
  const table = irvShell(profile, Math.max(asCast.rounds.length, after.rounds.length));
  const tableNote = h('p', { class: 'small muted' });
  const tableView = h('div', {}, h('div', { class: 'scroll' }, table), tableNote);
  const flowView = h('div', { hidden: true });
  let sankey = null;
  const state = { view: 'table', count: 'cast' };
  const btns = { view: {}, count: {} };
  const press = () => {
    for (const [group, bs] of Object.entries(btns)) for (const [k, b] of Object.entries(bs)) b.setAttribute('aria-pressed', String(state[group] === k));
  };
  const setCount = (key, animate) => {
    state.count = key;
    press();
    paintIrv(profile, table, counts[key].model, animate && state.view === 'table');
    tableNote.textContent = counts[key].note;
    sankey?.show(key === 'cast' ? 0 : 1, animate && state.view === 'flow');
  };
  const setView = (key) => {
    state.view = key;
    press();
    if (key === 'flow' && !sankey) {
      const stripe = (side) => ({ label: voters, ballots: s.changes.map((c) => ({ count: c.count, tiers: c[side] })) });
      sankey = sankeyChart([
        { profile, res: asCast, label: 'As cast', stripe: stripe('from') },
        { profile: { ...profile, ballots: s.ballots }, res: after, label: 'After the change', stripe: stripe('to') },
      ]);
      sankey.show(state.count === 'cast' ? 0 : 1, false);
      flowView.append(h('div', { class: 'scroll' }, sankey.el), h('p', { class: 'small muted' }, flowNote));
      sankey.reveal();
    }
    tableView.hidden = key !== 'table';
    flowView.hidden = key !== 'flow';
  };
  for (const [key, label] of [['table', 'Table'], ['flow', 'Flow']]) {
    btns.view[key] = h('button', { type: 'button', class: 'seg-btn', onclick: () => { if (state.view !== key) setView(key); } }, label);
  }
  for (const [key, c] of Object.entries(counts)) {
    btns.count[key] = h('button', { type: 'button', class: 'seg-btn', onclick: () => { if (state.count !== key) setCount(key, true); } }, c.label);
  }
  setCount('cast', false);
  return [h('div', { class: 'seg-row' },
    h('div', { class: 'seg', role: 'group', 'aria-label': 'How to show the count' }, Object.values(btns.view)),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Which count to show' }, Object.values(btns.count))),
  tableView, flowView];
}

// "D, F and G"
const andList = (items) => items.map((x, k) => [k ? (k === items.length - 1 ? ' and ' : ', ') : '', x]);

// Table | Flow toggle for the IRV card. The choice is kept in ui across re-renders; only a click animates.
function irvViews(profile, res, ui) {
  const tableView = h('div', {}, irvTable(profile, res),
    h('p', { class: 'small muted' }, `Percentages are of all ${fmt(profile.total)} voters, so exhausted ballots stay in the denominator. `,
      'Bars show each candidate’s share of the votes still in play; the tick marks a majority. +N is what a candidate gained from the previous round’s eliminations.'));
  if (res.rounds.length < 2) return tableView;
  const sankey = irvSankey(profile, res);
  const flowView = h('div', {}, h('div', { class: 'scroll' }, sankey.el),
    h('p', { class: 'small muted' }, 'Each column is a round; bar and band heights are votes. Faint bands are votes that stay with a candidate; ',
      'bright bands are an eliminated candidate’s ballots moving to their next choice, or to Exhausted when nothing else is ranked. ',
      'Hover a bar to trace that candidate through the count.'));
  const views = { table: { label: 'Table', el: tableView }, flow: { label: 'Flow', el: flowView } };
  const buttons = {};
  const show = (key, animate) => {
    ui.irvView = key;
    for (const [k, v] of Object.entries(views)) {
      buttons[k].setAttribute('aria-pressed', String(k === key));
      v.el.hidden = k !== key;
    }
    if (key === 'flow' && animate) sankey.reveal();
  };
  for (const [key, v] of Object.entries(views)) {
    buttons[key] = h('button', { type: 'button', class: 'seg-btn', onclick: () => { if (ui.irvView !== key) show(key, true); } }, v.label);
  }
  show(views[ui.irvView] ? ui.irvView : 'table', false);
  return [h('div', { class: 'seg', role: 'group', 'aria-label': 'How to show the count' }, Object.values(buttons)), tableView, flowView];
}

export function irvCard(profile, r, ui = {}) {
  const N = names(profile);
  const res = r.irv;
  const batches = res.rounds.map((rd, k) => ({ rd, k })).filter(({ rd }) => rd.batch);
  const batchNote = ({ rd, k }) => {
    const sum = rd.eliminated.reduce((s, i) => s + rd.tallies[i], 0);
    const rest = rd.continuing.filter((i) => !elimIn(rd, i));
    const low = Math.min(...rest.map((i) => rd.tallies[i]));
    const next = rest.filter((i) => rd.tallies[i] <= low + 1e-9);
    return h('p', { class: 'small muted' }, `Round ${k + 1}: `, andList(rd.eliminated.map((i) => N.chip(i))),
      ` were eliminated together. Their ${fmt(sum)} votes combined are fewer than the next-lowest total, `,
      next.length === 1 ? [N.chip(next[0]), `’s ${fmt(low)}`] : [`${fmt(low)} each for `, andList(next.map((i) => N.chip(i)))],
      ', so none of them could catch up.');
  };
  return card('irv', 'Instant-runoff voting',
    res.batch ? 'The lowest candidate is eliminated each round (several at once when even together they can’t catch up); ballots transfer to their next listed preference.'
      : 'Lowest candidate is eliminated each round; ballots transfer to their next listed preference.',
    irvViews(profile, res, ui),
    batches.map(batchNote),
    res.tieBreakUsed ? h('p', { class: 'note' }, 'An elimination tie occurred; it was broken by earlier-round tallies, then by candidate file order.') : null,
    DOC('irv'));
}

// ---------- IRV monotonicity ----------
// A changed ballot, before and after, as tokens. The moved candidate glows where it lands (with an arrow) and is
// outlined where it was; mark (if any) is the losing candidate a "pass" moves past; anything the rank limit
// bumped off, or the moved candidate if dropped, is struck through at the end.
function ballotPair(profile, c, s) {
  const id = (i) => profile.cands[i].id;
  const inTo = new Set(c.to.flat());
  const arrow = s.kind === 'down' ? '↓' : '↑';
  const mark = s.kind === 'pass' ? s.cand : null;
  const tok = (i, cls, title, ...extra) => h('span', { class: `bt ${cls}`, title }, id(i), ...extra);
  const draw = (tiers, side) => {
    const parts = tiers.map((t, k) => [k ? h('span', { class: 'sep' }, '›') : null,
      t.map((i, j) => [j ? h('span', { class: 'sep' }, '=') : null,
        i === c.mover
          ? (side === 'to' ? tok(i, 'mv', 'Moved', h('span', { class: 'arrow' }, arrow)) : tok(i, 'was', 'Moved from here'))
          : tok(i, i === mark ? 'tgt' : '', i === mark ? `${id(i)} is moved past` : null)])]);
    if (side === 'to') {
      const gone = c.from.flat().filter((i) => !inTo.has(i));
      gone.forEach((i) => parts.push(h('span', { class: 'sep' }, '·'),
        tok(i, 'bump', i === c.mover ? 'Taken off the ballot' : 'Bumped off: the ballot is full')));
    }
    return h('span', { class: 'ballot' }, parts);
  };
  return [draw(c.from, 'from'), draw(c.to, 'to')];
}

// Where each candidate falls in the elimination order: [first, last] position (a batch spans several).
function elimSpans(res) {
  const span = new Map();
  let at = 0;
  for (const rd of res.rounds) {
    for (const i of rd.eliminated) span.set(i, [at, at + rd.eliminated.length - 1]);
    at += rd.eliminated.length;
  }
  return span;
}

// One-line story of a count: elimination order, then how it ended. With `compare`, candidates eliminated at a
// different point than in that count (or not at all there) are highlighted.
function irvStory(profile, res, compare = null) {
  const N = names(profile);
  const groups = res.rounds.filter((rd) => rd.eliminated.length).map((rd) => rd.eliminated);
  const mine = elimSpans(res), theirs = compare ? elimSpans(compare) : null;
  const moved = (i) => {
    if (!theirs) return false;
    const a = mine.get(i), b = theirs.get(i);
    return !b || a[1] < b[0] || b[1] < a[0];
  };
  const last = res.rounds[res.rounds.length - 1];
  const w = res.winners[0];
  const others = last.continuing.filter((i) => i !== w);
  const active = last.continuing.reduce((s, i) => s + last.tallies[i], 0);
  const end = others.length === 1
    ? [N.chip(w, 'win'), ` beats `, N.chip(others[0]), ` ${fmt(last.tallies[w])} to ${fmt(last.tallies[others[0]])}.`]
    : [N.chip(w, 'win'), ` wins round ${res.rounds.length} with a majority, ${fmt(last.tallies[w])} of ${fmt(active)} continuing votes.`];
  const chips = groups.map((g, k) => [k ? ', then ' : '',
    g.map((i, j) => [j ? ' + ' : '', N.chip(i, moved(i) ? 'chg' : '')])]);
  return [groups.length ? ['Eliminated ', chips, '. '] : '', end];
}

const KIND = {
  up: { tag: 'Winner raised', title: 'Voters rank the winner higher, and the winner loses.' },
  down: { tag: 'Loser lowered', title: 'Voters rank a losing candidate lower (or drop them), and that candidate wins.' },
  pass: { tag: 'Moved up past a loser', title: 'Another candidate jumps above a losing candidate on ballots that ranked them, never gaining on the winner, and the losing candidate wins.' },
};
const KIND_ORDER = { up: 0, down: 1, pass: 2 };

function monoCase(profile, r, s) {
  const N = names(profile);
  const T = profile.total;
  const MAX_ROWS = 8;
  const rows = [...s.changes].sort((a, b) => b.count - a.count);
  const who = ['If ', h('strong', {}, fmt(s.k)), ` ${plural(s.k, 'voter')} had `];
  const W = r.irvMono.winner;
  const lead = {
    up: [...who, 'ranked ', N.chip(s.cand, 'win'), ' higher, ', N.chip(s.newWinner, 'loss'), ' would have won instead.'],
    down: [...who, 'ranked ', N.chip(s.cand), ' lower, ', N.chip(s.cand, 'loss'), ' would have won instead of ', N.chip(W, 'win'), '.'],
    pass: [...who, 'moved ', s.movers.map((i, k) => [k ? (k === s.movers.length - 1 ? ' or ' : ', ') : '', N.chip(i)]),
      ' up past ', N.chip(s.cand), ', ', N.chip(s.cand, 'loss'), ' would have won instead of ', N.chip(W, 'win'), '.'],
  }[s.kind];
  return h('div', { class: 'mono-case' },
    h('div', { class: 'mono-head' },
      h('span', { class: 'mono-k' }, h('strong', {}, fmt(s.k)), ` ${plural(s.k, 'voter')}`, h('span', { class: 'pct' }, ` ${pct(s.k, T)}`)),
      h('span', { class: 'badge ok', title: KIND[s.kind].title }, KIND[s.kind].tag)),
    h('p', {}, lead),
    h('table', { class: 'tbl compact narrow mono-changes' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', {}, 'Ballot as cast'), h('th', {}, ''), h('th', {}, 'Changed to'))),
      h('tbody', {}, rows.slice(0, MAX_ROWS).map((c) => {
        const [from, to] = ballotPair(profile, c, s);
        return h('tr', {}, h('td', { class: 'num' }, fmt(c.count)), h('td', {}, from), h('td', { class: 'muted' }, '→'), h('td', {}, to));
      }))),
    rows.length > MAX_ROWS ? h('p', { class: 'small muted' }, `…and ${rows.length - MAX_ROWS} more ballot groups.`) : null,
    h('p', { class: 'small' }, h('span', { class: 'muted' }, 'After the change: '), irvStory(profile, s.after, r.irv)),
    h('details', {}, h('summary', {}, 'Round by round, before and after'), irvCompare(profile, r.irv, s)));
}

export function monotonicityCard(profile, r) {
  const N = names(profile);
  const m = r.irvMono;
  const sub = 'Could ranking the IRV winner higher make them lose, or ranking a loser lower make them win?';
  const make = (...body) => card('monotonicity', 'IRV monotonicity', sub, ...body, DOC('monotonicity'));
  if (m.skipped === 'tie') return make(h('p', { class: 'muted' }, 'IRV ended in a tie, so this check is skipped.'));
  if (m.skipped === 'tiebreak') return make(h('p', { class: 'muted' }, 'The IRV winner here depends on how an elimination tie is broken, so this check is skipped.'));
  if (m.majority) return make(h('p', {}, N.chip(m.winner, 'win'), ' has a majority of first preferences, so none of these failures can happen.'));
  const cases = [...m.upward, ...m.downward].sort((a, b) => a.k - b.k || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  const scope = m.full
    ? 'Every round was searched.'
    : `The last ${m.stages.length} ${plural(m.stages.length, 'round')} were searched (from ${Math.max(...m.stages)} candidates left); changes that only matter earlier are not tried.`;
  const n = profile.n;
  const limitNote = m.limit !== null
    ? `Every ballot in this file ranks at most ${m.limit} of the ${n} candidates, so changed ballots do too: a candidate added to a full ballot bumps its last choice off.`
    : m.longest < n ? `The rank limit is off, so changed ballots may rank more candidates than any ballot in the file (at most ${m.longest}).` : null;
  return make(
    cases.length
      ? [h('p', { class: 'small' }, h('span', { class: 'muted' }, 'As cast: '), irvStory(profile, r.irv)),
        h('p', { class: 'small muted' }, `${cases.length} ${plural(cases.length, 'way')} found, fewest voters first. `,
          'Glowing candidates moved; highlighted eliminations happen at a different point than as cast.'),
        cases.map((s) => monoCase(profile, r, s))]
      : h('p', { class: 'muted' }, 'None found.'),
    h('dl', { class: 'mono-kinds small muted' },
      Object.values(KIND).flatMap((x) => [h('dt', {}, h('span', { class: 'badge ok' }, x.tag)), h('dd', {}, x.title)])),
    h('p', { class: 'small muted' }, `${scope} Voter counts are the fewest this search found; another mix of ballots could need fewer. `,
      'Only the highlighted candidate moves on a changed ballot; everyone else keeps their order. ',
      '“Moved up past a loser” is shown only where it takes fewer voters than lowering that candidate directly. ',
      'Results that depend on how a tie is broken are not counted.'),
    limitNote ? h('p', { class: 'small muted' }, limitNote) : null);
}

// ---------- Plurality & Borda ----------
// extra(i) supplies the cell between the value and the bar (a share, an average, …).
function barTable(profile, vals, winners, extra = null) {
  const N = names(profile);
  const max = Math.max(...vals);
  const order = [...Array(profile.n).keys()].sort((a, b) => vals[b] - vals[a] || a - b);
  return h('table', { class: 'tbl bars' }, h('tbody', {}, order.map((i) => h('tr', { 'data-cand': i },
    h('th', {}, N.chip(i, winners.includes(i) ? 'win' : '')),
    h('td', { class: 'num' }, fmt(vals[i])),
    extra ? h('td', { class: 'num muted' }, extra(i)) : null,
    h('td', { class: 'barcell' }, bar(vals[i], max, winners.includes(i) ? 'win' : ''))))));
}

export function pluralityCard(profile, r) {
  const { tallies, winners, blank } = r.plur;
  const T = profile.total;
  return card('plurality', 'Plurality', 'First preferences only (a tie for first splits the vote equally). Shares are of all voters.',
    barTable(profile, tallies, winners, (i) => pct(tallies[i], T)),
    blank ? h('p', { class: 'small muted' }, `${fmt(blank)} blank ${plural(blank, 'ballot')} (${pct(blank, T)}).`) : null, DOC('plurality'));
}

export function bordaCard(profile, r) {
  const { scores, winners, max } = r.borda;
  const T = profile.total;
  return card('borda', 'Borda count', `n−1 = ${max} points for a first preference down to 0; ties share points, unranked candidates get 0.`,
    barTable(profile, scores, winners, (i) => `${fmt(scores[i] / T)} pts/voter`),
    h('p', { class: 'small muted' }, `Maximum possible: ${fmt(max * T)} (${max} pts/voter).`), DOC('borda'));
}

// ---------- Approval: shared ----------
// Approval tally bars plus each voter type's preference order with the approved candidates lit up.
// update() restyles everything in place, so CSS transitions animate the change from one set of ballots to the next.
// Bars are scaled to all voters, so they are comparable between updates.
function approvalViz(profile, N) {
  const bars = profile.cands.map((_, i) => {
    const chip = N.chip(i);
    const fill = h('div', { class: 'bar-fill' });
    const bar = h('div', { class: 'bar' }, fill);
    const num = h('span', { class: 'num' });
    return { i, chip, bar, fill, num, row: [chip, bar, num] };
  });
  const ks = profile.types.map((_, k) => k).sort((a, b) => profile.types[b].count - profile.types[a].count || a - b);
  const rows = ks.map((k) => {
    const t = profile.types[k];
    const cand = new Map();
    const seps = [];
    const parts = [];
    let prev = null;
    t.tiers.forEach((tier) => tier.forEach((i, j) => {
      if (prev !== null) {
        const el = h('span', { class: 'sep' }, j ? ' = ' : ' > ');
        seps.push({ el, a: prev, b: i });
        parts.push(el);
      }
      const el = h('span', { class: 'pc', title: profile.cands[i].name }, N.id(i));
      cand.set(i, el);
      parts.push(el);
      prev = i;
    }));
    const approves = h('code', {});
    const tr = h('tr', {},
      h('td', { class: 'num' }, fmt(t.count)), h('td', { class: 'num muted' }, pct(t.count, profile.total)),
      h('td', {}, h('code', { class: 'pref' }, parts)), h('td', {}, approves));
    return { k, cand, seps, approves, tr };
  });
  const barsEl = h('div', { class: 'poll-bars small' }, bars.map((b) => b.row));
  const tableEl = h('div', { class: 'scroll scroll-y' }, h('table', { class: 'tbl compact' },
    h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', { class: 'num' }, 'Share'), h('th', {}, 'Preference'), h('th', {}, 'Approves'))),
    h('tbody', {}, rows.map((r) => r.tr))));

  // win: candidates drawn green; front: candidates outlined; moved: voter types highlighted as having switched.
  const update = (tallies, ballots, { win = new Set(), front = new Set(), moved = new Set() } = {}) => {
    const max = Math.max(...tallies);
    for (const b of bars) {
      const v = tallies[b.i];
      const cls = win.has(b.i) ? 'win' : '';
      b.chip.className = `chip ${cls} ${front.has(b.i) ? 'front' : ''}`;
      b.bar.className = `bar ${cls}`;
      b.fill.style.width = `${profile.total > 0 ? (100 * v) / profile.total : 0}%`;
      b.num.className = `num ${v === max && v > 0 ? 'top' : ''}`;
      setChildren(b.num, `${fmt(v)} `, pctTag(v, profile.total));
    }
    for (const r of rows) {
      const ballot = ballots[r.k];
      for (const [i, e] of r.cand) e.classList.toggle('on', ballot.has(i));
      for (const sp of r.seps) sp.el.classList.toggle('on', ballot.has(sp.a) && ballot.has(sp.b));
      r.approves.textContent = N.setStr(ballot);
      r.tr.classList.toggle('moved', moved.has(r.k));
    }
  };
  return { barsEl, tableEl, update };
}

// Detail panel for one poll of a dynamics graph, updated in place as you move between polls.
function pollPanel(profile, N, { back, close }) {
  const title = h('span', { class: 'poll-title' });
  const backBtn = h('button', { class: 'linkbtn', type: 'button', onclick: back }, '‹ Previous poll');
  const next = h('span', {});
  const viz = approvalViz(profile, N);
  const el = h('div', { class: 'poll-detail' },
    h('h3', {}, 'Poll ', title,
      h('button', { class: 'linkbtn close', type: 'button', title: 'Close', onclick: close }, '×')),
    h('p', { class: 'small poll-nav' }, backBtn, next),
    viz.barsEl,
    h('p', { class: 'small muted' }, 'Approvals as a share of all voters. ',
      h('span', { class: 'chip front' }, 'X'), ' this poll’s frontrunners, ', h('span', { class: 'chip win' }, 'X'), ' the next poll’s.'),
    viz.tableEl);
  const update = (n) => viz.update(n.tallies, n.ballots, {
    win: new Set(n.next.flatMap((k) => k.split('|').map(Number))),
    front: new Set([n.L, n.C]),
  });
  return { el, title, backBtn, next, update };
}

// The distinct approval ballots actually cast, with how many voters cast each.
function groupedBallots(profile, N, ballots) {
  const groups = new Map();
  profile.types.forEach((t, k) => {
    const key = N.setStr(ballots[k]);
    groups.set(key, (groups.get(key) ?? 0) + t.count);
  });
  const rows = [...groups].sort((a, b) => b[1] - a[1]);
  return h('table', { class: 'tbl compact narrow' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Ballot'), h('th', { class: 'num' }, 'Voters'), h('th', { class: 'num' }, 'Share'))),
    h('tbody', {}, rows.map(([key, c]) => h('tr', {},
      h('td', {}, h('code', {}, key)), h('td', { class: 'num' }, fmt(c)), h('td', { class: 'num muted' }, pct(c, profile.total))))));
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

const groupDesc = (profile, t) => [fmt(t.count), ` ${plural(t.count, 'voter')} (${pct(t.count, profile.total)}) with `, h('code', {}, typeLabel(profile, t))];

function unstableWhy(profile, N, row, pv) {
  const d = row.deviation;
  const t = profile.types[d.type];
  return h('div', { class: 'detail-sec' },
    h('h3', {}, 'Why it is unstable'),
    h('p', { class: 'small' }, 'The ', groupDesc(profile, t), ' can switch from ', h('code', {}, N.setStr(row.ballots[d.type])),
      ' to ', h('code', {}, N.setStr(d.ballot)), ', electing ', N.chips(d.winners), d.winners.length > 1 ? ' (tie)' : '',
      ', which they prefer to ', N.chip(row.x), '.'),
    tallyCompare(profile, N, row.tallies, row.winners, d.tallies, d.winners),
    pv({ ballots: new Map([[d.type, d.ballot]]), tallies: d.tallies, winners: d.winners },
      ['the ', groupDesc(profile, t), ' switch to ', h('code', {}, N.setStr(d.ballot))]));
}

const VERDICT_ORDER = { backfire: 0, short: 1, content: 2 };

function stableWhy(profile, r, N, row, pv) {
  const { types, total: T } = profile;
  const x = row.x;
  const P = r.P;
  const out = [h('h3', {}, row.stability === 'strong' ? 'Why it is strongly stable' : 'Why it is stable')];

  out.push(row.closest
    ? h('p', { class: 'small' }, h('strong', {}, 'Closest threat: '), 'the ', groupDesc(profile, types[row.closest.type]),
      '. Their best move, approving ', h('code', {}, N.setStr(row.closest.ballot)), ', still leaves ', N.chip(x), ' ahead of ',
      N.chip(row.closest.target), ' by ', fmt(row.closest.shortfall), ` ${plural(row.closest.shortfall, 'vote')} (${pct(row.closest.shortfall, T)} of voters).`)
    : h('p', { class: 'small' }, h('strong', {}, 'No group comes close: '),
      'each one either already has ', N.chip(x), ' among its favourites or can only change the result to something it likes no better.'));

  const why = [...row.why].sort((a, b) => VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict]
    || (a.shortfall ?? 0) - (b.shortfall ?? 0) || types[b.type].count - types[a.type].count);
  out.push(h('div', { class: 'scroll-y' }, h('table', { class: 'tbl compact' },
    h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', { class: 'num' }, 'Share'), h('th', {}, 'Preference'),
      h('th', {}, 'Verdict'), h('th', {}, 'Best try'))),
    h('tbody', {}, why.map((w) => {
      const t = types[w.type];
      let badge, best;
      if (w.verdict === 'content') {
        badge = h('span', { class: 'badge win' }, 'Content');
        best = h('span', { class: 'muted' }, t.allIndifferent ? 'indifferent between all candidates (abstains)' : [N.id(x), ' is one of their favourites']);
      } else if (w.verdict === 'short') {
        badge = h('span', { class: 'badge tie' }, `Short by ${fmt(w.shortfall)}`);
        const current = w.ballot === row.ballots[w.type];
        best = [h('code', {}, N.setStr(w.ballot)), current ? h('span', { class: 'muted' }, ' (keep current)') : null,
          ' → ', N.id(x), ' ', fmt(w.tallies[x]), ' vs ', N.id(w.target), ' ', fmt(w.tallies[w.target])];
      } else {
        badge = h('span', { class: 'badge loss' }, 'Backfires');
        best = [h('code', {}, N.setStr(w.ballot)), ' → elects ', N.chips(w.winners), w.winners.length > 1 ? ' (tie)' : '', h('span', { class: 'muted' }, ', no better for them')];
      }
      return h('tr', {}, h('td', { class: 'num' }, fmt(t.count)), h('td', { class: 'num muted' }, pct(t.count, T)),
        h('td', {}, h('code', {}, typeLabel(profile, t))), h('td', {}, badge), h('td', {}, best));
    })))));
  out.push(h('p', { class: 'small muted' }, 'Each row is one group of identical voters trying every other sincere ballot together. ',
    '“Short by d”: even with their best ballot, the strongest candidate they prefer to ', N.id(x), ' still trails it by d votes (“keep current”: no switch narrows the gap). ',
    '“Backfires”: they can change the winner, but only to someone they like no more than ', N.id(x), '.'));

  if (row.stability === 'strong') {
    out.push(h('p', { class: 'small' }, N.chip(x, 'win'), ' beats every rival head-to-head, so for every rival the voters who prefer it to ',
      N.id(x), ' are outnumbered (Brams–Sanver Prop. 10):'),
    h('div', { class: 'tallies' }, [...Array(profile.n).keys()].filter((y) => y !== x).map((y) =>
      h('span', { class: 'tally' }, `vs ${N.id(y)} ${pct(P[x][y], T)}–${pct(P[y][x], T)}`))));
    if (!profile.strict) {
      out.push(h('p', { class: 'small muted' }, 'With ties, Prop. 10 is only indicative; taybif’s coalition search found no counterexample.'));
    }
  } else {
    out.push(coalitionWhy(profile, r, N, row, pv));
  }
  return h('div', { class: 'detail-sec' }, out);
}

function coalitionWhy(profile, r, N, row, pv) {
  const { types, total: T } = profile;
  const x = row.x;
  const c = row.coalition;
  const cwText = r.cw === x
    ? [N.chip(x), ' is the Condorcet winner, but with ties Brams–Sanver Prop. 10 does not apply directly. ']
    : r.cw !== null ? [N.chip(x), ' is not the Condorcet winner (', N.chip(r.cw), ' is). '] : ['There is no Condorcet winner. '];
  if (!c) {
    return h('div', { class: 'subsec' }, h('h3', {}, 'Coalitions'),
      h('p', { class: 'small' }, cwText, 'taybif’s coalition search found no group of voter types that could jointly do better. ',
        h('span', { class: 'muted' }, 'The search is a heuristic, not exhaustive. ',
          profile.strict ? 'With strict preferences, Prop. 10 says such a coalition exists.' : `With ties, ${N.id(x)} may in fact be strongly stable.`)));
  }
  const count = c.members.reduce((s, k) => s + types[k].count, 0);
  const members = [...c.members].sort((a, b) => types[b].count - types[a].count || a - b);
  return h('div', { class: 'subsec' }, h('h3', {}, 'Why it is not strongly stable'),
    h('p', { class: 'small' }, cwText, 'A coalition across voter groups can do better: the ', fmt(count), ` ${plural(count, 'voter')} (${pct(count, T)}) in `,
      members.length, ` ${plural(members.length, 'group')} who prefer `, N.chip(c.y), ' to ', N.chip(x), ' switch together:'),
    h('div', { class: 'scroll-y' }, h('table', { class: 'tbl compact' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num' }, 'Voters'), h('th', { class: 'num' }, 'Share'), h('th', {}, 'Preference'), h('th', {}, 'Switch'))),
      h('tbody', {}, members.map((k) => h('tr', {},
        h('td', { class: 'num' }, fmt(types[k].count)), h('td', { class: 'num muted' }, pct(types[k].count, T)),
        h('td', {}, h('code', {}, typeLabel(profile, types[k]))),
        h('td', {}, h('code', {}, N.setStr(row.ballots[k])), ' → ', h('code', {}, N.setStr(c.ballots.get(k))))))))),
    tallyCompare(profile, N, row.tallies, row.winners, c.tallies, c.winners),
    pv({ ballots: c.ballots, tallies: c.tallies, winners: c.winners },
      ['the ', fmt(count), ` ${plural(count, 'voter')} in `, members.length, ` ${plural(members.length, 'group')} who prefer `, N.chip(c.y), ' to ', N.chip(x), ' switch together']),
    h('p', { class: 'small' }, 'Result: ', N.chips(c.winners, 'win'), c.winners.length > 1 ? ' (tie)' : '',
      ', which every member of the coalition prefers to ', N.chip(x), '.', members.length > 1 ? ' No single group could do this alone.' : ''));
}

// Stability explanation for one CSP row (only unique AV outcomes have a stability).
function cspAnalysis(profile, r, N, row, pv) {
  if (row.status === 'unique') return row.deviation ? unstableWhy(profile, N, row, pv) : stableWhy(profile, r, N, row, pv);
  return h('div', { class: 'detail-sec' }, h('h3', {}, 'Stability'),
    h('p', { class: 'small muted' }, N.chip(row.x), row.status === 'tied'
      ? [' only ties for first at its CSP, with ', N.list(row.winners.filter((w) => w !== row.x)), ', so it cannot win outright and stability is not assessed.']
      : [' loses even at its own CSP (beaten by ', N.list(row.beatenBy), '), so it is never an AV outcome and stability does not apply.']));
}

export function cspCard(profile, r, ui) {
  const N = names(profile);
  const a = r.csp;
  const s = a.settings;
  const byX = new Map(a.rows.map((row) => [row.x, row]));
  // The selected candidate is kept across re-renders by id; default to the first unique AV outcome.
  const idx = new Map(profile.cands.map((c, i) => [c.id, i]));
  let sel = idx.get(ui.cspSel);
  if (!byX.has(sel)) sel = (a.rows.find((row) => row.status === 'unique') ?? a.rows[0])?.x;

  const tbody = h('tbody');
  const trs = new Map();
  for (const row of a.rows) {
    const [st, stc] = STATUS[row.status];
    const stab = row.stability ? STAB[row.stability] : null;
    const tr = h('tr', { 'data-cand': row.x, class: 'pick', title: `Show CSP(${N.id(row.x)})`, onclick: () => select(row.x) },
      h('th', {}, N.chip(row.x, row.status === 'unique' ? 'win' : '')),
      h('td', {}, h('span', { class: `badge ${stc}` }, st),
        row.status === 'none' ? h('span', { class: 'small muted' }, ' beaten by ', N.list(row.beatenBy)) : null,
        row.status === 'tied' ? h('span', { class: 'small muted' }, ' with ', N.list(row.winners.filter((w) => w !== row.x))) : null),
      h('td', {}, stab ? h('span', { class: `badge ${stab[1]}` }, stab[0], row.stability === 'strong' && !a.strictPrefs ? '*' : '') : h('span', { class: 'muted' }, '—')),
      h('td', { class: 'tallies' }, tallySpans(profile, N, row.tallies, row.winners)),
      h('td', { class: 'num' }, h('button', { class: 'linkbtn', type: 'button', onclick: (e) => { e.stopPropagation(); select(row.x); } }, 'Show ›')));
    tbody.append(tr);
    trs.set(row.x, tr);
  }

  // One panel below the table, updated in place so the bars and glows animate from one CSP to the next.
  const viz = approvalViz(profile, N);
  const title = h('span', { class: 'poll-title' });
  const picker = h('span', { class: 'csp-picker' });
  const analysis = h('div', {});
  const ballots = h('div', {});
  const previewNote = h('p', { class: 'small preview-note', hidden: true });
  const panel = h('div', { class: 'poll-detail csp-panel' },
    h('h3', {}, title),
    h('p', { class: 'small poll-nav' }, 'Show CSP of: ', picker),
    viz.barsEl,
    previewNote,
    h('p', { class: 'small muted' }, 'Approvals as a share of all voters. ',
      h('span', { class: 'chip front' }, 'X'), ' the candidate X, ', h('span', { class: 'chip win' }, 'X'), ' the winner(s) at CSP(X). ',
      'Voters who rank X last approve only their top choice; everyone else approves X and everything they prefer to it.'),
    viz.tableEl,
    analysis,
    ballots);

  // Previewing a deviation: the bars and glows animate to the ballots after the switch, the voter groups
  // that switch are highlighted, and the same button (or the note above the table) goes back to CSP(X).
  let active = null; // { btn, label } of the deviation being previewed
  const showCsp = (row) => viz.update(row.tallies, row.ballots, { win: new Set(row.winners), front: new Set([row.x]) });
  const setActive = (next) => {
    if (active) { active.btn.textContent = active.label; active.btn.setAttribute('aria-pressed', 'false'); }
    active = next;
    if (active) { active.btn.textContent = `‹ Back to CSP(${N.id(sel)})`; active.btn.setAttribute('aria-pressed', 'true'); }
  };
  const endPreview = () => {
    setActive(null);
    previewNote.hidden = true;
    showCsp(byX.get(sel));
  };
  // dev: { ballots: Map voter type -> new ballot, tallies, winners }; who: describes the switch.
  const pv = (dev, who) => {
    const label = 'Preview this switch ›';
    const btn = h('button', { class: 'linkbtn', type: 'button', 'aria-pressed': 'false', title: 'Show the ballots and tally after this switch' }, label);
    btn.addEventListener('click', () => {
      if (active?.btn === btn) { endPreview(); return; }
      const row = byX.get(sel);
      const after = row.ballots.slice();
      for (const [k, b] of dev.ballots) after[k] = b;
      setActive({ btn, label });
      viz.update(dev.tallies, after, { win: new Set(dev.winners), front: new Set([row.x]), moved: new Set(dev.ballots.keys()) });
      setChildren(previewNote, h('strong', {}, 'Previewing: '), who, ', electing ', N.chips(dev.winners, 'win'),
        dev.winners.length > 1 ? ' (tie)' : '', '. Highlighted rows switched. ',
        h('button', { class: 'linkbtn', type: 'button', onclick: endPreview }, `‹ Back to CSP(${N.id(row.x)})`));
      previewNote.hidden = false;
      viz.barsEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return h('p', { class: 'small' }, btn);
  };

  function select(x) {
    const row = byX.get(x);
    if (!row) return;
    sel = x;
    active = null;
    previewNote.hidden = true;
    previewNote.replaceChildren();
    ui.cspSel = N.id(x);
    for (const [y, tr] of trs) tr.classList.toggle('sel', y === x);
    const [st, stc] = STATUS[row.status];
    const stab = row.stability ? STAB[row.stability] : null;
    setChildren(title, `CSP(${N.id(x)})`, h('span', { class: `badge ${stc}` }, st),
      stab ? h('span', { class: `badge ${stab[1]}` }, stab[0], row.stability === 'strong' && !a.strictPrefs ? '*' : '') : null);
    setChildren(picker, a.rows.map((rw) => h('button', {
      type: 'button', class: `chip chipbtn ${rw.status === 'unique' ? 'win' : ''} ${rw.x === x ? 'front' : ''}`,
      title: `Show CSP(${N.id(rw.x)})`, 'aria-pressed': String(rw.x === x), onclick: () => select(rw.x),
    }, N.id(rw.x))));
    showCsp(row);
    setChildren(analysis, cspAnalysis(profile, r, N, row, pv));
    setChildren(ballots, h('details', {}, h('summary', {}, 'Distinct ballots cast at CSP(', N.id(x), ')'),
      groupedBallots(profile, N, row.ballots)));
  }
  if (sel !== undefined) select(sel);
  ui.openCsp = (x) => {
    if (!byX.has(x)) return null;
    select(x);
    return panel;
  };

  return card('csp', 'Approval voting: critical strategy profiles',
    'CSP(X): voters who rank X last approve only their top choice; everyone else approves X and the candidates they prefer to X. X can win under sincere approval voting exactly when it wins at CSP(X).',
    h('div', { class: 'scroll' },
      h('table', { class: 'tbl csp' },
        h('thead', {}, h('tr', {}, h('th', {}, 'X'), h('th', {}, 'Outcome at CSP(X)'), h('th', {}, 'Stability'), h('th', {}, 'Approval tally at CSP(X)'), h('th', {}, ''))),
        tbody)),
    h('p', { class: 'small muted' },
      `Settings: ${s.sincerity === 'brams' ? 'Brams–Fishburn sincerity' : 'strict sincerity'}, admissibility ${s.admissible ? 'enforced' : 'not enforced'}. `,
      'Stable: no group of identical voters can switch to another sincere ballot and get an outcome they prefer. Strongly stable: no coalition can (Brams–Sanver Prop. 10: the unique Condorcet winner). ',
      'Pick a row to see how everyone votes at that CSP and why it is or is not stable.'),
    a.rows.length ? panel : null,
    !a.strictPrefs ? h('p', { class: 'note' }, '* Some ballots contain ties or unranked candidates. Brams–Sanver Prop. 10 is proved for strict preferences, so here a Condorcet winner is labelled strongly stable only if taybif’s coalition search finds no counterexample. The search is not exhaustive, so treat the label as indicative. Nash stability is still checked exhaustively.') : null,
    a.truncated ? h('p', { class: 'note' }, 'Some tied groups were too large to enumerate every subset; only whole-tier and single-candidate deviations were checked for them.') : null,
    DOC('csp'));
}

// ---------- Approval: poll dynamics (leader rule, poll assumption) ----------
const DYN_CARDS = {
  leader: {
    title: 'Approval voting: leader-rule poll dynamics',
    desc: 'Each node is a poll (leader › challenger). Every voter approves the candidates they prefer to the leader, plus the leader if they prefer it to the challenger. Arrows point to the poll the resulting tally produces; ties in first or second place give several arrows.',
    tie: (s) => (s.leaderTie === 'approve' ? 'approve L' : "don't approve L"),
    tieLabel: 'L~C indifference',
  },
  'poll-assumption': {
    title: 'Approval voting: poll-assumption dynamics',
    desc: 'Each node is a poll naming two frontrunners, in either order. Every voter approves the frontrunner they prefer, plus every candidate they prefer to it. Each label lists first the frontrunner with more approvals, so a fixed point reads winner – runner-up. Arrows point to the top two of the resulting tally; ties in first or second place give several arrows.',
    tie: (s) => (s.leaderTie === 'approve' ? 'approve both' : 'approve neither'),
    tieLabel: 'Indifference between the frontrunners',
  },
};

export const leaderCard = (profile, r, ui) => dynamicsCard(profile, r.dyn, r.settings, ui, 'leader');
export const pollAssumptionCard = (profile, r, ui) => dynamicsCard(profile, r.dynPoll, r.settings, ui, 'poll-assumption');

// Candidates that win (are first in the tally) at a fixed point, each with the first such poll.
export function fixedWinners(d) {
  const out = new Map();
  for (const n of d.fixed) {
    const max = Math.max(...n.tallies);
    n.tallies.forEach((v, i) => { if (v === max && !out.has(i)) out.set(i, n); });
  }
  return out;
}

function dynamicsCard(profile, d, settings, ui, anchor) {
  const cfg = DYN_CARDS[anchor];
  ui = (ui[anchor] ??= {}); // per-card view state, kept across re-renders
  const N = names(profile);
  const { unordered, sep } = d.strategy;
  const pollStr = (k) => d.byKey.get(k).order.map(N.id).join(` ${sep} `);
  const many = d.nodes.length > 30;
  ui.hideSources ??= many;
  const startSet = new Set(d.start);

  // Clicking a node shows that poll's ballots and tally below the graph. The panel is updated in place
  // as you move between polls, so the tally bars and the approval glows animate from one poll to the next.
  if (ui.selectedPoll && !d.byKey.has(ui.selectedPoll)) ui.selectedPoll = null;
  ui.history = (ui.history ?? []).filter((k) => d.byKey.has(k));
  const detail = h('div', { class: 'poll-detail-wrap' });
  let graph = null;
  let panel = null;
  const show = (key) => {
    ui.selectedPoll = key;
    if (!key) ui.history = [];
    graph?.select(key);
    showDetail();
  };
  // Move to a poll. Only "next poll" steps are remembered, so Previous retraces the path the dynamics took
  // from wherever you jumped in; jumping anywhere else (graph click, badge, summary link) starts a new path.
  // Moving to the poll already shown does nothing.
  const go = (key, step = false) => {
    if (key === ui.selectedPoll) return;
    if (step && ui.selectedPoll) ui.history.push(ui.selectedPoll);
    else ui.history = [];
    show(key);
  };
  const back = () => { if (ui.history.length) show(ui.history.pop()); };
  const select = (key) => (key === ui.selectedPoll ? show(null) : go(key)); // graph clicks toggle
  ui.selectPoll = go;
  const showDetail = () => {
    const n = ui.selectedPoll && d.byKey.get(ui.selectedPoll);
    if (!n) { detail.replaceChildren(); panel = null; return; }
    if (!panel) { panel = pollPanel(profile, N, { back, close: () => show(null) }); detail.replaceChildren(panel.el); }
    const fixed = n.next.includes(n.key);
    setChildren(panel.title, h('span', { class: `badge ${fixed ? 'win' : ''}` }, pollStr(n.key)),
      fixed ? h('span', { class: 'small muted' }, 'fixed point') : null,
      startSet.has(n.key) ? h('span', { class: 'small muted' }, 'starting poll') : null);
    panel.backBtn.disabled = !ui.history.length;
    panel.backBtn.title = ui.history.length ? `Back to ${pollStr(ui.history.at(-1))}` : 'No previous poll';
    setChildren(panel.next, n.next.length > 1 ? 'Next polls (tie): ' : 'Next poll: ',
      n.next.map((k, j) => [j ? ' ' : null, k === n.key
        ? h('button', { class: 'linkbtn', type: 'button', disabled: true, title: 'Fixed point: this poll leads back to itself' }, pollStr(k), ' ↺')
        : h('button', { class: 'linkbtn', type: 'button', title: 'Go to this poll', onclick: () => go(k, true) }, pollStr(k), ' ›')]));
    panel.update(n);
  };
  const graphWrap = h('div', { class: 'graph-wrap' });
  const draw = () => {
    graph = pollGraph(profile, d, { hideSources: ui.hideSources, trace: !!ui.trace, selected: ui.selectedPoll, onSelect: select });
    graphWrap.replaceChildren(graph);
  };
  draw();
  showDetail();
  const check = (prop, text) => h('label', { class: 'check small' },
    h('input', { type: 'checkbox', checked: !!ui[prop], onchange: (e) => { ui[prop] = e.target.checked; draw(); } }), ` ${text}`);
  const toggles = h('span', { class: 'toggles' },
    check('hideSources', 'Hide polls that no poll leads to'), check('trace', 'Dim polls not reachable from the start'));
  const pollBtn = (k, cls, text = pollStr(k)) =>
    h('button', { class: `badge ${cls} badgebtn`, type: 'button', title: 'Show this poll', onclick: () => go(k) }, text);
  const compStr = (comp) => (comp.length === 1 ? pollStr(comp[0]) : `{ ${comp.map(pollStr).join(' · ')} }`);

  const cycles = d.cycles.map((comp) => h('li', {}, h('span', { class: 'badge tie' }, comp.map(pollStr).join(' · '))));
  const attractors = d.attractors.map((comp) => h('li', {},
    h('span', { class: `badge ${comp.length === 1 ? 'win' : 'tie'}` }, comp.length === 1 ? pollStr(comp[0]) : `{ ${comp.map(pollStr).join(' · ')} }`)));

  const table = h('details', {}, h('summary', {}, `All ${d.nodes.length} polls`),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl compact' },
      h('thead', {}, h('tr', {}, unordered ? h('th', { colspan: 2 }, 'Frontrunners') : [h('th', {}, 'Leader'), h('th', {}, 'Challenger')],
        h('th', {}, 'Approval tally'), h('th', {}, 'Next poll(s)'))),
      h('tbody', {}, d.nodes.map((n) => h('tr', { class: n.next.includes(n.key) ? 'fixedrow' : '' },
        h('td', {}, N.chip(n.order[0])), h('td', {}, N.chip(n.order[1])),
        h('td', { class: 'tallies' }, tallySpans(profile, N, n.tallies, [])),
        h('td', {}, n.next.map(pollStr).join(' / '), n.next.includes(n.key) ? h('span', { class: 'badge win' }, 'fixed') : null)))))));

  return card(anchor, cfg.title, cfg.desc,
    h('div', { class: 'dyn-summary' },
      h('div', {}, h('h3', {}, 'Fixed points'), d.fixed.length
        ? h('ul', {}, d.fixed.map((n) => h('li', {}, h('span', { class: 'badge win' }, pollStr(n.key)))))
        : h('p', { class: 'muted' }, 'None — no poll reproduces itself.')),
      h('div', {}, h('h3', {}, 'Cycles'), cycles.length ? h('ul', {}, cycles) : h('p', { class: 'muted' }, 'None')),
      h('div', {}, h('h3', {}, 'Attractors'), attractors.length ? h('ul', {}, attractors) : h('p', { class: 'muted' }, 'None'),
        h('p', { class: 'small muted' }, 'Groups of polls the dynamics can enter but never leave.')),
      h('div', {}, h('h3', {}, d.start.length > 1 ? 'Starting polls (tie)' : 'Starting poll'),
        h('ul', {}, d.start.map((k) => h('li', {}, pollBtn(k, 'start')))),
        h('p', { class: 'small muted' }, d.startAttractors.length > 1 ? 'Can end in: ' : 'Ends in: ',
          d.startAttractors.map((comp, j) => [j ? ' ' : null, pollBtn(comp[0], comp.length === 1 ? 'win' : 'tie', compStr(comp))])),
        h('p', { class: 'small muted' }, 'Everyone approves only their top choice(s).'))),
    h('div', { class: 'graph-controls' }, toggles,
      h('span', { class: 'legend-inline small' }, h('span', { class: 'start-key' }, '→'), ' starting poll',
        h('span', { class: 'dot fixed' }), ' fixed point ', h('span', { class: 'dot attractor' }), ' attractor ', h('span', { class: 'dot source' }), ' unreachable')),
    graphWrap,
    h('p', { class: 'small muted' }, `${cfg.tieLabel}: ${cfg.tie(settings)}. Hover a node to highlight its arrows; click it to see the ballots cast in that poll.`),
    detail,
    table, DOC(anchor));
}
