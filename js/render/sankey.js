// SVG Sankey diagrams of IRV counts: one column per round, a bar per continuing candidate (plus Exhausted at the
// bottom) with height proportional to votes, and bands carrying votes from each round to the next. Bands that stay
// with a candidate are faint; transfers from eliminated candidates are drawn brighter.
//
// A chart can hold several counts of the same election ("states", e.g. as cast and after a change) and morph
// between them: every bar, band and label is keyed (round, candidate, destination), so what exists in both counts
// slides and resizes, and what exists in only one grows from or shrinks to nothing. A state may also carry a
// `stripe`: a subset of its ballots (the changed voters) traced as a gold band along the top of each band they ride.
import { h, s, fmt, pct } from './dom.js';
import { irvFlows, EXHAUSTED } from '../methods/simple.js';

// Categorical slots (validated for the dark surface, adjacent CVD ΔE ≥ 10), assigned by first-round rank so the
// leading candidates get colors; past eight, candidates share a neutral gray (they're still labeled).
const SLOTS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const OTHER = '#7d8596';
const EXH_COLOR = '#4a5263';

const NODE_W = 14, GAP = 10, EXH_GAP = 30, HEAD = 26, PAD_L = 2, PAD_R = 124, PLOT_H = 300, TARGET_W = 880;
const MIN_LABEL = 16; // px of bar plus the gap below it: a one-line label needs this much (else the tooltip carries it)
const MORPH_MS = 900;
let uid = 0;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, e) => a + (b - a) * e;

