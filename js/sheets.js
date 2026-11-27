// Full-screen-ish interactions: the coin calculator, the reckoning, the roulette, settings, welcome.
import { h, clamp } from './util.js';
import * as S from './store.js';
import { fmt, balances, settlePlan, naivePayments, totalSpent, CURRENCIES, splitCents, baseCents, expenseShares, live } from './money.js';
import { CATS, guessCat } from './cats.js';
import { evalExpr } from './calc.js';
import * as snd from './sound.js';
import { encodeTrip, decodeTrip } from './sync.js';
import { K, D, base, P, av, openModal, toast, confirmBox, copyText, mobile } from './kit.js';

const OPS = /[+−×÷]/;

// ============================================================ ADD / EDIT EXPENSE
export function openAdd({ edit = null, stopId = null } = {}) {
  const d = D();
  const meId = S.me();
  const stops = S.stops();
  const st = {
    title: edit?.title || '', cat: edit?.cat || 'other', catTouched: !!edit,
    expr: edit ? String(edit.amt) : '', cur: edit?.cur || d.trip.base,
    payer: edit?.paidBy || meId, mode: edit?.mode || 'equal',
    sel: new Set(edit ? Object.keys(edit.parts).filter((id) => edit.parts[id] > 0) : d.people.map((p) => p.id)),
    w: {}, ex: {},
    stop: edit?.stop || stopId || K.ui.stopId || K.world.nearestStop() || stops[0]?.id,
    newStop: '',
  };
  d.people.forEach((p) => {
    st.w[p.id] = edit?.mode === 'shares' ? edit.parts[p.id] || 1 : 1;
    st.ex[p.id] = edit?.mode === 'exact' && edit.parts[p.id] != null ? String(edit.parts[p.id]) : '';
  });

  const amount = () => evalExpr(st.expr.replace(/[+−×÷.(]+$/, '').replace(/\(+$/, ''));
  const rate = () => d.trip.rates[st.cur] || 1;

  // ---- title + categories
  const titleIn = h('input', { class: 'title-in', placeholder: 'What was it? dinner, taxi, tickets…', maxlength: 60, value: st.title, autocomplete: 'off',
    oninput: (e) => { st.title = e.target.value; if (!st.catTouched) { st.cat = guessCat(st.title); renderCats(); } } });
  titleIn.value = st.title;
  const catsEl = h('div', { class: 'cats' });
  const renderCats = () => {
    catsEl.replaceChildren(...Object.entries(CATS).map(([k, c]) =>
      h('button', { class: 'chip' + (st.cat === k ? ' on' : ''), onclick: () => { st.cat = k; st.catTouched = true; renderCats(); snd.tick(); } }, h('span', {}, c.e), c.n)));
  };

  // ---- amount + keypad
  const curSel = h('select', { class: 'cur', onchange: (e) => { st.cur = e.target.value; refreshAmount(); refreshNumbers(); } },
    Object.keys(CURRENCIES).map((c) => h('option', { value: c, selected: c === st.cur }, c)));
  const amtDisp = h('div', { class: 'amt-disp' });
  const amtPrev = h('div', { class: 'amt-prev' });
  const refreshAmount = () => {
    const sym = (CURRENCIES[st.cur]?.sym || '').trim();
    amtDisp.replaceChildren(h('small', {}, sym), h('span', {}, st.expr || '0'));
    const v = amount();
    const hasOp = OPS.test(st.expr.slice(1)) || /[()]/.test(st.expr);
    const bits = [];
    if (v != null && hasOp) bits.push(h('button', { class: 'use', onclick: () => { st.expr = String(+v.toFixed(2)); refreshAmount(); refreshNumbers(); } }, '= ' + (+v.toFixed(2))));
    if (v != null && st.cur !== d.trip.base) bits.push(h('span', {}, `≈ ${fmt(Math.round(v * rate() * 100), d.trip.base)}  ·  1 ${st.cur} = ${+rate().toFixed(4)} ${d.trip.base}`));
    amtPrev.replaceChildren(...bits);
  };
  const press = (k) => {
    snd.tick();
    if (k === '⌫') st.expr = st.expr.slice(0, -1);
    else if (k === 'C') st.expr = '';
    else if (k === '=') { const v = amount(); if (v != null) st.expr = String(+v.toFixed(2)); }
    else if (OPS.test(k)) {
      if (!st.expr) return;
      if (OPS.test(st.expr.slice(-1))) st.expr = st.expr.slice(0, -1);
      st.expr += k;
    } else if (k === '.') {
      const seg = st.expr.split(/[+−×÷()]/).pop();
      if (seg.includes('.')) return;
      st.expr += seg === '' ? '0.' : '.';
    } else st.expr += k;
    if (st.expr.length > 24) st.expr = st.expr.slice(0, 24);
    refreshAmount(); refreshNumbers();
  };
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '.', '0', '⌫', '+', 'C', '(', ')', '='];
  let holdT = 0;
  const pad = h('div', { class: 'pad' }, keys.map((k) =>
    h('button', {
      class: 'key' + (OPS.test(k) ? ' op' : '') + (k === '=' ? ' eq' : ''), type: 'button',
      onpointerdown: () => { if (k === '⌫') holdT = setTimeout(() => { st.expr = ''; refreshAmount(); refreshNumbers(); holdT = -1; }, 520); },
      onpointerup: () => clearTimeout(holdT),
      onclick: () => { if (holdT === -1) { holdT = 0; return; } press(k); },
    }, k)));

  // ---- who paid
  const payerEl = h('div', { class: 'ppl' });
  const renderPayer = () => payerEl.replaceChildren(...d.people.map((p) =>
    h('button', { class: 'pbtn' + (st.payer === p.id ? ' on' : ''), style: { '--c': p.color }, onclick: () => { st.payer = p.id; renderPayer(); snd.tick(); } }, av(p), h('span', {}, p.name))));

  // ---- split
  const modeEl = h('div', { class: 'seg' });
  const splitEl = h('div', { class: 'split' });
  const splitNote = h('div', { class: 'split-note' });
  const nums = {};
  const renderMode = () => modeEl.replaceChildren(...[['equal', 'Equal'], ['shares', 'Shares'], ['exact', 'Exact']].map(([m, l]) =>
    h('button', { class: st.mode === m ? 'on' : '', onclick: () => { st.mode = m; renderMode(); renderSplit(); snd.tick(); } }, l)));
  const calcSplit = () => {
    const total = Math.round((amount() || 0) * 100);
    const ids = [...st.sel];
    if (st.mode === 'exact') {
      const out = {}; let sum = 0;
      ids.forEach((id) => { out[id] = Math.round((parseFloat(String(st.ex[id]).replace(',', '.')) || 0) * 100); sum += out[id]; });
      return { out, total, left: total - sum };
    }
    const w = {}; ids.forEach((id) => (w[id] = st.mode === 'shares' ? st.w[id] : 1));
    return { out: splitCents(total, w), total, left: 0 };
  };
  const renderSplit = () => {
    splitEl.replaceChildren(...d.people.map((p) => {
      const on = st.sel.has(p.id);
      const num = h('span', { class: 'num' });
      nums[p.id] = num;
      const extra = [];
      if (on && st.mode === 'shares') {
        extra.push(h('div', { class: 'step', onclick: (e) => e.stopPropagation() },
          h('button', { onclick: () => { st.w[p.id] = Math.max(1, st.w[p.id] - 1); renderSplit(); } }, '−'),
          h('b', {}, st.w[p.id]),
          h('button', { onclick: () => { st.w[p.id] = Math.min(20, st.w[p.id] + 1); renderSplit(); } }, '+')));
      }
      if (on && st.mode === 'exact') {
        extra.push(h('input', { class: 'ex', inputmode: 'decimal', placeholder: '0', value: st.ex[p.id], onclick: (e) => e.stopPropagation(),
          oninput: (e) => { st.ex[p.id] = e.target.value; refreshNumbers(); } }));
      }
      return h('div', { class: 'pcard' + (on ? ' on' : ''), style: { '--c': p.color }, onclick: () => {
        on ? st.sel.delete(p.id) : st.sel.add(p.id); renderSplit(); snd.tick();
      } }, av(p), h('b', {}, p.name), st.mode === 'exact' && on ? null : num, ...extra);
    }));
    refreshNumbers();
  };
  const refreshNumbers = () => {
    const { out, total, left } = calcSplit();
    for (const p of d.people) if (nums[p.id]) nums[p.id].textContent = st.sel.has(p.id) ? fmt(out[p.id] || 0, st.cur) : '—';
    const n = st.sel.size;
    if (!n) splitNote.textContent = 'Pick at least one person to split with.';
    else if (st.mode === 'exact') splitNote.textContent = left === 0 ? 'Every cent assigned ✓' : left > 0 ? `${fmt(left, st.cur)} left to assign` : `${fmt(-left, st.cur)} over`;
    else splitNote.textContent = st.mode === 'shares' ? `${n} people · ${[...st.sel].reduce((a, id) => a + st.w[id], 0)} shares` : `${n === d.people.length ? 'Everyone' : n + ' people'} · ${fmt(Math.round((out[[...st.sel][0]] || 0)), st.cur)} each`;
    splitNote.className = 'split-note' + (st.mode === 'exact' && left !== 0 ? ' warn' : '');
    updateFooter();
  };

  // ---- where
  const stopEl = h('div', { class: 'cats stops' });
  const newStopIn = h('input', { class: 'newstop', placeholder: 'Name the new place', maxlength: 28, oninput: (e) => { st.newStop = e.target.value; updateFooter(); } });
  const renderStops = () => {
    stopEl.replaceChildren(...stops.map((s) => h('button', { class: 'chip' + (st.stop === s.id ? ' on' : ''), onclick: () => { st.stop = s.id; renderStops(); } }, '📍 ' + s.name)),
      h('button', { class: 'chip' + (st.stop === '__new' ? ' on' : ''), onclick: () => { st.stop = '__new'; renderStops(); newStopIn.focus(); } }, '＋ new place'));
    newStopIn.style.display = st.stop === '__new' ? '' : 'none';
  };

  // ---- footer
  const msg = h('div', { class: 'foot-msg' });
  const go = h('button', { class: 'btn primary big', onclick: () => submit() }, edit ? 'Save changes' : 'Drop the coin');
  const validate = () => {
    const v = amount();
    if (v == null || v <= 0) return 'Enter an amount.';
    if (!st.sel.size) return 'Pick who shares it.';
    if (st.mode === 'exact' && calcSplit().left !== 0) return 'Exact amounts must add up to the total.';
    if (st.stop === '__new' && !st.newStop.trim()) return 'Name the new place.';
    return '';
  };
  const updateFooter = () => { const e = validate(); go.classList.toggle('dim', !!e); msg.textContent = ''; };
  const submit = () => {
    const err = validate();
    if (err) { msg.textContent = err; modal.el.classList.remove('shake'); void modal.el.offsetWidth; modal.el.classList.add('shake'); return; }
    let sid = st.stop;
    if (sid === '__new') sid = S.addStop(st.newStop).id;
    const parts = {};
    [...st.sel].forEach((id) => (parts[id] = st.mode === 'shares' ? st.w[id] : st.mode === 'exact' ? +(parseFloat(String(st.ex[id]).replace(',', '.')) || 0) : 1));
    const x = {
      title: st.title.trim() || CATS[st.cat].n, amt: +amount().toFixed(2), cur: st.cur, rate: edit && edit.cur === st.cur ? edit.rate : rate(),
      paidBy: st.payer, mode: st.mode, parts, stop: sid, cat: st.cat,
    };
    if (edit) { S.updateExpense(edit.id, x); snd.tick(); modal.close(); toast('Saved.'); return; }
    const e = S.addExpense(x);
    snd.plink(); navigator.vibrate?.(12);
    modal.close();
    K.world.flyToStop(sid);
    setTimeout(() => { K.world.ripple(...Object.values(K.world.bubbleCenter(e.id) || { x: 0, y: 0 }), P(st.payer).color); }, 450);
  };

  const sec = (label, ...kids) => h('section', {}, h('label', {}, label), ...kids);
  const body = h('div', { class: 'addsheet' },
    h('header', {}, h('h2', {}, edit ? 'Edit coin' : 'Drop a coin'), h('button', { class: 'x', onclick: () => modal.close(), 'aria-label': 'Close' }, '×')),
    titleIn, catsEl,
    h('div', { class: 'amt' }, curSel, amtDisp), amtPrev, pad,
    sec('Paid by', payerEl),
    sec('Split between', modeEl, splitEl, splitNote),
    sec('Where', stopEl, newStopIn),
    h('footer', {}, msg, go));
  const modal = openModal(body, { cls: 'sheet paper', onclose: () => document.removeEventListener('keydown', onKey, true) });
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') {
      if (e.key === 'Enter' && t === titleIn) { e.preventDefault(); t.blur(); }
      return;
    }
    if (/^[0-9]$/.test(e.key) || e.key === '.' || e.key === ',') press(e.key === ',' ? '.' : e.key);
    else if (e.key === '+') press('+'); else if (e.key === '-') press('−'); else if (e.key === '*' || e.key === 'x') press('×'); else if (e.key === '/') { e.preventDefault(); press('÷'); }
    else if (e.key === '(' || e.key === ')') press(e.key);
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); const v = amount(); if (OPS.test(st.expr.slice(1)) && v != null && e.key === '=') press('='); else submit(); }
  }
  document.addEventListener('keydown', onKey, true);
  renderCats(); refreshAmount(); renderPayer(); renderMode(); renderSplit(); renderStops(); updateFooter();
  if (!edit && !mobile()) setTimeout(() => titleIn.focus(), 250);
  return modal;
}

