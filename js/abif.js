// ABIF (Aggregated Ballot Information Format) parser.
//
// Follows the abif-v0.31 grammar from https://github.com/electorama/abif:
//   - `#` starts a comment (whole line or trailing)
//   - `{"key": value}` metadata lines
//   - `=id:[Full Name]` candidate declarations (the leading `=` is optional)
//   - `count: A>B=C` ballot lines; separators `>` (new rank), `=` (tie), `,` (rated ballots)
//   - `cand/score` ratings
// Candidate tokens may be bare (`Alice`), [square bracketed] or "double quoted".
//
// Result: { meta, candidates:[{id,name}], ballots:[{count, tiers:[[id...]...], line}], errors, warnings }
// `tiers` lists only the candidates that appear on the ballot, best tier first.

const BARE_START = /[\p{L}]/u;
const BARE_CONT = /[\p{L}\p{N}_-]/u;

class LineError extends Error {}

function tokenize(s) {
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '#') break;
    if (c === '[') {
      const j = s.indexOf(']', i + 1);
      if (j < 0) throw new LineError("unclosed '['");
      const v = s.slice(i + 1, j);
      if (!v.length) throw new LineError("empty candidate name '[]'");
      toks.push({ t: 'cand', v, form: 'bracket' });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      if (j >= s.length) throw new LineError('unclosed quote');
      let v;
      try { v = JSON.parse(s.slice(i, j + 1)); } catch { throw new LineError('bad quoted string'); }
      toks.push({ t: 'cand', v, form: 'quote' });
      i = j + 1;
      continue;
    }
    if (c >= '0' && c <= '9') {
      let j = i;
      while (j < s.length && s[j] >= '0' && s[j] <= '9') j++;
      if (j < s.length && BARE_CONT.test(s[j]) && !(s[j] >= '0' && s[j] <= '9')) {
        throw new LineError(`candidate IDs must start with a letter (near '${s.slice(i, j + 1)}')`);
      }
      toks.push({ t: 'int', v: Number(s.slice(i, j)) });
      i = j;
      continue;
    }
    if (BARE_START.test(c)) {
      let j = i + 1;
      while (j < s.length && BARE_CONT.test(s[j])) j++;
      toks.push({ t: 'cand', v: s.slice(i, j), form: 'bare' });
      i = j;
      continue;
    }
    if ('>=,:/'.includes(c)) { toks.push({ t: c }); i++; continue; }
    throw new LineError(`unexpected character '${c}'`);
  }
  return toks;
}

// Parse a `{key: value}` metadata line. Returns [key, value].
function parseMeta(s) {
  // find closing brace outside quotes
  let j = 1, inQ = false;
  for (; j < s.length; j++) {
    const c = s[j];
    if (inQ) { if (c === '\\') j++; else if (c === '"') inQ = false; }
    else if (c === '"') inQ = true;
    else if (c === '}') break;
  }
  if (j >= s.length) throw new LineError("unclosed '{'");
  const rest = s.slice(j + 1).trim();
  if (rest && !rest.startsWith('#')) throw new LineError('unexpected text after metadata');
  const body = s.slice(0, j + 1);
  try {
    const obj = JSON.parse(body);
    return Object.entries(obj);
  } catch { /* fall through to lenient form */ }
  const m = body.slice(1, -1).match(/^\s*("(?:[^"\\]|\\.)*"|[A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*?)\s*$/);
  if (!m) throw new LineError('could not parse metadata');
  const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1];
  let val;
  try { val = JSON.parse(m[2]); } catch { throw new LineError('could not parse metadata value'); }
  return [[key, val]];
}

