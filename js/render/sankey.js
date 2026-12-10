// SVG Sankey diagram of an IRV count: one column per round, a bar per continuing candidate (plus Exhausted at the
// bottom) with height proportional to votes, and bands carrying votes from each round to the next. Bands that stay
// with a candidate are faint; transfers from eliminated candidates are drawn brighter.
import { h, s, fmt, pct } from './dom.js';
import { irvFlows, EXHAUSTED } from '../methods/simple.js';

// Categorical slots (validated for the dark surface, adjacent CVD ΔE ≥ 10), assigned by first-round rank so the
// leading candidates get colors; past eight, candidates share a neutral gray (they're still labeled).
const SLOTS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const OTHER = '#7d8596';
const EXH_COLOR = '#4a5263';

const NODE_W = 14, GAP = 10, HEAD = 26, PAD_L = 2, PAD_R = 124, PLOT_H = 300, TARGET_W = 880;
const MIN_LABEL = 11; // px: shorter bars get no label (the tooltip carries it)
let uid = 0;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function irvSankey(profile, res) {
  const { rounds, winners } = res;
  const T = profile.total;
  const R = rounds.length;
  const id = (c) => (c === EXHAUSTED ? 'Exhausted' : profile.cands[c].id);
  const fullName = (c) => (c === EXHAUSTED ? 'Exhausted ballots' : profile.cands[c].name);
  const flows = irvFlows(profile, res);

  // Row order matches the round table: last eliminated (the winner) on top, first eliminated at the bottom.
  const out = (i) => { const r = rounds.findIndex((x) => x.eliminated.includes(i)); return r === -1 ? 1e9 : r; };
  const first = rounds[0].tallies;
  const order = [...Array(profile.n).keys()].sort((a, b) => out(b) - out(a) || first[b] - first[a] || a - b);
  const rank = [...Array(profile.n).keys()].sort((a, b) => first[b] - first[a] || a - b);
  const color = new Map(rank.map((c, k) => [c, k < SLOTS.length ? SLOTS[k] : OTHER]));
  color.set(EXHAUSTED, EXH_COLOR);

  // Nodes: column k holds round k's continuing candidates with votes, then Exhausted if any.
  const value = (k, c) => (c === EXHAUSTED ? rounds[k].exhausted : rounds[k].tallies[c]);
  const cols = rounds.map((rd, k) => [...order.filter((c) => rd.continuing.includes(c) && rd.tallies[c] > 1e-9),
    ...(rd.exhausted > 1e-9 ? [EXHAUSTED] : [])]);
  const maxNodes = Math.max(...cols.map((col) => col.length));
  const scale = (PLOT_H - (maxNodes - 1) * GAP) / T;
  const colW = R > 1 ? Math.max(120, Math.min(380, (TARGET_W - PAD_L - NODE_W - PAD_R) / (R - 1))) : 0;
  const W = PAD_L + (R - 1) * colW + NODE_W + PAD_R;
  const H = HEAD + PLOT_H + 4;
  const x = (k) => PAD_L + k * colW;

  const nodes = cols.map((col, k) => {
    let y = HEAD;
    return new Map(col.map((c) => {
      const hgt = value(k, c) * scale;
      const n = { c, k, y, h: hgt, v: value(k, c), outY: y, inY: y };
      y += hgt + GAP;
      return [c, n];
    }));
  });
  const active = (k) => rounds[k].continuing.reduce((sum, c) => sum + rounds[k].tallies[c], 0);

  // Bands: leave each source bar in target order and enter each target bar in source order, so they don't cross
  // more than they must.
  const pos = (k, c) => nodes[k].get(c)?.y ?? Infinity;
  const links = flows.flatMap((list, k) => list.map((l) => ({ ...l, k })));
  for (const l of [...links].sort((a, b) => a.k - b.k || pos(a.k, a.from) - pos(a.k, b.from) || pos(a.k + 1, a.to) - pos(a.k + 1, b.to))) {
    const src = nodes[l.k].get(l.from);
    l.y0 = src.outY; src.outY += l.v * scale;
  }
  for (const l of [...links].sort((a, b) => a.k - b.k || pos(a.k + 1, a.to) - pos(a.k + 1, b.to) || pos(a.k, a.from) - pos(a.k, b.from))) {
    const dst = nodes[l.k + 1].get(l.to);
    l.y1 = dst.inY; dst.inY += l.v * scale;
  }

  const band = (l) => {
    const x0 = x(l.k) + NODE_W, x1 = x(l.k + 1), xm = (x0 + x1) / 2, t = l.v * scale;
    return `M${x0},${l.y0}C${xm},${l.y0} ${xm},${l.y1} ${x1},${l.y1}L${x1},${l.y1 + t}C${xm},${l.y1 + t} ${xm},${l.y0 + t} ${x0},${l.y0 + t}Z`;
  };

  const clipId = `sk-clip-${++uid}`;
  const clipRect = s('rect', { x: 0, y: 0, width: W, height: H });
  const svg = s('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'sankey', role: 'img', width: W, height: H,
    style: `max-width:${W}px; min-width:${Math.min(W, 560)}px`,
    'aria-label': `Vote flows across ${R} rounds of instant-runoff counting. Switch to Table for the numbers.`,
  }, s('defs', {}, s('clipPath', { id: clipId }, clipRect)));

  svg.append(s('g', { class: 'sk-heads' }, rounds.map((_, k) =>
    s('text', { x: x(k) + NODE_W / 2, y: 14, 'text-anchor': k === 0 ? 'start' : 'middle', class: 'sk-head' }, `Round ${k + 1}`))));

  const linkEls = links.map((l) => {
    const stay = l.from === l.to;
    const el = s('path', { d: band(l), fill: color.get(l.from), class: `sk-link ${stay ? 'stay' : 'move'}` });
    el._l = l;
    return el;
  });
  svg.append(s('g', { class: 'sk-links', 'clip-path': `url(#${clipId})` }, linkEls));

  const nodeEls = [];
  const labels = [];
  nodes.forEach((col, k) => {
    for (const n of col.values()) {
      const elim = n.c !== EXHAUSTED && rounds[k].eliminated.includes(n.c);
      const won = k === R - 1 && winners.includes(n.c);
      const el = s('rect', {
        x: x(k), y: n.y, width: NODE_W, height: Math.max(n.h, 1), rx: Math.min(3, n.h / 2),
        fill: color.get(n.c), class: `sk-node${elim ? ' elim' : ''}`, tabindex: 0,
        'aria-label': `${fullName(n.c)}, round ${k + 1}: ${fmt(n.v)} votes${elim ? ', eliminated' : ''}${won ? ', winner' : ''}`,
      });
      el._n = { ...n, elim, won };
      nodeEls.push(el);
      if (n.h < MIN_LABEL) continue;
      const tx = x(k) + NODE_W + 5, cy = n.y + n.h / 2;
      const two = n.h >= 28;
      labels.push(s('text', { x: tx, y: two ? cy - 2 : cy + 4, class: `sk-label${won ? ' win' : ''}${n.c === EXHAUSTED ? ' exh' : ''}` },
        s('tspan', { class: 'sk-id' }, id(n.c)),
        elim ? s('tspan', { class: 'sk-x' }, ' ✕') : null,
        won ? s('tspan', {}, ' ✓') : null,
        two ? s('tspan', { x: tx, dy: 13, class: 'sk-v' }, fmt(n.v)) : s('tspan', { class: 'sk-v' }, ` ${fmt(n.v)}`)));
    }
  });
  svg.append(s('g', { class: 'sk-nodes' }, nodeEls), s('g', { class: 'sk-labels' }, labels));

  // ---- hover / focus: tooltip, and a candidate's bands highlighted across every round ----
  const tip = h('div', { class: 'sk-tip', hidden: true });
  const wrap = h('div', { class: 'sankey-wrap' }, svg, tip);
  const keyLine = (c) => h('span', { class: 'sk-key', style: `background:${color.get(c)}` });
  const row = (strong, ...rest) => h('div', {}, h('strong', {}, strong), ...rest);

  const tipFor = (el) => {
    if (el._l) {
      const l = el._l;
      const src = value(l.k, l.from);
      if (l.from === EXHAUSTED) return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), 'Already exhausted'), row(fmt(l.v), ' ballots')];
      if (l.from === l.to) return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), `${id(l.from)} keeps`), row(fmt(l.v), ' votes into round ', String(l.k + 2))];
      return [h('div', { class: 'sk-tip-h' }, keyLine(l.from), `${id(l.from)} → ${id(l.to)}`),
        row(fmt(l.v), ' votes'), h('div', { class: 'muted' }, `${pct(l.v, src)} of ${id(l.from)}’s round-${l.k + 1} votes`)];
    }
    const n = el._n;
    const lines = [h('div', { class: 'sk-tip-h' }, keyLine(n.c), `${fullName(n.c)} · round ${n.k + 1}`), row(fmt(n.v), n.c === EXHAUSTED ? ' ballots' : ' votes')];
    if (n.c === EXHAUSTED) lines.push(h('div', { class: 'muted' }, `${pct(n.v, T)} of all voters`));
    else lines.push(h('div', { class: 'muted' }, `${pct(n.v, active(n.k))} of continuing votes`));
    if (n.elim) lines.push(h('div', { class: 'sk-elim' }, 'Eliminated this round'));
    if (n.won) lines.push(h('div', { class: 'sk-win' }, 'Winner'));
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
    for (const el of linkEls) el.classList.toggle('on', c !== null && (el._l.from === c || el._l.to === c));
    for (const el of nodeEls) el.classList.toggle('on', c !== null && el._n.c === c);
  };

  const show = (el, clientX, clientY) => {
    tip.replaceChildren(...tipFor(el));
    tip.hidden = false;
    place(clientX, clientY);
    if (el._n) highlight(el._n.c);
    else { highlight(null); svg.classList.add('focus'); el.classList.add('on'); }
  };
  const hide = () => { tip.hidden = true; highlight(null); };

  for (const el of [...linkEls, ...nodeEls]) {
    el.addEventListener('pointermove', (e) => show(el, e.clientX, e.clientY));
    el.addEventListener('pointerleave', hide);
  }
  for (const el of nodeEls) {
    el.addEventListener('focus', () => { const r = el.getBoundingClientRect(); show(el, r.right, r.top); });
    el.addEventListener('blur', hide);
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

  return { el: wrap, reveal };
}