// ============================================================ SETTLE UP
export function buildSummary() {
  const d = D(); const b = d.trip.base;
  const net = balances(d); const plan = settlePlan(net);
  const spent = {};
  live(d.expenses).forEach((e) => (spent[e.paidBy] = (spent[e.paidBy] || 0) + baseCents(e)));
  const lines = [`🪨 ${d.trip.name}`, `${live(d.expenses).length} expenses · ${fmt(totalSpent(d), b)} total`, ''];
  lines.push('Paid so far:');
  d.people.forEach((p) => lines.push(`  ${p.name}: ${fmt(spent[p.id] || 0, b)}  (${fmt(net[p.id], b, { sign: true })})`));
  lines.push('', plan.length ? 'To settle up:' : 'Everyone is square ✓');
  plan.forEach((t) => lines.push(`  ${P(t.from).name} → ${P(t.to).name}  ${fmt(t.cents, b)}`));
  return lines.join('\n');
}

export function openSettle() {
  const wrap = h('div', { class: 'settle' });
  const m = openModal(wrap, { cls: 'full', onclose: () => unsub() });
  const unsub = S.subscribe(() => render());
  const paying = new Set();

  function render() {
    const d = D(); const b = d.trip.base; const meId = S.me();
    const net = balances(d); const plan = settlePlan(net).filter((t) => t.cents > 0);
    const naive = naivePayments(d);
    const n = d.people.length;
    const pos = {};
    d.people.forEach((p, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; pos[p.id] = [300 + Math.cos(a) * 205, 205 + Math.sin(a) * 125]; });
    const maxAbs = Math.max(1, ...Object.values(net).map(Math.abs));

    const svg = h('svg:svg', { viewBox: '0 0 600 410', class: 'reckon-svg' });
    svg.append(h('svg:defs', {}, h('svg:marker', { id: 'arr', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, h('svg:path', { d: 'M0,0 L10,5 L0,10 z', fill: '#ffc94a' }))));
    svg.append(h('svg:ellipse', { cx: 300, cy: 205, rx: 205, ry: 125, class: 'orbit' }));
    plan.forEach((t, i) => {
      const [x1, y1] = pos[t.from], [x2, y2] = pos[t.to];
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
      const ux = dx / L, uy = dy / L;
      const sx = x1 + ux * 38, sy = y1 + uy * 38, ex = x2 - ux * 44, ey = y2 - uy * 44;
      const mx = (sx + ex) / 2, my = (sy + ey) / 2;
      const cx = mx + (300 - mx) * 0.38, cy = my + (205 - my) * 0.38;
      const id = `pth${i}`;
      const isPaying = paying.has(t.from + t.to);
      svg.append(h('svg:path', { id, d: `M${sx},${sy} Q${cx},${cy} ${ex},${ey}`, class: 'flow' + (isPaying ? ' done' : ''), 'marker-end': 'url(#arr)' }));
      if (!isPaying) {
        const coin = h('svg:circle', { r: 6, class: 'coin' });
        coin.append(h('svg:animateMotion', { dur: `${2.2 + (i % 3) * 0.4}s`, repeatCount: 'indefinite' }, h('svg:mpath', { href: '#' + id })));
        svg.append(coin);
      }
      const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex, ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;
      svg.append(h('svg:g', { transform: `translate(${lx},${ly})` },
        h('svg:rect', { x: -34, y: -11, width: 68, height: 22, rx: 11, class: 'lbl-bg' }),
        h('svg:text', { x: 0, y: 4, 'text-anchor': 'middle', class: 'lbl' }, fmt(t.cents, b, { short: t.cents >= 1e6 }))));
    });
    d.people.forEach((p) => {
      const [x, y] = pos[p.id]; const v = net[p.id];
      const frac = Math.abs(v) / maxAbs;
      const C = 2 * Math.PI * 34;
      svg.append(h('svg:g', { transform: `translate(${x},${y})`, class: 'node' + (p.id === meId ? ' me' : '') },
        h('svg:circle', { r: 34, class: 'ring-bg' }),
        h('svg:circle', { r: 34, class: 'ring ' + (v >= 0 ? 'pos' : 'neg'), 'stroke-dasharray': `${C * frac} ${C}`, transform: 'rotate(-90)' }),
        h('svg:circle', { r: 27, fill: p.color }),
        h('svg:text', { y: 9, 'text-anchor': 'middle', class: 'ini' }, p.name[0].toUpperCase()),
        h('svg:text', { y: 56, 'text-anchor': 'middle', class: 'nm' }, p.name),
        h('svg:text', { y: 72, 'text-anchor': 'middle', class: 'bal ' + (v > 0 ? 'pos' : v < 0 ? 'neg' : '') }, Math.abs(v) < 1 ? 'square' : fmt(v, b, { sign: true }))));
    });

    const tickets = plan.map((t) => {
      const key = t.from + t.to;
      const mine = t.from === meId || t.to === meId;
      const tk = h('div', { class: 'ticket' + (paying.has(key) ? ' paid' : '') + (mine ? ' mine' : '') },
        h('div', { class: 'tk-who' }, av(P(t.from)), h('span', { class: 'nm' }, P(t.from).name), h('em', {}, 'pays'), av(P(t.to)), h('span', { class: 'nm' }, P(t.to).name)),
        h('div', { class: 'tk-amt' }, fmt(t.cents, b)),
        h('div', { class: 'tk-act' },
          t.to === meId ? h('button', { class: 'btn ghost sm', onclick: () => { S.addMessage({ text: `${P(t.from).name}, friendly nudge: ${fmt(t.cents, b)} when you can 🙏` }); toast('Nudge sent in chat.'); } }, 'Nudge') : null,
          h('button', { class: 'btn primary sm', onclick: () => {
            if (paying.has(key)) return;
            paying.add(key); snd.stamp(); navigator.vibrate?.(20);
            render();
            setTimeout(() => { S.settle(t.from, t.to, t.cents); paying.delete(key); if (!settlePlan(balances(D())).length) setTimeout(() => snd.chime(), 200); }, 750);
          } }, 'Mark paid')),
        h('div', { class: 'stamp' }, 'PAID'));
      return tk;
    });

    const square = !plan.length;
    const stats = naive > 0 ? h('div', { class: 'stats' },
      h('div', {}, h('b', {}, String(naive)), h('span', {}, 'payments if everyone paid back per expense')),
      h('div', { class: 'arrow' }, '→'),
      h('div', { class: 'hot' }, h('b', {}, String(plan.length)), h('span', {}, plan.length === 1 ? 'payment with Cairn' : 'payments with Cairn'))) : null;

    wrap.replaceChildren(
      h('header', {}, h('div', {}, h('h2', {}, 'The Reckoning'), h('p', {}, `${d.trip.name} · ${fmt(totalSpent(d), b)} spent by ${n} people`)),
        h('button', { class: 'x light', onclick: () => m.close(), 'aria-label': 'Close' }, '×')),
      h('div', { class: 'settle-grid' },
        h('div', { class: 'reckon' }, svg, stats),
        h('div', { class: 'tickets' },
          square ? h('div', { class: 'square' }, h('div', { class: 'big' }, '✦'), h('h3', {}, 'Everyone’s square'), h('p', {}, 'Nobody owes anybody. Go enjoy the rest of the trip.'), confetti()) : tickets,
          h('div', { class: 'settle-foot' },
            h('button', { class: 'btn ghost', onclick: async () => { const ok = await copyText(buildSummary()); toast(ok ? 'Summary copied. Paste it in your group chat.' : 'Couldn’t copy.'); } }, 'Copy summary'),
            navigator.share ? h('button', { class: 'btn ghost', onclick: () => navigator.share({ title: d.trip.name, text: buildSummary() }).catch(() => {}) }, 'Share…') : null,
            h('p', { class: 'fine' }, 'Marking paid only records it here. Cairn never moves real money.')))));
  }
  render();
  if (!settlePlan(balances(D())).length) setTimeout(() => snd.chime(), 300);
}

function confetti() {
  const colors = ['#ff7a59', '#ffc94a', '#5fd6a4', '#62b8ff', '#b79cff', '#ff8fc0'];
  return h('div', { class: 'confetti' }, Array.from({ length: 36 }, (_, i) =>
    h('i', { style: { left: (i * 97) % 100 + '%', background: colors[i % 6], animationDelay: (i % 9) * 0.12 + 's', animationDuration: 2.2 + (i % 5) * 0.4 + 's', transform: `rotate(${i * 40}deg)` } })));
}

// ============================================================ WHO TREATS NEXT
export function openRoulette() {
  const d = D(); const net = balances(d);
  const w = d.people.map((p) => Math.max(0, -net[p.id]) + 800);
  const sum = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum, win = 0;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) { win = i; break; } }
  const name = h('div', { class: 'roul-name' }, '…');
  const odds = h('div', { class: 'odds' }, d.people.map((p, i) => h('div', { style: { '--c': p.color } }, h('i', { style: { width: (w[i] / sum) * 100 + '%' } }), h('span', {}, p.name))));
  const post = h('button', { class: 'btn primary', style: { visibility: 'hidden' }, onclick: () => { S.addMessage({ kind: 'sys', from: null, text: `🎲 Next to treat: ${d.people[win].name}` }); m.close(); } }, 'Post to chat');
  const again = h('button', { class: 'btn ghost', style: { visibility: 'hidden' }, onclick: () => { m.close(); openRoulette(); } }, 'Spin again');
  const body = h('div', { class: 'roul' }, h('h3', {}, 'Who treats next?'), h('p', {}, 'Weighted by who has paid the least so far.'), name, odds, h('div', { class: 'row' }, again, post));
  const m = openModal(body, { cls: 'small paper' });
  let i = 0, delay = 55;
  const spin = () => {
    const idx = i % d.people.length; const p = d.people[idx];
    name.textContent = p.name; name.style.color = p.color; snd.tick(); i++;
    delay *= 1.11;
    if (delay > 420 && idx === win) { name.classList.add('land'); snd.pop(); post.style.visibility = again.style.visibility = 'visible'; return; }
    setTimeout(spin, delay);
  };
  spin();
}

