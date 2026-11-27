// Safe arithmetic evaluator for the amount field and /calc. No eval.
export function evalExpr(src) {
  const s = String(src)
    .replace(/[×x*]/g, '*').replace(/[÷]/g, '/').replace(/−/g, '-')
    .replace(/,/g, '.').replace(/\s+/g, '');
  if (!s) return null;
  let i = 0;
  const expr = () => {
    let v = term();
    while (s[i] === '+' || s[i] === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; }
    return v;
  };
  const term = () => {
    let v = factor();
    while (s[i] === '*' || s[i] === '/') { const o = s[i++]; const r = factor(); v = o === '*' ? v * r : v / r; }
    return v;
  };
  const factor = () => {
    if (s[i] === '-') { i++; return -factor(); }
    if (s[i] === '+') { i++; return factor(); }
    if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') throw 0; i++; return v; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    let v = parseFloat(m[0]);
    if (s[i] === '%') { i++; v /= 100; }
    return v;
  };
  try {
    const v = expr();
    return i === s.length && Number.isFinite(v) ? v : null;
  } catch { return null; }
}
