import { uid, PALETTE } from './util.js';
import { defaultRates } from './money.js';
import { guessCat } from './cats.js';

const DAY = 86400000;

// A believable demo trip so the first impression is a living map, not an empty form.
export function makeDemo() {
  const now = Date.now();
  const people = ['Mara', 'Jonas', 'Priya', 'Teo'].map((n, i) => ({ id: 'p_' + n.toLowerCase(), name: n, color: PALETTE[i] }));
  const [M, J, P, T] = people.map((p) => p.id);
  const all = { [M]: 1, [J]: 1, [P]: 1, [T]: 1 };
  const stops = [
    { id: 's_lis', name: 'Lisbon', order: 0 },
    { id: 's_sin', name: 'Sintra', order: 1 },
    { id: 's_por', name: 'Porto', order: 2 },
  ];
  // [title, amount, payer, parts, stop, daysAgo, hour, mode]
  const rows = [
    ['Flights LIS', 412.6, J, all, 's_lis', 6.1, 9],
    ['Airbnb Alfama · 3 nights', 540, M, all, 's_lis', 6, 12],
    ['Pastéis de nata', 14.4, T, all, 's_lis', 5.9, 10],
    ['Tram 28 tickets', 12, P, all, 's_lis', 5.8, 11],
    ['Time Out Market dinner', 87.5, M, all, 's_lis', 5.7, 20],
    ['Fado night', 96, P, { [M]: 1, [P]: 1, [T]: 1 }, 's_lis', 5.5, 22],
    ['Uber to Belém', 18.3, T, { [M]: 1, [J]: 1, [T]: 1 }, 's_lis', 5.2, 15],
    ['Rooftop drinks', 63.8, J, { [J]: 2, [M]: 1, [P]: 1, [T]: 1 }, 's_lis', 4.9, 21, 'shares'],
    ['Train to Sintra', 17.2, P, all, 's_sin', 4.1, 9],
    ['Pena Palace tickets', 60, T, all, 's_sin', 4, 11],
    ['Lunch at the quinta', 72.1, J, all, 's_sin', 3.9, 14],
    ['Souvenir tiles', 28, M, { [M]: 18, [P]: 10 }, 's_sin', 3.8, 16, 'exact'],
    ['Train to Porto', 142, P, all, 's_por', 2.6, 10],
    ['Hotel Porto · 2 nights', 380, T, all, 's_por', 2.5, 14],
    ['Port cellar tour', 120, J, all, 's_por', 1.9, 16],
    ['Groceries for the room', 34.9, M, { [M]: 1, [P]: 1 }, 's_por', 1.4, 18],
  ];
  const expenses = rows.map(([title, amt, paidBy, parts, stop, ago, hr, mode], i) => {
    const ts = now - ago * DAY + hr * 60000;
    return { id: 'e_' + i, title, amt, cur: 'EUR', rate: 1, paidBy, parts, mode: mode || 'equal', stop, cat: guessCat(title), ts, upd: ts, by: paidBy };
  });
  const msg = (from, text, ts, extra = {}) => ({ id: uid('m'), kind: 'msg', from, text, ts, reactions: {}, ...extra });
  const messages = [
    { id: uid('m'), kind: 'sys', from: null, text: 'Trip “Portugal, finally” started.', ts: now - 7 * DAY },
    msg(J, 'ok flights are booked 🙌 I\'ll put them in', now - 6.2 * DAY),
    msg(M, 'airbnb is on me, door code is 4471', now - 6 * DAY + 600000),
    msg(P, 'tram 28 is a trap but we\'re doing it', now - 5.8 * DAY + 900000, { reactions: { '😂': [M, T] } }),
    msg(T, 'those nata are life-changing', now - 5.9 * DAY + 1200000, { reactions: { '🔥': [J, P, M] } }),
    msg(J, 'I skipped fado btw so don\'t split it with me', now - 5.5 * DAY + 3000000),
    msg(M, 'who is treating next?', now - 4.2 * DAY),
    msg(T, 'pena palace was worth every cent', now - 4 * DAY + 5000000, { expense: 'e_9' }),
    msg(P, 'I gave Mara a tile as a gift, so it\'s mostly hers', now - 3.8 * DAY + 2000000, { expense: 'e_11' }),
    msg(J, 'train to porto at 10:04, don\'t be late', now - 2.7 * DAY),
    msg(M, 'we should settle up before the flight home', now - 1 * DAY, { reactions: { '👍': [J, P, T] } }),
  ];
  expenses.forEach((e) => messages.push({ id: uid('m'), kind: 'expense', from: e.paidBy, expense: e.id, ts: e.ts + 1, reactions: {} }));
  messages.sort((a, b) => a.ts - b.ts);
  return {
    trip: { id: 't_demo', name: 'Portugal, finally', base: 'EUR', rates: defaultRates('EUR'), created: now - 7 * DAY },
    people, stops, expenses, settlements: [], messages,
  };
}