// ============================================================ SETTINGS
export function openMenu() {
  const d = D(); const meId = S.me();
  const nameIn = h('input', { class: 'line', value: d.trip.name, maxlength: 40, onchange: (e) => { if (e.target.value.trim()) S.renameTrip(e.target.value.trim()); } });
  const meRow = h('div', { class: 'ppl' }, d.people.map((p) => h('button', { class: 'pbtn' + (p.id === meId ? ' on' : ''), style: { '--c': p.color }, onclick: () => { S.setMe(p.id); m.close(); toast(`You're ${p.name} on this device.`); } }, av(p), h('span', {}, p.name))));
  const addIn = h('input', { class: 'line', placeholder: 'Add a traveler…', maxlength: 20, onkeydown: (e) => { if (e.key === 'Enter') addBtn.click(); } });
  const addBtn = h('button', { class: 'btn ghost sm', onclick: () => { if (addIn.value.trim()) { S.addPerson(addIn.value); m.close(); toast('Welcome aboard.'); } } }, 'Add');
  const item = (icon, label, sub, fn, cls = '') => h('button', { class: 'mi ' + cls, onclick: fn }, h('span', { class: 'ic' }, icon), h('span', {}, h('b', {}, label), sub ? h('small', {}, sub) : null));
  const body = h('div', { class: 'menu' },
    h('label', {}, 'Trip name'), nameIn,
    h('label', {}, 'On this device you are'), meRow,
    h('label', {}, 'Add someone mid-trip'), h('div', { class: 'addrow' }, addIn, addBtn),
    h('hr'),
    item('🔗', 'Copy sync link', 'Send it to the group. Opening it merges everyone’s coins.', async () => {
      const code = await encodeTrip(D());
      const url = location.origin + location.pathname + '#sync=' + code;
      const ok = await copyText(url); toast(ok ? `Link copied (${Math.round(url.length / 1024 * 10) / 10} KB). Paste it in your group chat.` : 'Couldn’t copy.'); m.close();
    }),
    item('📥', 'Merge a link', 'Paste a sync link a friend sent you.', () => { m.close(); openMerge(); }),
    item('🧾', 'Copy summary', 'Plain text for WhatsApp, iMessage, anywhere.', async () => { const ok = await copyText(buildSummary()); toast(ok ? 'Summary copied.' : 'Couldn’t copy.'); m.close(); }),
    item('💱', 'Exchange rates', 'Set what 1 EUR-ish is in your base currency.', () => { m.close(); openRates(); }),
    item(snd.isOn() ? '🔊' : '🔇', 'Sound', snd.isOn() ? 'On. Tap to mute.' : 'Muted. Tap to unmute.', () => { snd.setOn(!snd.isOn()); m.close(); if (snd.isOn()) snd.plink(); }),
    item('🗑️', 'Start over', 'Forget this trip on this device.', async () => {
      m.close();
      if (await confirmBox('Start over?', 'This clears the trip from this device. A sync link is the only backup.', 'Clear trip', true)) { S.resetAll(); K.onReset?.(); }
    }, 'danger'));
  const m = openModal(body, { cls: 'menu-pop paper' });
}