export function parseABIF(text) {
  const meta = {};
  const candidates = [];
  const byId = new Map();     // id -> candidate
  const byName = new Map();   // full name -> candidate
  const ballots = [];
  const errors = [];
  const warnings = [];

  const addCandidate = (id, name, declared) => {
    const c = { id, name: name ?? id, declared };
    candidates.push(c);
    byId.set(id, c);
    byName.set(c.name, c);
    return c;
  };
  const resolve = (v) => byId.get(v) ?? byName.get(v) ?? addCandidate(v, v, false);

  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const s = raw.trim();
    if (!s || s.startsWith('#')) return;
    try {
      if (s.startsWith('{')) {
        for (const [k, v] of parseMeta(s)) meta[k] = v;
        return;
      }
      const toks = tokenize(s);
      if (!toks.length) return;

      // Ballot line: INT ':' prefs
      if (toks[0].t === 'int') {
        if (toks[1]?.t !== ':') throw new LineError("expected ':' after ballot count");
        const ballot = parsePrefs(toks.slice(2), resolve, warnings, lineNo);
        ballots.push({ count: toks[0].v, tiers: ballot, line: lineNo });
        return;
      }

      // Candidate line: ['='] cand ':' cand
      let k = 0;
      if (toks[0].t === '=') k = 1;
      if (toks[k]?.t === 'cand' && toks[k + 1]?.t === ':' && toks[k + 2]?.t === 'cand' && toks.length === k + 3) {
        const id = toks[k].v, name = toks[k + 2].v;
        const existing = byId.get(id);
        if (existing) {
          if (existing.declared) throw new LineError(`candidate '${id}' declared twice`);
          // used in a ballot before being declared: upgrade it
          byName.delete(existing.name);
          existing.name = name; existing.declared = true;
          byName.set(name, existing);
        } else {
          addCandidate(id, name, true);
        }
        return;
      }
      throw new LineError('unrecognized line (expected metadata, candidate declaration, or ballot)');
    } catch (e) {
      if (e instanceof LineError) errors.push({ line: lineNo, msg: e.message });
      else throw e;
    }
  });

  return { meta, candidates: candidates.map(({ id, name }) => ({ id, name })), ballots, errors, warnings };
}

// prefs := pref (sep pref)* ; pref := cand ('/' INT)?
function parsePrefs(toks, resolve, warnings, lineNo) {
  if (!toks.length) return [];
  const items = []; // {id, score, sep}
  let i = 0;
  let sep = null;
  while (i < toks.length) {
    const t = toks[i];
    if (t.t !== 'cand') throw new LineError(`expected a candidate, found '${t.v ?? t.t}'`);
    const id = resolve(t.v).id;
    let score = null;
    i++;
    if (toks[i]?.t === '/') {
      if (toks[i + 1]?.t !== 'int') throw new LineError("expected an integer score after '/'");
      score = toks[i + 1].v;
      i += 2;
    }
    items.push({ id, score, sep });
    if (i < toks.length) {
      const s = toks[i];
      if (s.t !== '>' && s.t !== '=' && s.t !== ',') throw new LineError(`expected '>', '=' or ',', found '${s.v ?? s.t}'`);
      sep = s.t;
      i++;
      if (i >= toks.length) throw new LineError(`dangling '${sep}' at end of ballot`);
    }
  }
  const seen = new Set();
  for (const it of items) {
    if (seen.has(it.id)) throw new LineError(`candidate '${it.id}' appears twice on one ballot`);
    seen.add(it.id);
  }

  const usesComma = items.some((it) => it.sep === ',');
  if (usesComma) {
    // Rated ballot: order by score. Score 0 is treated like "not listed" (lowest rating).
    if (items.some((it) => it.score === null)) throw new LineError("ballots using ',' must give every candidate a score (e.g. A/5)");
    const scores = [...new Set(items.map((it) => it.score))].sort((a, b) => b - a);
    const tiers = scores.filter((sc) => sc > 0).map((sc) => items.filter((it) => it.score === sc).map((it) => it.id));
    return tiers;
  }
  if (items.some((it) => it.score !== null)) {
    warnings.push({ line: lineNo, msg: 'scores ignored: ranking taken from > and = order' });
  }
  const tiers = [];
  for (const it of items) {
    if (it.sep === '=' && tiers.length) tiers[tiers.length - 1].push(it.id);
    else tiers.push([it.id]);
  }
  return tiers;
}
