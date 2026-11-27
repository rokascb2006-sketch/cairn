import { evalExpr } from './calc.js';
import { CURRENCIES } from './money.js';
import { guessCat } from './cats.js';

const SYM = { '€': 'EUR', '$': 'USD', '£': 'GBP', '¥': 'JPY' };

export function findPerson(data, word, meId) {
  const w = word.replace(/^@/, '').replace(/[.,!?]+$/, '').toLowerCase();
  if (!w) return null;
  if (w === 'me' || w === 'i') return data.people.find((p) => p.id === meId) || null;
  const exact = data.people.find((p) => p.name.toLowerCase() === w);
  if (exact) return exact;
  const pre = data.people.filter((p) => p.name.toLowerCase().startsWith(w));
  return pre.length === 1 ? pre[0] : null;
}

// /paid 84 dinner with ana leo   ·   /paid 30 taxi by jonas   ·   /paid €12.5 coffee except teo
export function parseCommand(text, data, meId, stopId) {
  const m = text.trim().match(/^\/(\w+)\s*(.*)$/);
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  const rest = m[2];
  if (cmd === 'calc') {
    const v = evalExpr(rest);
    return v == null ? { error: 'Couldn’t read that sum.' } : { type: 'calc', text: `${rest.trim()} = ${+v.toFixed(4)}` };
  }
  if (['next', 'settle', 'balance', 'balances', 'help'].includes(cmd)) return { type: cmd === 'balances' ? 'balance' : cmd };
  if (!['paid', 'pay', 'spent', 'add'].includes(cmd)) return { error: 'Unknown command. Try /paid, /calc, /next, /balance, /settle.' };

  const toks = rest.split(/\s+/).filter(Boolean);
  if (!toks.length) return { error: 'Try: /paid 84 dinner with ana leo' };
  let cur = null;
  let amtTok = toks.shift();
  if (SYM[amtTok[0]]) { cur = SYM[amtTok[0]]; amtTok = amtTok.slice(1); }
  const amt = evalExpr(amtTok);
  if (amt == null || amt <= 0) return { error: 'I need an amount first, like /paid 42.50 taxi.' };
  if (toks[0] && /^[A-Za-z]{3}$/.test(toks[0]) && CURRENCIES[toks[0].toUpperCase()]) cur = toks.shift().toUpperCase();

  const title = [], withL = [], byL = [], exL = [];
  let bucket = title;
  for (const w of toks) {
    const lw = w.toLowerCase();
    if (['with', 'between', 'among', 'for'].includes(lw) && bucket === title && title.length) bucket = withL;
    else if (['by', 'from'].includes(lw) && bucket !== byL) bucket = byL;
    else if (['except', 'without', 'excl'].includes(lw)) bucket = exL;
    else bucket.push(w);
  }
  const resolve = (words) => {
    const ids = [];
    for (const w of words) {
      if (['and', '&', 'everyone', 'all', 'the', 'and,'].includes(w.toLowerCase())) continue;
      const p = findPerson(data, w, meId);
      if (!p) return { bad: w };
      ids.push(p.id);
    }
    return { ids };
  };
  const rb = resolve(byL), rw = resolve(withL), re = resolve(exL);
  const bad = rb.bad || rw.bad || re.bad;
  if (bad) return { error: `I don’t know “${bad}”. Names: ${data.people.map((p) => p.name).join(', ')}.` };
  const paidBy = rb.ids[0] || meId;
  let ids = data.people.map((p) => p.id);
  if (rw.ids.length) ids = [...new Set([paidBy, ...rw.ids])];
  if (re.ids.length) ids = ids.filter((id) => !re.ids.includes(id));
  if (!ids.length) return { error: 'Nobody left to split with.' };
  const parts = {}; ids.forEach((id) => (parts[id] = 1));
  const t = title.join(' ').trim();
  return {
    type: 'expense',
    draft: { title: t || 'Expense', amt, cur: cur || data.trip.base, paidBy, parts, mode: 'equal', cat: guessCat(t), stop: stopId },
  };
}