export function openMerge() {
  const ta = h('textarea', { class: 'paste', placeholder: 'Paste a Cairn link here…', rows: 4 });
  const m = openModal(h('div', { class: 'confirm' }, h('h3', {}, 'Merge a link'), h('p', {}, 'Coins, chat and payments from the link are added to yours. Nothing gets overwritten.'), ta,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: async () => { try { await applySync(ta.value); m.close(); } catch (e) { toast(e.message || 'That link didn’t work.'); } } }, 'Merge'))), { cls: 'small paper' });
  setTimeout(() => ta.focus(), 200);
}

export async function applySync(code) {
  const incoming = await decodeTrip(code);
  const cur = S.get();
  if (!cur) {
    S.adopt(incoming); K.onReset?.(true); askWho(); return;
  }
  if (cur.trip.id === incoming.trip.id) {
    const before = live(cur.expenses).length + cur.messages.length + cur.settlements.length;
    S.mergeIn(incoming);
    const nd = S.get();
    const gained = live(nd.expenses).length + nd.messages.length + nd.settlements.length - before;
    toast(gained > 0 ? `Merged. ${gained} new thing${gained > 1 ? 's' : ''} landed on the map.` : 'Already up to date.');
  } else if (await confirmBox('Different trip', `“${incoming.trip.name}” isn’t the trip you have open. Open it instead? Yours is replaced on this device.`, 'Open it', true)) {
    S.adopt(incoming); K.onReset?.(true); askWho();
  }
}

