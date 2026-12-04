// Poll dynamics for approval voting.
//
// A poll announces an ordered pair (leader L, challenger C). Every voter casts the ballot given by a
// strategy (default: Laslier's leader rule). The resulting approval tally gives the next poll's
// (1st, 2nd) pair. Ties produce several edges: if two or more candidates share first place, every ordered
// pair among them is a possible next poll; otherwise the unique leader is paired with each candidate tied
// for second.

import { leaderBallot, tallyTypes } from './approval.js';

export const STRATEGIES = {
  leader: { name: 'Leader rule (Laslier)', ballot: leaderBallot },
};

const key = (L, C) => `${L}|${C}`;

export function pollDynamics(profile, settings, strategy = STRATEGIES.leader) {
  const { n, types } = profile;
  const nodes = [];
  const byKey = new Map();
  for (let L = 0; L < n; L++) for (let C = 0; C < n; C++) if (L !== C) {
    const node = { key: key(L, C), L, C, ballots: null, tallies: null, next: [], incoming: 0 };
    nodes.push(node);
    byKey.set(node.key, node);
  }

  for (const node of nodes) {
    node.ballots = types.map((t) => strategy.ballot(t, node.L, node.C, settings));
    node.tallies = tallyTypes(n, types, node.ballots);
    node.next = nextPolls(node.tallies);
  }
  for (const node of nodes) for (const k of node.next) byKey.get(k).incoming++;

  const fixed = nodes.filter((nd) => nd.next.includes(nd.key));
  const sccs = tarjan(nodes, byKey);
  // Attractors: strongly connected components with no edges leaving them.
  const attractors = sccs.filter((comp) => {
    const inC = new Set(comp);
    const closed = comp.every((k) => byKey.get(k).next.every((m) => inC.has(m)));
    const nonTrivial = comp.length > 1 || byKey.get(comp[0]).next.includes(comp[0]);
    return closed && nonTrivial;
  });
  const cycles = sccs.filter((comp) => comp.length > 1);
  return { nodes, byKey, fixed, cycles, attractors };
}

export function nextPolls(tallies) {
  const n = tallies.length;
  const idx = [...Array(n).keys()];
  const max = Math.max(...tallies);
  const first = idx.filter((i) => tallies[i] === max);
  const out = [];
  if (first.length >= 2) {
    for (const a of first) for (const b of first) if (a !== b) out.push(key(a, b));
  } else {
    const f = first[0];
    const rest = idx.filter((i) => i !== f);
    const m2 = Math.max(...rest.map((i) => tallies[i]));
    for (const s of rest.filter((i) => tallies[i] === m2)) out.push(key(f, s));
  }
  return out;
}

function tarjan(nodes, byKey) {
  let index = 0;
  const idx = new Map(), low = new Map(), onStack = new Set(), stack = [], out = [];
  const strong = (v) => {
    idx.set(v, index); low.set(v, index); index++;
    stack.push(v); onStack.add(v);
    for (const w of byKey.get(v).next) {
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
      out.push(comp);
    }
  };
  for (const nd of nodes) if (!idx.has(nd.key)) strong(nd.key);
  return out;
}
