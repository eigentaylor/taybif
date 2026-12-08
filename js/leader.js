// Poll dynamics for approval voting.
//
// A poll announces two frontrunners. Every voter casts the ballot given by a strategy, and the resulting
// approval tally gives the next poll: its top two candidates.
//
// - Leader rule (Laslier 2009): polls are ordered pairs (leader L, challenger C), since the ballot depends
//   on which of the two leads. Ties produce several edges: if two or more candidates share first place,
//   every ordered pair among them is a possible next poll; otherwise the unique leader is paired with each
//   candidate tied for second.
// - Poll assumption: each voter approves the frontrunner they prefer and everything above it. The ballot
//   does not depend on which frontrunner leads, so polls are unordered pairs {A, B}; ties branch the same way
//   (with the ordered pairs collapsed).

import { leaderBallot, pollAssumptionBallot, tallyTypes } from './approval.js';

export const STRATEGIES = {
  leader: { id: 'leader', name: 'Leader rule (Laslier)', ballot: leaderBallot, unordered: false, sep: '›' },
  poll: { id: 'poll', name: 'Poll assumption', ballot: pollAssumptionBallot, unordered: true, sep: '–' },
};

const key = (L, C) => `${L}|${C}`;
const ukey = (a, b) => (a < b ? key(a, b) : key(b, a));

export function pollDynamics(profile, settings, strategy = STRATEGIES.leader) {
  const { n, types } = profile;
  const nodes = [];
  const byKey = new Map();
  for (let L = 0; L < n; L++) for (let C = strategy.unordered ? L + 1 : 0; C < n; C++) if (L !== C) {
    const node = { key: key(L, C), L, C, ballots: null, tallies: null, next: [], incoming: 0 };
    nodes.push(node);
    byKey.set(node.key, node);
  }

  for (const node of nodes) {
    node.ballots = types.map((t) => strategy.ballot(t, node.L, node.C, settings));
    node.tallies = tallyTypes(n, types, node.ballots);
    node.next = nextPolls(node.tallies, strategy.unordered);
    // Display order: the leader-rule pair as polled; an unordered pair with the frontrunner that gets
    // more approvals first (so a fixed point reads winner, runner-up). Equal tallies keep index order.
    node.order = strategy.unordered && node.tallies[node.C] > node.tallies[node.L] ? [node.C, node.L] : [node.L, node.C];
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

  // Starting poll(s): the top two when every voter approves only their top tier (an admissible bullet
  // vote; a voter with several candidates tied first approves all of them). Ties give several starts.
  const startTallies = tallyTypes(n, types, types.map((t) => (t.allIndifferent ? new Set() : new Set(t.top))));
  const start = nextPolls(startTallies, strategy.unordered);
  // Every poll reachable from a start, and the attractors the dynamics can end in from there.
  const reach = new Set(start);
  for (const queue = [...start]; queue.length;) {
    for (const m of byKey.get(queue.shift()).next) if (!reach.has(m)) { reach.add(m); queue.push(m); }
  }
  const startAttractors = attractors.filter((comp) => reach.has(comp[0]));
  return { strategy, nodes, byKey, fixed, cycles, attractors, startTallies, start, reach, startAttractors };
}

// Top two of a tally, branching on ties. With unordered, keys are sorted pairs and duplicates are dropped.
export function nextPolls(tallies, unordered = false) {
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
  return unordered ? [...new Set(out.map((k) => ukey(...k.split('|').map(Number))))] : out;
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