export function askWho() {
  const d = D();
  const body = h('div', { class: 'confirm' }, h('h3', {}, 'Which one are you?'), h('p', {}, `Pick your name in “${d.trip.name}”.`),
    h('div', { class: 'ppl big' }, d.people.map((p) => h('button', { class: 'pbtn', style: { '--c': p.color }, onclick: () => { S.setMe(p.id); m.close(); } }, av(p), h('span', {}, p.name)))));
  const m = openModal(body, { cls: 'small paper', dismiss: false });
}

export function openRates() {
  const d = D(); const b = d.trip.base;
  const used = new Set(live(d.expenses).map((e) => e.cur));
  const list = Object.keys(CURRENCIES).filter((c) => c !== b).sort((a, c) => (used.has(c) ? -1 : 0) - (used.has(c) ? 0 : 1) || a.localeCompare(c));
  const body = h('div', { class: 'confirm rates' }, h('h3', {}, 'Exchange rates'),
    h('p', {}, `How many ${b} one unit is worth. Approximate defaults; edit before you spend. Existing coins keep the rate they were saved with.`),
    h('div', { class: 'rate-list' }, list.map((c) => h('label', { class: 'rate' }, h('span', {}, h('b', {}, c), ' ', CURRENCIES[c].name),
      h('input', { inputmode: 'decimal', value: +(+d.trip.rates[c]).toFixed(4), onchange: (e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (v > 0) S.setRate(c, v); else e.target.value = d.trip.rates[c]; } })))),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => m.close() }, 'Done')));
  const m = openModal(body, { cls: 'small paper tall' });
}

