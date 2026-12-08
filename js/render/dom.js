// Tiny DOM helpers.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

// Replace an element's children, with the same flattening and null-skipping as h().
export function setChildren(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function fmt(x) {
  if (Number.isInteger(x)) return x.toLocaleString();
  return (Math.round(x * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function pct(x, total) {
  return total > 0 ? `${(Math.round((1000 * x) / total) / 10).toFixed(1)}%` : '—';
}

export function card(id, title, subtitle, ...body) {
  return h('section', { class: 'card', id },
    h('header', { class: 'card-head' },
      h('h2', {}, h('a', { href: `#${id}`, class: 'anchor' }, title)),
      subtitle ? h('p', { class: 'muted' }, subtitle) : null),
    ...body);
}

// A horizontal bar row used for tallies.
export function bar(value, max, cls = '') {
  const w = max > 0 ? Math.max(0, (100 * value) / max) : 0;
  return h('div', { class: `bar ${cls}` }, h('div', { class: 'bar-fill', style: `width:${w}%` }));
}

// A muted percentage, inline or stacked under a number.
export function pctTag(x, total, block = false) {
  return h('span', { class: `pct${block ? ' block' : ''}` }, pct(x, total));
}

// Scroll an element into view and briefly highlight it. Never touches location.hash (it holds share links).
export function jumpTo(el, block = 'center') {
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block });
  el.classList.remove('flash');
  void el.offsetWidth; // restart the animation
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1800);
}
