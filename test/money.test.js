import assert from 'node:assert/strict';
import { splitCents, expenseShares, balances, settlePlan, mergeTrips, baseCents, defaultRates, naivePayments } from '../js/money.js';
import { evalExpr } from '../js/calc.js';
import { encodeTrip, decodeTrip } from '../js/sync.js';
import { guessCat } from '../js/cats.js';

// splits always sum exactly
const s = splitCents(1000, { a: 1, b: 1, c: 1 });
assert.equal(s.a + s.b + s.c, 1000);
assert.deepEqual(Object.values(splitCents(1, { a: 1, b: 1, c: 1 })).sort(), [0, 0, 1]);
const sh = splitCents(10000, { a: 2, b: 1, c: 1 });
assert.deepEqual(sh, { a: 5000, b: 2500, c: 2500 });

// exact mode repairs rounding drift
const ex = { amt: 28, rate: 1, mode: 'exact', parts: { a: 18, b: 10 } };
assert.deepEqual(expenseShares(ex), { a: 1800, b: 1000 });
const ex2 = { amt: 10, rate: 1, mode: 'exact', parts: { a: 3.333, b: 3.333, c: 3.333 } };
assert.equal(Object.values(expenseShares(ex2)).reduce((x, y) => x + y, 0), 1000);

// currency conversion
const r = defaultRates('EUR');
assert.ok(Math.abs(r.USD - 0.92) < 1e-9);
assert.equal(baseCents({ amt: 10, rate: 0.92 }), 920);

// balances & settle
const data = {
  trip: { id: 't' }, people: ['a', 'b', 'c'].map((id) => ({ id })), stops: [], messages: [],
  expenses: [
    { id: 'e1', amt: 90, rate: 1, paidBy: 'a', mode: 'equal', parts: { a: 1, b: 1, c: 1 } },
    { id: 'e2', amt: 30, rate: 1, paidBy: 'b', mode: 'equal', parts: { a: 1, b: 1 } },
    { id: 'e3', amt: 50, rate: 1, paidBy: 'c', mode: 'equal', parts: { a: 1, b: 1, c: 1 }, del: true },
  ],
  settlements: [],
};
let net = balances(data);
assert.equal(Object.values(net).reduce((x, y) => x + y, 0), 0);
assert.deepEqual(net, { a: 4500, b: -1500, c: -3000 });
let plan = settlePlan(net);
assert.equal(plan.length, 2);
assert.equal(plan.reduce((x, p) => x + p.cents, 0), 4500);
assert.equal(naivePayments(data), 3);
data.settlements.push({ id: 's', from: 'c', to: 'a', cents: 3000 });
net = balances(data);
assert.deepEqual(net, { a: 1500, b: -1500, c: 0 });

// prime-ish rounding stress
for (let n = 0; n < 200; n++) {
  const ppl = Array.from({ length: 2 + (n % 6) }, (_, i) => 'p' + i);
  const d = { trip: { id: 'x' }, people: ppl.map((id) => ({ id })), settlements: [], expenses: [] };
  for (let k = 0; k < 8; k++) {
    const parts = {}; ppl.forEach((id, i) => { if ((i + k + n) % 3) parts[id] = 1 + ((i * k) % 3); });
    if (!Object.keys(parts).length) parts[ppl[0]] = 1;
    d.expenses.push({ id: 'e' + k, amt: +(Math.random() * 300).toFixed(2), rate: 0.9137, paidBy: ppl[k % ppl.length], mode: 'shares', parts });
  }
  const nt = balances(d);
  assert.equal(Object.values(nt).reduce((x, y) => x + y, 0), 0);
  const pl = settlePlan(nt);
  assert.ok(pl.length <= ppl.length - 1);
  pl.forEach((p) => { nt[p.from] += p.cents; nt[p.to] -= p.cents; });
  assert.ok(Object.values(nt).every((v) => v === 0));
}

// calculator
assert.equal(evalExpr('12.5+30*2'), 72.5);
assert.equal(evalExpr('(10+5)/3'), 5);
assert.equal(evalExpr('120÷4'), 30);
assert.equal(evalExpr('1,5×2'), 3);
assert.equal(evalExpr('50%'), 0.5);
assert.equal(evalExpr('12+'), null);
assert.equal(evalExpr('process.exit()'), null);

// merge
const A = { trip: { id: 't', rates: { EUR: 1 } }, people: [{ id: 'a' }], stops: [{ id: 's', order: 0 }], expenses: [{ id: 'e1', ts: 1, upd: 5, title: 'new' }], settlements: [], messages: [{ id: 'm', kind: 'msg', ts: 1, reactions: { '👍': ['a'] } }] };
const B = { trip: { id: 't', rates: { EUR: 1 } }, people: [{ id: 'a' }, { id: 'b' }], stops: [{ id: 's', order: 0 }], expenses: [{ id: 'e1', ts: 1, upd: 2, title: 'old' }, { id: 'e2', ts: 2 }], settlements: [], messages: [{ id: 'm', kind: 'msg', ts: 1, reactions: { '👍': ['b'] } }] };
const M = mergeTrips(A, B);
assert.equal(M.people.length, 2);
assert.equal(M.expenses.find((e) => e.id === 'e1').title, 'new');
assert.equal(M.expenses.length, 2);
assert.deepEqual(M.messages[0].reactions['👍'].sort(), ['a', 'b']);
assert.equal(mergeTrips(A, { ...B, trip: { id: 'other' } }), null);

// link round trip
const code = await encodeTrip(B);
assert.deepEqual(await decodeTrip('https://x/#sync=' + code), B);

assert.equal(guessCat('Train to Porto'), 'transport');
assert.equal(guessCat('Rooftop drinks'), 'drinks');
assert.equal(guessCat('Pastéis de nata'), 'coffee');
console.log('all money tests passed');
