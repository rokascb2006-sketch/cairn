// The Ledger: every expense in one place, with filters and totals.
import { h, dayLabel, timeLabel } from './util.js';
import * as S from './store.js';
import { fmt, baseCents, expenseShares, balances, live, totalSpent } from './money.js';
import { CATS } from './cats.js';
import { K, D, P, av, openModal } from './kit.js';

export function openLedger() {
  const f = { q: '', person: null, cat: null, stop: null, sort: 'date' };
  const wrap = h('div', { class: 'ledger' });
  const m = openModal(wrap, { cls: 'full paper', onclose: () => unsub() });
  const unsub = S.subscribe(() => render());

  function render() {
    const d = D(); const b = d.trip.base;
    const all = live(d.expenses);
    const net = balances(d);
    const total = totalSpent(d);
    const q = f.q.trim().toLowerCase();
    const list = all.filter((e) =>
      (!f.person || e.paidBy === f.person || (e.parts[f.person] > 0)) &&
      (!f.cat || e.cat === f.cat) && (!f.stop || e.stop === f.stop) &&
      (!q || e.title.toLowerCase().includes(q) || P(e.paidBy).name.toLowerCase().includes(q)));
    list.sort(f.sort === 'amount' ? (x, y) => baseCents(y) - baseCents(x) : (x, y) => y.ts - x.ts);
    const shown = list.reduce((a, e) => a + baseCents(e), 0);

    // category bar
    const byCat = {};
    all.forEach((e) => (byCat[e.cat] = (byCat[e.cat] || 0) + baseCents(e)));
    const cats = Object.entries(byCat).sort((x, y) => y[1] - x[1]);
    const catBar = h('div', { class: 'catbar' }, cats.map(([c, v]) =>
      h('button', { class: 'seg' + (f.cat === c ? ' on' : ''), style: { flex: v, '--k': CATS[c].hue || '#1b2420' }, title: `${CATS[c].n} ${fmt(v, b)}`, onclick: () => { f.cat = f.cat === c ? null : c; render(); } }, h('span', {}, CATS[c].e))));
    const catLegend = h('div', { class: 'catleg' }, cats.map(([c, v]) => h('span', {}, `${CATS[c].e} ${CATS[c].n} `, h('b', {}, fmt(v, b, { short: true })), ` · ${Math.round((v / total) * 100)}%`)));

    // people table
    const paid = {}, share = {};
    all.forEach((e) => { paid[e.paidBy] = (paid[e.paidBy] || 0) + baseCents(e); const sh = expenseShares(e); for (const id in sh) share[id] = (share[id] || 0) + sh[id]; });
    const people = h('div', { class: 'ppl-table' }, d.people.map((p) =>
      h('button', { class: 'prow' + (f.person === p.id ? ' on' : ''), style: { '--c': p.color }, onclick: () => { f.person = f.person === p.id ? null : p.id; render(); } },
        av(p, 'sm'), h('b', {}, p.name), h('span', {}, 'paid ', h('i', {}, fmt(paid[p.id] || 0, b, { short: true }))), h('span', {}, 'share ', h('i', {}, fmt(share[p.id] || 0, b, { short: true }))),
        h('em', { class: net[p.id] > 1 ? 'pos' : net[p.id] < -1 ? 'neg' : '' }, Math.abs(net[p.id]) < 2 ? 'even' : fmt(net[p.id], b, { sign: true })))));

    // grouped rows
    const rows = [];
    let lastDay = '', dayTotal = 0, dayHead = null;
    const closeDay = () => { if (dayHead) dayHead.querySelector('b').textContent = fmt(dayTotal, b); };
    list.forEach((e) => {
      if (f.sort === 'date') {
        const day = dayLabel(e.ts);
        if (day !== lastDay) { closeDay(); lastDay = day; dayTotal = 0; dayHead = h('div', { class: 'l-day' }, h('span', {}, day), h('b')); rows.push(dayHead); }
        dayTotal += baseCents(e);
      }
      const n = Object.keys(e.parts).filter((k) => e.parts[k] > 0);
      const stop = d.stops.find((s) => s.id === e.stop);
      rows.push(h('button', { class: 'l-row', style: { '--c': P(e.paidBy).color }, onclick: () => { m.close(); K.focusExpense(e.id); } },
        h('span', { class: 'em' }, CATS[e.cat]?.e),
        h('span', { class: 'tx' }, h('b', {}, e.title), h('small', {}, `${stop?.name || ''} · ${timeLabel(e.ts)}`)),
        h('span', { class: 'who' }, av(P(e.paidBy), 'sm'), h('small', {}, n.length === d.people.length ? 'all' : n.map((id) => P(id).name[0]).join(' '))),
        h('span', { class: 'am' }, fmt(baseCents(e), b), e.cur !== b ? h('small', {}, fmt(Math.round(e.amt * 100), e.cur)) : null)));
    });
    closeDay();

    const search = h('input', { class: 'line', placeholder: 'Search expenses…', value: f.q, oninput: (e) => { f.q = e.target.value; const pos = e.target.selectionStart; render(); const i = wrap.querySelector('.line'); i.focus(); i.setSelectionRange(pos, pos); } });
    const stopChips = h('div', { class: 'cats' }, d.stops.map((s) => h('button', { class: 'chip' + (f.stop === s.id ? ' on' : ''), onclick: () => { f.stop = f.stop === s.id ? null : s.id; render(); } }, '📍 ' + s.name)),
      h('button', { class: 'chip', onclick: () => { f.sort = f.sort === 'date' ? 'amount' : 'date'; render(); } }, f.sort === 'date' ? '↓ Newest' : '↓ Biggest'));
    const filtered = f.person || f.cat || f.stop || q;

    wrap.replaceChildren(
      h('header', {}, h('div', {}, h('h2', {}, 'The Ledger'), h('p', {}, `${d.trip.name} · every coin in one place`)), h('button', { class: 'x', onclick: () => m.close(), 'aria-label': 'Close' }, '×')),
      h('div', { class: 'l-grid' },
        h('aside', {},
          h('div', { class: 'l-total' }, h('small', {}, 'Total spent'), h('b', {}, fmt(total, b)), h('span', {}, `${all.length} expenses · ${fmt(Math.round(total / Math.max(1, d.people.length)), b)} per person`)),
          h('label', {}, 'Where it went'), catBar, catLegend,
          h('label', {}, 'The crew'), people,
          filtered ? h('button', { class: 'btn ghost sm', onclick: () => { Object.assign(f, { q: '', person: null, cat: null, stop: null }); render(); } }, 'Clear filters') : null),
        h('section', {},
          search, stopChips,
          h('div', { class: 'l-sum' }, filtered ? `${list.length} of ${all.length} shown · ${fmt(shown, b)}` : `${all.length} expenses`),
          h('div', { class: 'l-list' }, rows.length ? rows : h('p', { class: 'empty' }, 'Nothing matches. Try clearing a filter.')))));
  }
  render();
}
