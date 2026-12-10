// Runs every analysis on ABIF text. Pure (no DOM), so it is also usable from Node.
import { parseABIF } from './abif.js';
import { buildProfile } from './profile.js';
import { plurality, irv, borda } from './methods/simple.js';
import { irvMonotonicity } from './methods/monotonicity.js';
import { pairwise, condorcetWinner, condorcetLoser, smithSet, CONDORCET_METHODS } from './methods/condorcet.js';
import { analyzeCSP } from './approval.js';
import { pollDynamics, STRATEGIES } from './leader.js';

export const DEFAULTS = { condorcet: 'rp', sincerity: 'brams', leaderTie: 'approve', admissible: true, rankLimit: true, batchElim: true };

export function analyze(text, settings = DEFAULTS) {
  const parsed = parseABIF(text);
  const profile = buildProfile(parsed);
  const out = { parsed, profile, settings };
  if (profile.n < 2 || profile.total === 0) return out;
  const P = pairwise(profile);
  const irvRes = irv(profile, { batch: settings.batchElim ?? DEFAULTS.batchElim });
  Object.assign(out, {
    P,
    cw: condorcetWinner(P),
    cl: condorcetLoser(P),
    smith: smithSet(P),
    cond: (CONDORCET_METHODS[settings.condorcet] ?? CONDORCET_METHODS.rp).run(P),
    irv: irvRes,
    irvMono: irvMonotonicity(profile, irvRes, { rankLimit: settings.rankLimit ?? DEFAULTS.rankLimit }),
    plur: plurality(profile),
    borda: borda(profile),
    csp: analyzeCSP(profile, settings),
    dyn: pollDynamics(profile, settings, STRATEGIES.leader),
    dynPoll: pollDynamics(profile, settings, STRATEGIES.poll),
  });
  return out;
}
