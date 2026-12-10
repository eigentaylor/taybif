// Short share links for built-in examples: #id, followed by any settings that differ from the defaults,
// e.g. #sass&sincerity=strict&admissible=0. Booleans are written 1/0.
import { DEFAULTS } from './analyze.js';

export function exampleHash(id, settings) {
  const params = Object.keys(DEFAULTS).filter((k) => settings[k] !== DEFAULTS[k]).map((k) =>
    `${k}=${typeof DEFAULTS[k] === 'boolean' ? (settings[k] ? 1 : 0) : encodeURIComponent(settings[k])}`);
  return '#' + [encodeURIComponent(id), ...params].join('&');
}

// Inverse of exampleHash: { id, settings } with defaults filled in; unknown keys are ignored.
export function parseExampleHash(hash) {
  const [id, ...params] = hash.replace(/^#/, '').split('&');
  const settings = { ...DEFAULTS };
  for (const p of params) {
    const [k, v = ''] = p.split('=');
    if (!Object.hasOwn(DEFAULTS, k)) continue;
    settings[k] = typeof DEFAULTS[k] === 'boolean' ? v === '1' : decodeURIComponent(v);
  }
  return { id: decodeURIComponent(id), settings };
}