// states: [{ profile, res, label?, stripe? }]. All states must be counts of the same candidates and voter total.
// stripe: { ballots, label } — ballots (a subset of the state's) to trace in gold.
export function sankeyChart(states) {
  const profile = states[0].profile;
  const T = profile.total;
  const nCols = Math.max(...states.map((st) => st.res.rounds.length));
  const id = (c) => (c === EXHAUSTED ? 'Exhausted' : profile.cands[c].id);
  const fullName = (c) => (c === EXHAUSTED ? 'Exhausted ballots' : profile.cands[c].name);

  // Row order and colors come from the first state, so they hold still while the chart morphs.
  const base = states[0].res;
  const out = (i) => { const r = base.rounds.findIndex((x) => x.eliminated.includes(i)); return r === -1 ? 1e9 : r; };
  const first = base.rounds[0].tallies;
  const order = [...Array(profile.n).keys()].sort((a, b) => out(b) - out(a) || first[b] - first[a] || a - b);
  const rank = [...Array(profile.n).keys()].sort((a, b) => first[b] - first[a] || a - b);
  const color = new Map(rank.map((c, k) => [c, k < SLOTS.length ? SLOTS[k] : OTHER]));
  color.set(EXHAUSTED, EXH_COLOR);

  const cols = (res) => res.rounds.map((rd) => [...order.filter((c) => rd.continuing.includes(c) && rd.tallies[c] > 1e-9),
    ...(rd.exhausted > 1e-9 ? [EXHAUSTED] : [])]);
  // Exhausted ballots get their own lane along the bottom, sized for the most there ever are and set apart from the
  // candidates by a wider gap and a dashed rule, so a pile of exhausted ballots never reads as another candidate.
  const maxNodes = Math.max(...states.flatMap((st) => cols(st.res).map((col) => col.filter((c) => c !== EXHAUSTED).length)));
  const exhMax = Math.max(...states.flatMap((st) => st.res.rounds.map((rd) => rd.exhausted)));
  const lane = exhMax > 1e-9;
  const scale = (PLOT_H - (maxNodes - 1) * GAP - (lane ? EXH_GAP : 0)) / (T + exhMax);
  const laneTop = HEAD + T * scale + (maxNodes - 1) * GAP + EXH_GAP;
  const colW = nCols > 1 ? Math.max(120, Math.min(380, (TARGET_W - PAD_L - NODE_W - PAD_R) / (nCols - 1))) : 0;
  const W = PAD_L + (nCols - 1) * colW + NODE_W + PAD_R;
  const H = HEAD + PLOT_H + 4;
  const x = (k) => PAD_L + k * colW;

  const layouts = states.map((st) => layout(st, cols(st.res), scale));
  const multi = states.length > 1;

  // ---- elements, one per key across all states ----
  const clipId = `sk-clip-${++uid}`;
  const clipRect = s('rect', { x: 0, y: 0, width: W, height: H });
  const svg = s('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'sankey', role: 'img', width: W, height: H,
    style: `max-width:${W}px; min-width:${Math.min(W, 560)}px`,
    'aria-label': `Vote flows across the rounds of instant-runoff counting. Switch to Table for the numbers.`,
  }, s('defs', {}, s('clipPath', { id: clipId }, clipRect)));

  const heads = [...Array(nCols).keys()].map((k) =>
    s('text', { x: x(k) + NODE_W / 2, y: 14, 'text-anchor': k === 0 ? 'start' : 'middle', class: 'sk-head' }, `Round ${k + 1}`));
  svg.append(s('g', { class: 'sk-heads' }, heads));
  if (lane) {
    svg.append(s('line', { x1: 0, x2: x(nCols - 1) + NODE_W, y1: laneTop - EXH_GAP / 2, y2: laneTop - EXH_GAP / 2, class: 'sk-rule' }));
  }

  const union = (pick) => [...new Set(layouts.flatMap((L) => [...pick(L).keys()]))];
  // Per element: g[i] is its geometry in state i, or null if absent there.
  const mkBands = (pick, cls) => union(pick).map((key) => {
    const g = layouts.map((L) => pick(L).get(key) ?? null);
    const any = g.find(Boolean);
    const kind = any.from === any.to ? 'stay' : any.to === EXHAUSTED ? 'move toexh' : 'move';
    const el = s('path', { fill: cls === 'sk-stripe' ? null : color.get(any.from), class: `${cls} ${kind}` });
    return { el, g, kind: cls };
  });
  const links = mkBands((L) => L.links, 'sk-link');
  const stripes = mkBands((L) => L.stripes, 'sk-stripe');
  svg.append(s('g', { class: 'sk-links', 'clip-path': `url(#${clipId})` }, links.map((b) => b.el), stripes.map((b) => b.el)));

  const nodes = union((L) => L.nodes).map((key) => {
    const g = layouts.map((L) => L.nodes.get(key) ?? null);
    const any = g.find(Boolean);
    const el = s('rect', { x: x(any.k), width: NODE_W, fill: color.get(any.c), class: 'sk-node', tabindex: 0 });
    // One label per state (its numbers differ); they travel with the bar and cross-fade.
    const labels = g.map((n, i) => (n && (n.h + GAP >= MIN_LABEL || n.c === EXHAUSTED) ? nodeLabel(n, i) : null));
    return { el, g, labels, c: any.c, k: any.k };
  });
  svg.append(s('g', { class: 'sk-nodes' }, nodes.map((n) => n.el)),
    s('g', { class: 'sk-labels' }, nodes.flatMap((n) => n.labels.filter(Boolean))));

  function nodeLabel(n, i) {
    const won = n.k === states[i].res.rounds.length - 1 && states[i].res.winners.includes(n.c);
    const two = n.h >= 28;
    return s('g', { class: 'sk-lab' }, s('text', { x: 0, y: two ? -2 : 4, class: `sk-label${won ? ' win' : ''}${n.c === EXHAUSTED ? ' exh' : ''}` },
      s('tspan', { class: 'sk-id' }, id(n.c)),
      n.elim ? s('tspan', { class: 'sk-x' }, ' ✕') : null,
      won ? s('tspan', {}, ' ✓') : null,
      two ? s('tspan', { x: 0, dy: 13, class: 'sk-v' }, fmt(n.v)) : s('tspan', { class: 'sk-v' }, ` ${fmt(n.v)}`)));
  }

  // ---- drawing at a point between two states ----
  const band = (k, y0, y1, t) => {
    const x0 = x(k) + NODE_W, x1 = x(k + 1), xm = (x0 + x1) / 2;
    return `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}L${x1},${y1 + t}C${xm},${y1 + t} ${xm},${y0 + t} ${x0},${y0 + t}Z`;
  };
  // An absent end keeps the other end's place with zero size, so it grows from (or shrinks to) a line.
  const ends = (g, a, b) => {
    const none = { ...(g[a] ?? g[b] ?? g.find(Boolean)), t: 0, h: 0 };
    return [g[a] ?? none, g[b] ?? none];
  };

  let cur = 0;
  const paint = (a, b, e) => {
    for (const { el, g } of [...links, ...stripes]) {
      const [p, q] = ends(g, a, b);
      el.setAttribute('d', band(p.k, lerp(p.y0, q.y0, e), lerp(p.y1, q.y1, e), Math.max(0, lerp(p.t, q.t, e))));
    }
    for (const n of nodes) {
      const [p, q] = ends(n.g, a, b);
      const y = lerp(p.y, q.y, e), hh = Math.max(0, lerp(p.h, q.h, e));
      n.el.setAttribute('y', y);
      n.el.setAttribute('height', hh);
      n.el.setAttribute('rx', Math.min(3, hh / 2));
      n.labels.forEach((lab, i) => {
        if (!lab) return;
        lab.setAttribute('transform', `translate(${x(n.k) + NODE_W + 5},${y + hh / 2})`);
        lab.style.opacity = i === a && i === b ? 1 : i === a ? 1 - e : i === b ? e : 0;
      });
    }
  };

  // Classes that describe the current state: presence, eliminations, and (with several states) what differs.
  const other = (i) => (i === 0 ? 1 : 0);
  const settle = (i) => {
    cur = i;
    for (const b of [...links, ...stripes]) b.el.classList.toggle('absent', !b.g[i]);
    for (const n of nodes) {
      const g = n.g[i], o = multi ? n.g[other(i)] : g;
      n.el.classList.toggle('absent', !g);
      n.el.classList.toggle('elim', !!g?.elim);
      n.el.classList.toggle('diff', multi && !!g && (!o || Math.abs(o.v - g.v) > 1e-9));
      n.el.setAttribute('aria-label', g ? `${fullName(n.c)}, round ${n.k + 1}: ${fmt(g.v)} votes${g.elim ? ', eliminated' : ''}` : '');
      if (g) n.el.removeAttribute('aria-hidden'); else n.el.setAttribute('aria-hidden', 'true');
      n.el.setAttribute('tabindex', g ? 0 : -1);
    }
    heads.forEach((el, k) => el.classList.toggle('absent', k >= states[i].res.rounds.length));
  };

  let raf = 0;
  const show = (i, animate = true) => {
    cancelAnimationFrame(raf);
    hide();
    const from = cur;
    settle(i);
    if (!animate || from === i || reducedMotion()) { paint(i, i, 1); return; }
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / MORPH_MS);
      const e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
      paint(from, i, e);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  settle(0);
  paint(0, 0, 1);

  // ---- hover / focus: tooltip, and a candidate's bands highlighted across every round ----
  const tip = h('div', { class: 'sk-tip', hidden: true });
  const wrap = h('div', { class: 'sankey-wrap' }, svg, tip);
  const keyLine = (c) => h('span', { class: 'sk-key', style: `background:${c === null ? 'var(--tie)' : color.get(c)}` });
  const row = (strong, ...rest) => h('div', {}, h('strong', {}, strong), ...rest);
  const value = (i, k, c) => layouts[i].nodes.get(`${k}:${c}`)?.v ?? 0;

  const tipForBand = (b) => {
    const l = b.g[cur];
    if (b.kind === 'sk-stripe') {
      const what = l.from === l.to ? `stay with ${id(l.from)}` : `${id(l.from)} → ${id(l.to)}`;
      return [h('div', { class: 'sk-tip-h' }, keyLine(null), states[cur].stripe.label), row(fmt(l.v), ` of them: ${what}`)];
    }
    if (l.from === EXHAUSTED) return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), 'Already exhausted'), row(fmt(l.v), ' ballots')];
    if (l.from === l.to) return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), `${id(l.from)} keeps`), row(fmt(l.v), ' votes into round ', String(l.k + 2))];
    return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), `${id(l.from)} → ${id(l.to)}`),
      row(fmt(l.v), ' votes'), h('div', { class: 'muted' }, `${pct(l.v, value(cur, l.k, l.from))} of ${id(l.from)}’s round-${l.k + 1} votes`)];
  };
  const tipForNode = (n) => {
    const g = n.g[cur];
    const lines = [h('div', { class: 'sk-tip-h' }, keyLine(n.c), `${fullName(n.c)} · round ${n.k + 1}`),
      row(fmt(g.v), n.c === EXHAUSTED ? ' ballots' : ' votes')];
    if (n.c === EXHAUSTED) lines.push(h('div', { class: 'muted' }, `${pct(g.v, T)} of all voters`));
    else {
      const rd = states[cur].res.rounds[n.k];
      lines.push(h('div', { class: 'muted' }, `${pct(g.v, rd.continuing.reduce((sum, c) => sum + rd.tallies[c], 0))} of continuing votes`));
    }
    if (g.elim) lines.push(h('div', { class: 'sk-elim' }, 'Eliminated this round'));
    const res = states[cur].res;
    if (n.k === res.rounds.length - 1 && res.winners.includes(n.c)) lines.push(h('div', { class: 'sk-win' }, 'Winner'));
    if (multi) {
      const o = n.g[other(cur)];
      if (!o || Math.abs(o.v - g.v) > 1e-9) {
        lines.push(h('div', { class: 'sk-diff' }, `${states[other(cur)].label}: `,
          o ? fmt(o.v) : n.k >= states[other(cur)].res.rounds.length ? 'no such round' : 'already out'));
      }
    }
    return lines;
  };

  const place = (clientX, clientY) => {
    const box = wrap.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX - box.left + 14, top = clientY - box.top + 14;
    if (left + tw > box.width) left = clientX - box.left - tw - 14;
    if (top + th > box.height) top = clientY - box.top - th - 14;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${Math.max(0, top)}px`;
  };

  const highlight = (c) => {
    svg.classList.toggle('focus', c !== null);
    for (const b of [...links, ...stripes]) {
      const l = b.g[cur];
      b.el.classList.toggle('on', c !== null && !!l && (l.from === c || l.to === c));
    }
    for (const n of nodes) n.el.classList.toggle('on', c !== null && n.c === c);
  };

  function hide() { tip.hidden = true; highlight(null); }
  const showTip = (lines, clientX, clientY) => {
    tip.replaceChildren(...lines);
    tip.hidden = false;
    place(clientX, clientY);
  };

  for (const b of [...links, ...stripes]) {
    b.el.addEventListener('pointermove', (e) => {
      if (!b.g[cur]) return;
      showTip(tipForBand(b), e.clientX, e.clientY);
      highlight(null); svg.classList.add('focus'); b.el.classList.add('on');
    });
    b.el.addEventListener('pointerleave', hide);
  }
  for (const n of nodes) {
    const on = (cx, cy) => { if (!n.g[cur]) return; showTip(tipForNode(n), cx, cy); highlight(n.c); };
    n.el.addEventListener('pointermove', (e) => on(e.clientX, e.clientY));
    n.el.addEventListener('pointerleave', hide);
    n.el.addEventListener('focus', () => { const r = n.el.getBoundingClientRect(); on(r.right, r.top); });
    n.el.addEventListener('blur', hide);
  }

  // Bands sweep in left to right.
  const reveal = () => {
    if (reducedMotion()) { clipRect.setAttribute('width', W); return; }
    const t0 = performance.now(), dur = 1100;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - (1 - p) ** 3;
      clipRect.setAttribute('width', W * e);
      if (p < 1) requestAnimationFrame(step);
    };
    clipRect.setAttribute('width', 0);
    requestAnimationFrame(step);
  };

  return { el: wrap, reveal, show };

  // Positions of every bar, band and stripe for one count. Bands leave each source bar in target order and enter
  // each target bar in source order, so they cross no more than they must.
  function layout(st, cols, scale) {
    const { res } = st;
    const nodes = new Map();
    cols.forEach((col, k) => {
      let y = HEAD;
      for (const c of col) {
        if (c === EXHAUSTED) y = laneTop;
        const v = c === EXHAUSTED ? res.rounds[k].exhausted : res.rounds[k].tallies[c];
        const hgt = v * scale;
        const elim = c !== EXHAUSTED && res.rounds[k].eliminated.includes(c);
        nodes.set(`${k}:${c}`, { c, k, y, h: hgt, v, elim, outY: y, inY: y });
        y += hgt + GAP;
      }
    });
    const pos = (k, c) => nodes.get(`${k}:${c}`)?.y ?? Infinity;
    const list = irvFlows(st.profile, res).flatMap((ls, k) => ls.map((l) => ({ ...l, k })));
    for (const l of [...list].sort((a, b) => a.k - b.k || pos(a.k, a.from) - pos(a.k, b.from) || pos(a.k + 1, a.to) - pos(a.k + 1, b.to))) {
      const n = nodes.get(`${l.k}:${l.from}`); l.y0 = n.outY; n.outY += l.v * scale;
    }
    for (const l of [...list].sort((a, b) => a.k - b.k || pos(a.k + 1, a.to) - pos(a.k + 1, b.to) || pos(a.k, a.from) - pos(a.k, b.from))) {
      const n = nodes.get(`${l.k + 1}:${l.to}`); l.y1 = n.inY; n.inY += l.v * scale;
    }
    for (const l of list) l.t = l.v * scale;
    const links = new Map(list.map((l) => [`${l.k}:${l.from}>${l.to}`, l]));
    // The stripe rides along the top edge of each band its ballots are in.
    const stripes = new Map();
    if (st.stripe) {
      irvFlows({ ...st.profile, ballots: st.stripe.ballots }, res).forEach((ls, k) => {
        for (const l of ls) {
          const key = `${k}:${l.from}>${l.to}`, host = links.get(key);
          if (host) stripes.set(key, { ...l, k, y0: host.y0, y1: host.y1, t: l.v * scale });
        }
      });
    }
    return { nodes, links, stripes };
  }
}

// The IRV card's single-count chart.
export function irvSankey(profile, res) {
  return sankeyChart([{ profile, res }]);
}
