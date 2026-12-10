import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleHash, parseExampleHash } from '../js/hash.js';
import { DEFAULTS } from '../js/analyze.js';
import { EXAMPLES } from '../js/examples.js';

test('example hash: default settings give just the id', () => {
  assert.equal(exampleHash('sass', DEFAULTS), '#sass');
  assert.deepEqual(parseExampleHash('#sass'), { id: 'sass', settings: DEFAULTS });
});

test('example hash: non-default settings round-trip', () => {
  const s = { ...DEFAULTS, sincerity: 'strict', admissible: false, condorcet: 'schulze' };
  const hash = exampleHash('legrand-cycle', s);
  assert.equal(hash, '#legrand-cycle&condorcet=schulze&sincerity=strict&admissible=0');
  assert.deepEqual(parseExampleHash(hash), { id: 'legrand-cycle', settings: s });
});

test('example hash: unknown keys are ignored', () => {
  assert.deepEqual(parseExampleHash('#bs1&bogus=1&batchElim=0').settings, { ...DEFAULTS, batchElim: false });
});

test('example ids are unique and need no URL escaping', () => {
  const ids = EXAMPLES.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[\w-]+$/);
});
