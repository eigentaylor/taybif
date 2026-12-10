import { analyze, DEFAULTS } from './analyze.js';
import { EXAMPLES } from './examples.js';
import { exampleHash, parseExampleHash } from './hash.js';
import { h } from './render/dom.js';
import * as R from './render/results.js';

const $ = (sel) => document.querySelector(sel);
const input = $('#abif');
const results = $('#results');
const messages = $('#messages');
const exampleSel = $('#example');
const ui = {}; // view-only state (e.g. graph toggles) kept across re-renders

const controls = {
  condorcet: $('#set-condorcet'),
  sincerity: $('#set-sincerity'),
  leaderTie: $('#set-leadertie'),
  admissible: $('#set-admissible'),
  rankLimit: $('#set-ranklimit'),
  batchElim: $('#set-batchelim'),
};

function readSettings() {
  return {
    condorcet: controls.condorcet.value,
    sincerity: controls.sincerity.value,
    leaderTie: controls.leaderTie.value,
    admissible: controls.admissible.checked,
    rankLimit: controls.rankLimit.checked,
    batchElim: controls.batchElim.checked,
  };
}
function writeSettings(s) {
  controls.condorcet.value = s.condorcet;
  controls.sincerity.value = s.sincerity;
  controls.leaderTie.value = s.leaderTie;
  controls.admissible.checked = !!s.admissible;
  controls.rankLimit.checked = !!s.rankLimit;
  controls.batchElim.checked = !!s.batchElim;
}

function run() {
  const settings = readSettings();
  let r;
  try {
    r = analyze(input.value, settings);
  } catch (e) {
    console.error(e);
    messages.replaceChildren(h('p', { class: 'msg error' }, `Internal error: ${e.message}`));
    return;
  }
  const { parsed, profile } = r;

  const msgs = [];
  for (const e of parsed.errors) msgs.push(h('li', { class: 'msg error' }, `Line ${e.line}: ${e.msg}`));
  for (const w of parsed.warnings) msgs.push(h('li', { class: 'msg warn' }, `Line ${w.line}: ${w.msg}`));
  messages.replaceChildren(msgs.length ? h('ul', { class: 'msgs' }, msgs) : '');

  const title = parsed.meta.title;
  $('#election-title').textContent = title ? String(title) : '';

  if (profile.n < 2 || profile.total === 0) {
    results.replaceChildren(h('section', { class: 'card empty' },
      h('p', {}, profile.n < 2 ? 'Enter ballots for at least two candidates to see results.' : 'No ballots counted yet.')));
    return;
  }
  const scrollY = window.scrollY;
  results.replaceChildren(
    R.summaryCard(profile, r, ui),
    R.ballotsCard(profile),
    R.pairwiseCard(profile, r),
    R.condorcetCard(profile, r),
    R.irvCard(profile, r, ui),
    R.monotonicityCard(profile, r),
    R.pluralityCard(profile, r),
    R.bordaCard(profile, r),
    R.cspCard(profile, r, ui),
    R.leaderCard(profile, r, ui),
    R.pollAssumptionCard(profile, r, ui),
  );
  window.scrollTo({ top: scrollY });
}

let timer = null;
const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 250); };

// ---------- examples, files, sharing ----------
// While the input is an unedited example, the address bar shows its short tag (#sass, plus any non-default
// settings); once the text is edited the tag is dropped. A long #s= link stays until the next share.
const currentExample = () => EXAMPLES.find((e) => e.abif === input.value);
function syncHash() {
  const ex = currentExample();
  if (ex) history.replaceState(null, '', exampleHash(ex.id, readSettings()));
  else if (location.hash && !location.hash.startsWith('#s=')) history.replaceState(null, '', location.pathname + location.search);
}

for (const ex of EXAMPLES) exampleSel.append(h('option', { value: ex.id }, ex.label));
exampleSel.addEventListener('change', () => {
  const ex = EXAMPLES.find((e) => e.id === exampleSel.value);
  if (ex) { input.value = ex.abif; syncHash(); run(); }
  exampleSel.value = '';
});

$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  input.value = await f.text();
  e.target.value = '';
  syncHash();
  run();
});

$('#download').addEventListener('click', () => {
  const blob = new Blob([input.value], { type: 'text/plain' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'election.abif' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

const b64encode = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64decode = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

$('#share').addEventListener('click', async () => {
  const ex = currentExample();
  const hash = ex ? exampleHash(ex.id, readSettings())
    : `#s=${b64encode(JSON.stringify({ abif: input.value, settings: readSettings() }))}`;
  const url = `${location.origin}${location.pathname}${hash}`;
  history.replaceState(null, '', hash);
  const btn = $('#share');
  try { await navigator.clipboard.writeText(url); btn.textContent = 'Link copied ✓'; }
  catch { btn.textContent = 'Link in address bar ✓'; }
  setTimeout(() => (btn.textContent = 'Copy share link'), 2000);
});

// A select keeps its value only if it names one of its options; anything else falls back to the default.
const validSettings = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => {
  const c = controls[k];
  return [k, c?.tagName === 'SELECT' && ![...c.options].some((o) => o.value === v) ? DEFAULTS[k] : v];
}));

function loadFromHash() {
  const m = location.hash.match(/^#s=([\w-]+)/);
  if (m) {
    try {
      const { abif, settings } = JSON.parse(b64decode(m[1]));
      input.value = abif ?? '';
      writeSettings(validSettings({ ...DEFAULTS, ...settings }));
      return true;
    } catch { return false; }
  }
  const { id, settings } = parseExampleHash(location.hash);
  const ex = EXAMPLES.find((e) => e.id === id);
  if (!ex) return false;
  input.value = ex.abif;
  writeSettings(validSettings(settings));
  return true;
}

input.addEventListener('input', () => { syncHash(); schedule(); });
Object.values(controls).forEach((c) => c.addEventListener('change', () => { syncHash(); run(); }));
// A link pasted into this tab only changes the hash, which does not reload the page.
window.addEventListener('hashchange', () => { if (loadFromHash()) run(); });

// ---------- start ----------
writeSettings(DEFAULTS);
if (!loadFromHash()) input.value = EXAMPLES[0].abif;
run();
