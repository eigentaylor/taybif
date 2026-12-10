// A small dense two-phase simplex (Bland's rule), enough for the monotonicity search.
//
// minimize c·x  subject to  rows[i]: a·x (>= | <=) rhs,  x >= 0.
// Returns { x, value } or null when infeasible (or when the iteration cap is hit).

const EPS = 1e-9;

export function lpMinimize(c, rows, maxIter = 5000) {
  const nv = c.length;
  const m = rows.length;
  // Normalize rhs >= 0.
  const R = rows.map((r) => (r.rhs < 0
    ? { a: r.a.map((v) => -v), rhs: -r.rhs, ge: r.type !== '>=' }
    : { a: r.a, rhs: r.rhs, ge: r.type === '>=' }));
  const artStart = nv + m;
  const nArt = R.filter((r) => r.ge).length;
  const N = artStart + nArt;
  const T = [];
  const basis = new Int32Array(m);
  const isBasic = new Uint8Array(N);
  let art = artStart;
  R.forEach((r, i) => {
    const row = new Float64Array(N + 1);
    for (let j = 0; j < nv; j++) row[j] = r.a[j];
    row[nv + i] = r.ge ? -1 : 1;
    if (r.ge) row[art] = 1;
    row[N] = r.rhs;
    T.push(row);
    basis[i] = r.ge ? art++ : nv + i;
    isBasic[basis[i]] = 1;
  });

  // Objective row z[j] = reduced cost of column j; z[N] = -(current objective).
  let z = new Float64Array(N + 1);
  const setCost = (cost) => {
    z = new Float64Array(N + 1);
    for (let j = 0; j < N; j++) z[j] = cost[j] ?? 0;
    for (let i = 0; i < m; i++) {
      const cb = cost[basis[i]] ?? 0;
      if (cb) for (let j = 0; j <= N; j++) z[j] -= cb * T[i][j];
    }
  };

  const pivot = (pr, pc) => {
    const prow = T[pr];
    const inv = 1 / prow[pc];
    for (let j = 0; j <= N; j++) prow[j] *= inv;
    for (let i = 0; i < m; i++) {
      if (i === pr) continue;
      const f = T[i][pc];
      if (Math.abs(f) < EPS) continue;
      const row = T[i];
      for (let j = 0; j <= N; j++) row[j] -= f * prow[j];
    }
    const f = z[pc];
    if (Math.abs(f) >= EPS) for (let j = 0; j <= N; j++) z[j] -= f * prow[j];
    isBasic[basis[pr]] = 0;
    basis[pr] = pc;
    isBasic[pc] = 1;
  };

  // Simplex over columns < limit. Returns false if the iteration cap is hit.
  const solve = (limit) => {
    for (let it = 0; it < maxIter; it++) {
      let pc = -1;
      for (let j = 0; j < limit; j++) if (!isBasic[j] && z[j] < -EPS) { pc = j; break; } // Bland: first improving column
      if (pc === -1) return true;
      let pr = -1, best = Infinity;
      for (let i = 0; i < m; i++) {
        const v = T[i][pc];
        if (v > EPS) {
          const ratio = T[i][N] / v;
          if (ratio < best - EPS || (Math.abs(ratio - best) <= EPS && basis[i] < basis[pr])) { best = ratio; pr = i; }
        }
      }
      if (pr === -1) return true; // unbounded; cannot happen here (costs are >= 0)
      pivot(pr, pc);
    }
    return false;
  };

  if (nArt) {
    const cost1 = new Float64Array(N);
    for (let j = artStart; j < N; j++) cost1[j] = 1;
    setCost(cost1);
    if (!solve(N)) return null;
    let infeas = 0;
    for (let i = 0; i < m; i++) if (basis[i] >= artStart) infeas += T[i][N];
    if (infeas > 1e-7) return null;
    // Drive remaining (zero-valued) artificials out of the basis where possible.
    for (let i = 0; i < m; i++) {
      if (basis[i] < artStart) continue;
      for (let j = 0; j < artStart; j++) if (Math.abs(T[i][j]) > EPS && !isBasic[j]) { pivot(i, j); break; }
    }
  }
  setCost(c);
  if (!solve(artStart)) return null;
  const x = new Array(nv).fill(0);
  for (let i = 0; i < m; i++) if (basis[i] < nv) x[basis[i]] = T[i][N];
  return { x, value: x.reduce((s, v, j) => s + v * c[j], 0) };
}
