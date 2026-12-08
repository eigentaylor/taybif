// SVG rendering of the poll-dynamics graph: nodes are polls (leader › challenger, or an unordered pair of
// frontrunners) on a circle; arrows point to the poll(s) that result when every voter follows the strategy.
import { s } from './dom.js';

export function pollGraph(profile, dyn, { hideSources = false, trace = false, selected = null, onSelect = null } = {}) {
  const id = (i) => profile.cands[i].id;
  const { sep, unordered, id: sid } = dyn.strategy;
  const mk = `arrow-${sid}`; // marker ids must be unique on the page (one graph per strategy)
  const keyLabel = (k) => dyn.byKey.get(k).order.map(id).join(sep);
  const attractorKeys = new Set(dyn.attractors.flat());
  const fixedKeys = new Set(dyn.fixed.map((n) => n.key));
  const startKeys = new Set(dyn.start);
  // With trace on, polls the dynamics cannot reach from the starting poll(s) are dimmed.
  const dim = (k) => trace && !dyn.reach.has(k);

  let nodes = dyn.nodes;
  if (hideSources) nodes = nodes.filter((n) => n.incoming > 0 || startKeys.has(n.key));
  const shown = new Set(nodes.map((n) => n.key));
  const N = nodes.length;

  const label = (n) => keyLabel(n.key);
  const maxLen = Math.max(...nodes.map((n) => label(n).length), 3);
  const r = Math.max(17, Math.min(46, maxLen * 3.7 + 7));
  const R = Math.max(110, (N * (2 * r + 14)) / (2 * Math.PI));
  const pad = r + 52;
  const size = 2 * (R + pad);
  const c = size / 2;

  const pos = new Map();
  nodes.forEach((n, k) => {
    const th = -Math.PI / 2 + (2 * Math.PI * k) / Math.max(N, 1);
    pos.set(n.key, { x: c + R * Math.cos(th), y: c + R * Math.sin(th), th });
  });

  const svg = s('svg', { viewBox: `0 0 ${size} ${size}`, class: 'pollgraph', role: 'img', 'aria-label': 'Poll dynamics graph' });
  svg.append(s('defs', {},
    s('marker', { id: mk, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrowhead' })),
    s('marker', { id: `${mk}-hl`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrowhead hl' })),
    s('marker', { id: `${mk}-start`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrowhead start' }))));

  const edgeLayer = s('g', { class: 'edges' });
  const nodeLayer = s('g', { class: 'nodes' });
  svg.append(edgeLayer, nodeLayer);

  const edgeEls = new Map(); // node key -> [edge elements touching it]
  const touch = (k, el) => { if (!edgeEls.has(k)) edgeEls.set(k, []); edgeEls.get(k).push(el); };

  // A starting poll gets an arrow coming in from outside the circle. If it also has a self-loop,
  // the two are rotated apart so they don't overlap.
  const START_TURN = 0.55;
  for (const n of nodes) {
    if (!startKeys.has(n.key)) continue;
    const a = pos.get(n.key);
    const th = a.th - (fixedKeys.has(n.key) ? START_TURN : 0);
    const from = r + 40, to = r + 3;
    const el = s('path', {
      d: `M${a.x + from * Math.cos(th)},${a.y + from * Math.sin(th)} L${a.x + to * Math.cos(th)},${a.y + to * Math.sin(th)}`,
      class: `start-arrow${dim(n.key) ? ' dim' : ''}`, 'marker-end': `url(#${mk}-start)` },
      s('title', {}, 'Starting poll: every voter approves only their top choice(s)'));
    edgeLayer.append(el);
  }

  for (const n of nodes) {
    const a = pos.get(n.key);
    for (const m of n.next) {
      if (!shown.has(m)) continue;
      const b = pos.get(m);
      let d;
      if (m === n.key) {
        // self-loop, pointing outward from the circle
        const th = a.th + (startKeys.has(n.key) ? START_TURN : 0), spread = 0.55, far = r + 34;
        const p1 = { x: a.x + r * Math.cos(th - spread), y: a.y + r * Math.sin(th - spread) };
        const p2 = { x: a.x + r * Math.cos(th + spread), y: a.y + r * Math.sin(th + spread) };
        const c1 = { x: a.x + far * Math.cos(th - spread * 1.6), y: a.y + far * Math.sin(th - spread * 1.6) };
        const c2 = { x: a.x + far * Math.cos(th + spread * 1.6), y: a.y + far * Math.sin(th + spread * 1.6) };
        d = `M${p1.x},${p1.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p2.x},${p2.y}`;
      } else {
        const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy);
        const ux = dx / L, uy = dy / L;
        const bend = Math.min(40, L * 0.12);
        const mx = (a.x + b.x) / 2 - uy * bend, my = (a.y + b.y) / 2 + ux * bend;
        // shorten to node boundaries along the direction to the control point
        const s1 = unit(mx - a.x, my - a.y), s2 = unit(mx - b.x, my - b.y);
        const p1 = { x: a.x + s1.x * r, y: a.y + s1.y * r };
        const p2 = { x: b.x + s2.x * (r + 2), y: b.y + s2.y * (r + 2) };
        d = `M${p1.x},${p1.y} Q${mx},${my} ${p2.x},${p2.y}`;
      }
      const cls = (m === n.key ? 'edge self' : 'edge') + (dim(n.key) ? ' dim' : '');
      const el = s('path', { d, class: cls, 'marker-end': `url(#${mk})` });
      edgeLayer.append(el);
      touch(n.key, el); touch(m, el);
      el.dataset.from = n.key; el.dataset.to = m;
    }
  }

  const nodeEls = new Map();
  for (const n of nodes) {
    const p = pos.get(n.key);
    const kind = fixedKeys.has(n.key) ? 'fixed' : attractorKeys.has(n.key) ? 'attractor'
      : n.incoming === 0 && !startKeys.has(n.key) ? 'source' : '';
    const tally = profile.cands.map((cd, i) => `${cd.id} ${n.tallies[i]}`).join(', ');
    const g = s('g', { class: `node ${kind}${startKeys.has(n.key) ? ' start' : ''}${dim(n.key) ? ' dim' : ''}`, transform: `translate(${p.x},${p.y})`, tabindex: 0, role: onSelect ? 'button' : null },
      s('title', {}, `${unordered ? `Poll: frontrunners ${id(n.order[0])} and ${id(n.order[1])}` : `Poll: leader ${id(n.L)}, challenger ${id(n.C)}`}\nApprovals: ${tally}\nNext: ${n.next.map(keyLabel).join(', ')}${startKeys.has(n.key) ? '\nStarting poll (everyone approves only their top choice)' : ''}`),
      s('circle', { r }),
      s('text', { 'text-anchor': 'middle', dy: '0.35em', 'font-size': Math.min(13, (2 * r - 6) / (label(n).length * 0.6)) }, label(n)));
    const on = () => {
      svg.classList.add('focus');
      g.classList.add('hl');
      for (const e of edgeEls.get(n.key) ?? []) { e.classList.add('hl'); e.setAttribute('marker-end', `url(#${mk}-hl)`); }
    };
    const off = () => {
      svg.classList.remove('focus');
      g.classList.remove('hl');
      for (const e of edgeEls.get(n.key) ?? []) { e.classList.remove('hl'); e.setAttribute('marker-end', `url(#${mk})`); }
    };
    g.addEventListener('mouseenter', on); g.addEventListener('mouseleave', off);
    g.addEventListener('focus', on); g.addEventListener('blur', off);
    if (onSelect) {
      g.addEventListener('click', () => onSelect(n.key));
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.key); }
      });
    }
    nodeEls.set(n.key, g);
    nodeLayer.append(g);
  }
  // Marks one node as selected (or none) without redrawing.
  svg.select = (key) => {
    for (const [k, el] of nodeEls) el.classList.toggle('selected', k === key);
  };
  svg.select(selected);
  return svg;
}

function unit(x, y) { const L = Math.hypot(x, y) || 1; return { x: x / L, y: y / L }; }