// ============================================================ WELCOME
export function showWelcome(onDone) {
  const names = ['', '', ''];
  const listEl = h('div', { class: 'crew-in' });
  const renderNames = () => listEl.replaceChildren(...names.map((n, i) =>
    h('div', { class: 'crew-row' }, h('i', { style: { background: ['#ff7a59', '#ffc94a', '#5fd6a4', '#62b8ff', '#b79cff', '#ff8fc0', '#c6e65a', '#4fd8e0', '#ff9f43', '#9aa5ff'][i % 10] } }, (n[0] || (i + 1)).toString().toUpperCase()),
      h('input', { class: 'line', placeholder: i === 0 ? 'Your name' : 'Travel buddy', value: n, maxlength: 20, oninput: (e) => { names[i] = e.target.value; e.target.previousSibling.textContent = (e.target.value[0] || i + 1).toString().toUpperCase(); } }),
      i > 1 ? h('button', { class: 'x tiny', onclick: () => { names.splice(i, 1); renderNames(); }, 'aria-label': 'Remove' }, '×') : null)));
  renderNames();
  const tripIn = h('input', { class: 'line big', placeholder: 'Name the trip (Lisbon, Alps, Cousin’s wedding…)', maxlength: 40 });
  const stopIn = h('input', { class: 'line', placeholder: 'First stop (Lisbon, Chamonix…)', maxlength: 28 });
  const baseSel = h('select', { class: 'cur' }, Object.keys(CURRENCIES).map((c) => h('option', { value: c }, `${c} · ${CURRENCIES[c].name}`)));
  const err = h('div', { class: 'foot-msg' });
  const start = () => {
    const ns = names.map((n) => n.trim()).filter(Boolean);
    if (ns.length < 2) { err.textContent = 'A trip needs at least two people.'; return; }
    if (new Set(ns.map((n) => n.toLowerCase())).size !== ns.length) { err.textContent = 'Everyone needs a different name.'; return; }
    S.createTrip({ firstStop: stopIn.value, name: tripIn.value, base: baseSel.value, names: ns, meIndex: names.map((n) => n.trim()).findIndex(Boolean) });
    ov.classList.add('out'); setTimeout(() => ov.remove(), 600);
    onDone('new');
  };
  const ov = h('div', { class: 'welcome' },
    h('div', { class: 'w-card paper' },
      h('div', { class: 'w-logo', html: logo(64) }),
      h('h1', {}, 'Cairn'),
      h('p', { class: 'tag' }, 'Mark the trail. Split the bill.'),
      h('p', { class: 'sub' }, 'Every expense becomes a coin on a map of your trip. Zoom in to see who paid, zoom out to see who owes. Settle in a few taps at the end.'),
      h('div', { class: 'w-form' }, h('label', {}, 'Trip'), tripIn, stopIn, h('div', { class: 'row2' }, baseSel), h('label', {}, 'The crew'), listEl,
        h('button', { class: 'btn ghost sm', onclick: () => { if (names.length < 10) { names.push(''); renderNames(); } } }, '＋ add traveler'), err),
      h('div', { class: 'w-actions' },
        h('button', { class: 'btn primary big', onclick: start }, 'Start the trip'),
        h('button', { class: 'btn ghost', onclick: () => { S.loadDemo(); ov.classList.add('out'); setTimeout(() => ov.remove(), 600); onDone('demo'); } }, 'Explore a demo trip'),
        h('button', { class: 'linkish', onclick: () => { openMerge(); } }, 'I have a sync link'))));
  document.getElementById('layers').append(ov);
  return ov;
}

export const logo = (s = 32) => `<svg width="${s}" height="${s}" viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="25.5" rx="12" ry="5" fill="#ff6a4d"/><ellipse cx="16" cy="17.5" rx="8.6" ry="4.4" fill="#ffc94a"/><ellipse cx="16" cy="10.6" rx="5.4" ry="3.4" fill="#5fd6a4"/><ellipse cx="14" cy="9.6" rx="1.8" ry="1" fill="#fff" opacity=".35"/></svg>`;
