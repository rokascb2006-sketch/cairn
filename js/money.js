// Money logic. Everything is integer cents in the trip's base currency, so splits always add up exactly.
export const CURRENCIES = {
  EUR: { sym: '€', eur: 1, name: 'Euro' },
  USD: { sym: '$', eur: 0.92, name: 'US Dollar' },
  GBP: { sym: '£', eur: 1.17, name: 'Pound' },
  CHF: { sym: 'CHF ', eur: 1.04, name: 'Swiss Franc' },
  JPY: { sym: '¥', eur: 0.0061, dec: 0, name: 'Yen' },
  CZK: { sym: 'Kč ', eur: 0.04, name: 'Czech Koruna' },
  PLN: { sym: 'zł ', eur: 0.23, name: 'Złoty' },
  HUF: { sym: 'Ft ', eur: 0.0026, dec: 0, name: 'Forint' },
  SEK: { sym: 'kr ', eur: 0.088, name: 'Krona' },
  NOK: { sym: 'kr ', eur: 0.086, name: 'Norwegian Krone' },
  DKK: { sym: 'kr ', eur: 0.134, name: 'Danish Krone' },
  TRY: { sym: '₺', eur: 0.027, name: 'Lira' },
  MXN: { sym: 'MX$', eur: 0.049, name: 'Peso' },
  THB: { sym: '฿', eur: 0.026, name: 'Baht' },
  AUD: { sym: 'A$', eur: 0.6, name: 'Aus. Dollar' },
  CAD: { sym: 'C$', eur: 0.67, name: 'Can. Dollar' },
  AED: { sym: 'د.إ ', eur: 0.25, name: 'Dirham' },
};

export const live = (list) => (list || []).filter((x) => !x.del);

export function defaultRates(base) {
  const out = {};
  for (const c in CURRENCIES) out[c] = CURRENCIES[c].eur / CURRENCIES[base].eur;
  return out;
}

export function fmt(cents, cur = 'EUR', { sign = false, short = false } = {}) {
  const c = CURRENCIES[cur] || { sym: cur + ' ' };
  const dec = short ? 0 : c.dec ?? 2;
  const v = Math.abs(cents) / 100;
  const s = v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const pre = sign ? (cents > 0 ? '+' : cents < 0 ? '−' : '') : cents < 0 ? '−' : '';
  return pre + c.sym + s;
}

export const baseCents = (e) => Math.round(e.amt * e.rate * 100);

// Largest-remainder split of `total` cents by integer/real weights.
export function splitCents(total, weights) {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0);
  const W = ids.reduce((a, id) => a + weights[id], 0);
  const out = {};
  if (!ids.length || W <= 0) return out;
  let used = 0;
  const frac = [];
  ids.forEach((id, i) => {
    const raw = (total * weights[id]) / W;
    const fl = Math.floor(raw + 1e-9);
    out[id] = fl; used += fl;
    frac.push([raw - fl, i, id]);
  });
  frac.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0; i < total - used; i++) out[frac[i % frac.length][2]]++;
  return out;
}

export function expenseShares(e) {
  const total = baseCents(e);
  const ids = Object.keys(e.parts || {}).filter((id) => e.parts[id] > 0);
  if (!ids.length) return {};
  if (e.mode === 'exact') {
    const out = {};
    let sum = 0;
    ids.forEach((id) => { out[id] = Math.round(e.parts[id] * e.rate * 100); sum += out[id]; });
    const diff = total - sum;
    if (diff) {
      const big = ids.reduce((a, b) => (out[b] > out[a] ? b : a), ids[0]);
      out[big] += diff;
    }
    return out;
  }
  const w = {};
  ids.forEach((id) => (w[id] = e.mode === 'shares' ? e.parts[id] : 1));
  return splitCents(total, w);
}

export function balances(data) {
  const net = {};
  data.people.forEach((p) => (net[p.id] = 0));
  for (const e of live(data.expenses)) {
    net[e.paidBy] = (net[e.paidBy] || 0) + baseCents(e);
    const sh = expenseShares(e);
    for (const id in sh) net[id] = (net[id] || 0) - sh[id];
  }
  for (const s of live(data.settlements)) {
    net[s.from] = (net[s.from] || 0) + s.cents;
    net[s.to] = (net[s.to] || 0) - s.cents;
  }
  return net;
}

// Greedy minimal-ish transfer plan: at most n-1 payments.
export function settlePlan(net) {
  const cred = [], debt = [];
  Object.keys(net).forEach((id) => {
    if (net[id] > 0) cred.push([id, net[id]]);
    else if (net[id] < 0) debt.push([id, -net[id]]);
  });
  const by = (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
  cred.sort(by); debt.sort(by);
  const out = [];
  let i = 0, j = 0;
  while (i < cred.length && j < debt.length) {
    const t = Math.min(cred[i][1], debt[j][1]);
    if (t > 0) out.push({ from: debt[j][0], to: cred[i][0], cents: t });
    cred[i][1] -= t; debt[j][1] -= t;
    if (cred[i][1] === 0) i++;
    if (debt[j][1] === 0) j++;
  }
  return out;
}

// How many payments it would take if every expense were settled on its own.
export function naivePayments(data) {
  let n = 0;
  for (const e of live(data.expenses)) n += Object.keys(e.parts || {}).filter((id) => id !== e.paidBy && e.parts[id] > 0).length;
  return n;
}

export const totalSpent = (data) => live(data.expenses).reduce((a, e) => a + baseCents(e), 0);

// Merge two snapshots of the same trip: union by id, newest `upd` wins. Deletions are tombstones.
export function mergeTrips(a, b) {
  if (!a || !b || a.trip.id !== b.trip.id) return null;
  const stamp = (x) => x.upd || x.ts || 0;
  const union = (x, y, extra) => {
    const m = new Map();
    for (const it of [...(x || []), ...(y || [])]) {
      const p = m.get(it.id);
      if (!p) m.set(it.id, it);
      else if (extra && extra(p, it)) m.set(it.id, extra(p, it));
      else if (stamp(it) > stamp(p)) m.set(it.id, it);
    }
    return [...m.values()];
  };
  const mergeReactions = (p, it) => {
    if (it.kind !== 'msg' && it.kind !== 'expense') return null;
    const r = {};
    for (const src of [p.reactions || {}, it.reactions || {}])
      for (const em in src) r[em] = [...new Set([...(r[em] || []), ...src[em]])];
    const base = stamp(it) > stamp(p) ? it : p;
    return { ...base, reactions: r };
  };
  return {
    ...a,
    trip: { ...a.trip, rates: { ...b.trip.rates, ...a.trip.rates } },
    people: union(a.people, b.people),
    stops: union(a.stops, b.stops).sort((x, y) => x.order - y.order),
    expenses: union(a.expenses, b.expenses).sort((x, y) => x.ts - y.ts),
    settlements: union(a.settlements, b.settlements).sort((x, y) => x.ts - y.ts),
    messages: union(a.messages, b.messages, mergeReactions).sort((x, y) => x.ts - y.ts),
  };
}
