// HUD, receipt panel, campfire chat, and the glue between the map and everything else.
import { h, timeLabel, dayLabel } from './util.js';
import * as S from './store.js';
import { fmt, baseCents, expenseShares, balances, live } from './money.js';
import { CATS } from './cats.js';
import { parseCommand } from './parse.js';
import * as snd from './sound.js';
import { K, D, base, P, av, mobile, toast, hasModal, topModal, confirmBox } from './kit.js';
import { openLedger } from './ledger.js';
import { openAdd, openSettle, openRoulette, openMenu, buildSummary, logo } from './sheets.js';

const QUICK = ['👍', '😂', '🔥', '💸', '🙏'];

export function mountUI(root, world, api) {
  K.world = world;
  const ui = K.ui;

  // ------------------------------------------------------------ structure
  const tripName = h('button', { class: 'trip-name', onclick: openMenu });
  const crumb = h('div', { class: 'crumb' });
  const chip = h('button', { class: 'bal-chip', onclick: openSettle });
  const readout = h('div', { class: 'readout' });
  const tip = h('div', { class: 'tip' });
  const dock = h('div', { class: 'dock' });
  const badge = h('span', { class: 'badge' });
  const chatBtn = h('button', { class: 'fab chat', onclick: () => toggleChat(), 'aria-label': 'Open chat' }, h('span', {}, '💬'), badge);
  const addBtn = h('button', { class: 'fab add', onclick: () => openAdd(), 'aria-label': 'Add an expense' }, h('span', {}, '+'), h('em', {}, 'Drop a coin'));
  const ledgerBtn = h('button', { class: 'fab chat', onclick: openLedger, 'aria-label': 'Open the ledger', title: 'Ledger (L)' }, h('span', {}, '📒'));
  const fabs = h('div', { class: 'fabs' }, ledgerBtn, chatBtn, addBtn);
  const levels = ['route', 'place', 'receipt'].map((l, i) => h('button', { class: 'lvl', 'data-l': i, onclick: () => levelClick(i) }, h('i'), h('span', {}, l)));
  const gauge = h('div', { class: 'gauge' },
    h('button', { class: 'zb', onclick: () => world.zoomBy(1.6), 'aria-label': 'Zoom in' }, '+'),
    h('div', { class: 'track' }, [...levels].reverse()),
    h('button', { class: 'zb', onclick: () => world.zoomBy(1 / 1.6), 'aria-label': 'Zoom out' }, '−'),
    h('button', { class: 'zb fit', onclick: () => { closePanel(true); world.fitAll(); }, 'aria-label': 'Fit the whole trip', title: 'See the whole trip' }, '⌖'));
  const chatEl = h('aside', { class: 'slot chat-slot' });
  const expEl = h('aside', { class: 'slot exp-slot paper' });
  const hint = h('div', { class: 'hint' }, mobile() ? 'Pinch to dive in · tap a coin for its receipt' : 'Scroll to dive in · click a coin for its receipt · double-click a place to fly there');

  root.append(
    h('div', { class: 'ruler rx' }), h('div', { class: 'ruler ry' }),
    h('div', { class: 'tl' }, h('div', { class: 'brand', html: logo(30) }), h('div', {}, tripName, crumb)),
    chip, gauge, readout, dock, fabs, chatEl, expEl, tip, hint);
  setTimeout(() => hint.classList.add('out'), 9000);

  // ------------------------------------------------------------ layout insets for the map
  function applyInsets() {
    const open = ui.panel != null;
    root.classList.toggle('has-slot', open);
    if (mobile()) world.setInsets({ l: 0, r: 0, t: 70, b: open ? Math.round(innerHeight * 0.58) : 120 });
    else world.setInsets({ l: 70, r: open ? 440 : 0, t: 70, b: open ? 30 : 110 });
  }
  addEventListener('resize', applyInsets);

  // ------------------------------------------------------------ top bar / dock / chip
  function renderTop() {
    const d = D();
    tripName.replaceChildren(h('span', {}, d.trip.name), h('i', {}, '▾'));
    const parts = [h('button', { onclick: () => { closePanel(true); world.fitAll(); } }, 'Trip')];
    const stop = ui.stopId && d.stops.find((s) => s.id === ui.stopId);
    if (ui.level >= 1 && stop) parts.push(h('em', {}, '›'), h('button', { onclick: () => { closePanel(true); world.flyToStop(stop.id); } }, stop.name));
    const e = ui.expId && d.expenses.find((x) => x.id === ui.expId && !x.del);
    if (e) parts.push(h('em', {}, '›'), h('span', { class: 'cur' }, e.title));
    crumb.replaceChildren(...parts);
    levels.forEach((l, i) => l.classList.toggle('on', i === ui.level));
  }

  function renderChip() {
    const d = D(); const net = balances(d); const v = net[S.me()] || 0;
    const cls = Math.abs(v) < 2 ? 'even' : v > 0 ? 'pos' : 'neg';
    chip.className = 'bal-chip ' + cls;
    chip.replaceChildren(
      h('small', {}, cls === 'even' ? 'You’re' : v > 0 ? 'You’re owed' : 'You owe'),
      h('b', {}, cls === 'even' ? 'all square' : fmt(Math.abs(v), d.trip.base)),
      h('span', {}, 'settle up →'));
  }

  function renderDock() {
    const d = D(); const net = balances(d);
    const maxAbs = Math.max(1, ...Object.values(net).map(Math.abs));
    dock.replaceChildren(...d.people.map((p) => {
      const v = net[p.id] || 0; const C = 2 * Math.PI * 21;
      const on = ui.person === p.id;
      return h('button', { class: 'crew' + (on ? ' on' : '') + (p.id === S.me() ? ' me' : ''), style: { '--c': p.color }, title: `${p.name}: tap to spotlight`,
        onclick: () => { ui.person = on ? null : p.id; world.setFocusPerson(ui.person); snd.tick(); renderDock(); } },
        h('div', { class: 'ring', html: `<svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="21" class="bg"/><circle cx="25" cy="25" r="21" class="fg ${v >= 0 ? 'pos' : 'neg'}" stroke-dasharray="${C * Math.abs(v) / maxAbs} ${C}" transform="rotate(-90 25 25)"/></svg>` }, ),
        h('span', { class: 'ini' }, p.name[0].toUpperCase()),
        h('small', {}, p.name),
        h('em', { class: v >= 2 ? 'pos' : v <= -2 ? 'neg' : '' }, Math.abs(v) < 2 ? '·' : fmt(v, d.trip.base, { sign: true, short: Math.abs(v) >= 1e5 })));
    }));
  }

  function renderBadge() {
    const read = S.lastRead(); const me = S.me();
    const n = D().messages.filter((m) => m.ts > read && m.from !== me && m.kind !== 'sys').length;
    badge.textContent = n > 9 ? '9+' : n || '';
    badge.classList.toggle('on', n > 0 && ui.panel !== 'chat');
  }

  function levelClick(i) {
    if (i === 0) { closePanel(true); world.fitAll(); }
    else if (i === 1) { closePanel(true); const s = ui.stopId || world.nearestStop(); if (s) world.flyToStop(s); }
  }

  // ------------------------------------------------------------ panels
  function closePanel(silent) {
    const was = ui.panel, eid = ui.expId;
    if (!was) return;
    ui.panel = null; ui.expId = null;
    chatEl.classList.remove('open'); expEl.classList.remove('open');
    world.setSelected(null); applyInsets(); renderTop(); renderBadge();
    if (was === 'chat' && ui.level === 0) world.fitAll();
    if (was === 'expense' && !silent) { const e = D().expenses.find((x) => x.id === eid); if (e) world.flyToStop(e.stop); }
  }

  function openExpense(id) {
    if (!D().expenses.find((e) => e.id === id && !e.del)) return;
    if (ui.panel === 'chat') { chatEl.classList.remove('open'); }
    ui.panel = 'expense'; ui.expId = id;
    expEl.replaceChildren(buildExpense(id));
    requestAnimationFrame(() => expEl.classList.add('open'));
    applyInsets(); renderTop();
    snd.tick();
  }
  K.openExpense = openExpense;
  K.focusExpense = (id) => { if (mobile() && ui.panel === 'chat') closePanel(true); world.select(id); };

  function toggleChat(force) {
    const open = force ?? ui.panel !== 'chat';
    if (!open) return closePanel(true);
    if (ui.panel === 'expense') { expEl.classList.remove('open'); world.setSelected(null); ui.expId = null; }
    ui.panel = 'chat';
    chatEl.classList.add('open');
    S.markRead(); renderChat(true); renderBadge(); applyInsets(); renderTop();
    if (ui.level === 0) world.fitAll();
    if (!mobile()) setTimeout(() => chatIn.focus(), 300);
  }

  // ------------------------------------------------------------ expense receipt
  function buildExpense(id) {
    const detail = h('div', { class: 'detail' });
    const thread = h('div', { class: 'thread-list' });
    const input = h('input', { class: 'line', placeholder: 'Say something about this…', maxlength: 400,
      onkeydown: (e) => { if (e.key === 'Enter' && input.value.trim()) send(); } });
    const send = () => { S.addMessage({ text: input.value.trim(), expense: id }); input.value = ''; input.focus(); };
    const renderDetail = () => {
      const d = D(); const e = d.expenses.find((x) => x.id === id);
      if (!e || e.del) return closePanel();
      const sh = expenseShares(e); const b = d.trip.base; const total = baseCents(e);
      const rows = d.people.filter((p) => sh[p.id] != null && e.parts[p.id] > 0);
      const mx = Math.max(1, ...rows.map((p) => sh[p.id]));
      const stop = d.stops.find((s) => s.id === e.stop);
      detail.replaceChildren(
        h('div', { class: 'r-head' }, h('span', { class: 'tagc' }, CATS[e.cat]?.e, ' ', CATS[e.cat]?.n), h('span', { class: 'date' }, timeLabel(e.ts)),
          h('button', { class: 'x', onclick: () => closePanel(), 'aria-label': 'Close' }, '×')),
        h('h2', { class: 'r-title' }, e.title),
        h('div', { class: 'r-amt' }, fmt(total, b)),
        e.cur !== b ? h('div', { class: 'r-sub' }, `${fmt(Math.round(e.amt * 100), e.cur)} × ${+e.rate.toFixed(4)}`) : h('span'),
        h('div', { class: 'r-meta' },
          h('span', { class: 'who', style: { '--c': P(e.paidBy).color } }, av(P(e.paidBy), 'sm'), `${P(e.paidBy).name} paid`),
          h('span', { class: 'where' }, '📍 ', stop?.name || '—')),
        h('div', { class: 'r-sep' }),
        h('div', { class: 'r-cap' }, `Split ${rows.length} way${rows.length > 1 ? 's' : ''} · ${e.mode}`),
        h('div', { class: 'r-rows' }, rows.map((p) => h('div', { class: 'r-row', style: { '--c': p.color } },
          av(p, 'sm'), h('span', { class: 'n' }, p.name), h('span', { class: 'bar' }, h('i', { style: { width: (sh[p.id] / mx) * 100 + '%' } })), h('b', {}, fmt(sh[p.id], b))))),
        h('div', { class: 'r-act' },
          h('button', { class: 'btn ghost sm', onclick: () => openAdd({ edit: e }) }, 'Edit'),
          h('button', { class: 'btn ghost sm danger', onclick: async () => { if (await confirmBox('Remove this coin?', `“${e.title}” will disappear for everyone after the next sync.`, 'Remove', true)) { const stopId = e.stop; S.deleteExpense(id); snd.pop(); closePanel(true); world.flyToStop(stopId); } } }, 'Remove')));
    };
    const renderThread = () => {
      const msgs = D().messages.filter((m) => m.expense === id && m.kind === 'msg');
      thread.replaceChildren(...(msgs.length ? msgs.map((m) => {
        const p = P(m.from);
        return h('div', { class: 'tmsg', style: { '--c': p.color } }, av(p, 'sm'), h('div', {}, h('b', {}, p.name, h('time', {}, timeLabel(m.ts))), h('p', {}, m.text)));
      }) : [h('p', { class: 'empty' }, 'No comments yet. Ask who had the starter.')]));
    };
    const wrap = h('div', { class: 'receipt' }, detail, h('div', { class: 'r-sep' }), h('div', { class: 'r-cap' }, 'Thread'), thread,
      h('div', { class: 'compose small' }, input, h('button', { class: 'send', onclick: () => input.value.trim() && send(), 'aria-label': 'Send' }, '↑')));
    renderDetail(); renderThread();
    wrap._refresh = () => { if (ui.panel === 'expense' && ui.expId === id) { renderDetail(); renderThread(); } };
    return wrap;
  }

  // ------------------------------------------------------------ campfire chat
  const chatList = h('div', { class: 'chat-list' });
  const chatIn = h('input', { class: 'line', placeholder: 'Message, or /paid 84 dinner…', maxlength: 400, enterkeyhint: 'send', autocomplete: 'off',
    oninput: () => renderHints(),
    onkeydown: (e) => { if (e.key === 'Enter') sendChat(); } });
  const hints = h('div', { class: 'hints' });
  const renderHints = () => {
    const t = chatIn.value;
    const names = D().people.map((p) => p.name.split(' ')[0].toLowerCase());
    hints.classList.toggle('on', t.startsWith('/'));
    hints.replaceChildren(...[
      ['/paid 84 dinner', 'I paid, split with everyone'],
      [`/paid 30 taxi with ${names[1] || 'ana'}`, 'split with just them'],
      [`/paid 12 coffee by ${names[1] || 'ana'}`, 'someone else paid'],
      ['/calc 120/4', 'quick sum'], ['/next', 'who treats next'], ['/balance', 'post balances'], ['/settle', 'open the reckoning'],
    ].map(([c, l]) => h('button', { onclick: () => { chatIn.value = c + (c.includes(' ') ? '' : ' '); chatIn.focus(); renderHints(); } }, h('b', {}, c), h('span', {}, l))));
  };
  const chatHead = h('header', {}, h('div', {}, h('h2', {}, 'The Campfire'), h('p', { class: 'crewline' })), h('button', { class: 'x light', onclick: () => closePanel(true), 'aria-label': 'Close chat' }, '×'));
  const tools = h('div', { class: 'tools' },
    h('button', { onclick: () => openAdd() }, '＋ Expense'),
    h('button', { onclick: openRoulette }, '🎲 Who treats?'),
    h('button', { onclick: openSettle }, '⚖ Settle'));
  chatEl.append(chatHead, chatList, tools, hints, h('div', { class: 'compose' }, chatIn, h('button', { class: 'send', onclick: sendChat, 'aria-label': 'Send' }, '↑')));

  function sendChat() {
    const text = chatIn.value.trim();
    if (!text) return;
    const d = D();
    if (text.startsWith('/')) {
      const r = parseCommand(text, d, S.me(), ui.stopId || world.nearestStop() || d.stops[0].id);
      if (!r || r.error) return toast(r?.error || 'Unknown command.');
      if (r.type === 'expense') { const e = S.addExpense({ ...r.draft, rate: d.trip.rates[r.draft.cur] || 1 }); snd.plink(); toast(`Dropped ${fmt(baseCents(e), d.trip.base)} on the map.`, [{ label: 'Show', fn: () => K.focusExpense(e.id) }]); }
      else if (r.type === 'calc') S.addMessage({ kind: 'sys', from: null, text: '🧮 ' + r.text });
      else if (r.type === 'next') openRoulette();
      else if (r.type === 'settle') openSettle();
      else if (r.type === 'balance') {
        const net = balances(d);
        S.addMessage({ kind: 'sys', from: null, text: '⚖ ' + d.people.map((p) => `${p.name} ${fmt(net[p.id], d.trip.base, { sign: true })}`).join(' · ') });
      } else if (r.type === 'help') toast('Try /paid 84 dinner with ana · /calc 120/4 · /next · /balance · /settle', [], 7000);
    } else S.addMessage({ text });
    chatIn.value = ''; renderHints();
    S.markRead();
  }

  let pickerFor = null;
  function renderChat(forceBottom) {
    const d = D(); const me = S.me();
    chatHead.querySelector('.crewline').textContent = d.people.map((p) => p.name).join(' · ');
    const atBottom = forceBottom || chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 80;
    const out = [];
    let lastDay = '', prev = null;
    for (const m of d.messages) {
      const day = dayLabel(m.ts);
      if (day !== lastDay) { out.push(h('div', { class: 'day' }, h('span', {}, day))); lastDay = day; prev = null; }
      if (m.kind === 'sys') out.push(h('div', { class: 'm-sys' }, m.text));
      else if (m.kind === 'settle') out.push(h('div', { class: 'm-settle' }, av(P(m.from), 'sm'), h('span', {}, `${P(m.from).name} paid ${P(m.to).name} `), h('b', {}, fmt(m.cents, d.trip.base)), h('i', {}, '✓')));
      else if (m.kind === 'expense') {
        const e = d.expenses.find((x) => x.id === m.expense);
        if (!e || e.del) { prev = null; continue; }
        const n = Object.keys(e.parts).filter((k) => e.parts[k] > 0).length;
        out.push(h('button', { class: 'm-exp', style: { '--c': P(e.paidBy).color }, onclick: () => K.focusExpense(e.id) },
          h('span', { class: 'em' }, CATS[e.cat]?.e), h('span', { class: 'tx' }, h('b', {}, e.title), h('small', {}, `${P(e.paidBy).name} paid · split ${n} way${n > 1 ? 's' : ''}`)), h('span', { class: 'am' }, fmt(baseCents(e), d.trip.base)), h('i', {}, '→')));
        prev = null;
      } else {
        const mine = m.from === me; const p = P(m.from);
        const grouped = prev && prev.from === m.from && m.ts - prev.ts < 300000;
        const rx = Object.entries(m.reactions || {});
        out.push(h('div', { class: 'm' + (mine ? ' mine' : '') + (grouped ? ' grp' : ''), style: { '--c': p.color } },
          !mine && !grouped ? h('div', { class: 'who' }, av(p, 'xs'), p.name) : null,
          m.expense && d.expenses.find((x) => x.id === m.expense && !x.del) ? h('button', { class: 're', onclick: () => K.focusExpense(m.expense) }, '↪ ' + d.expenses.find((x) => x.id === m.expense).title) : null,
          h('div', { class: 'bub' }, h('span', {}, m.text), h('time', {}, timeLabel(m.ts)),
            h('button', { class: 'rx-add', onclick: (ev) => { ev.stopPropagation(); pickerFor = pickerFor === m.id ? null : m.id; renderChat(); }, 'aria-label': 'React' }, '☺')),
          pickerFor === m.id ? h('div', { class: 'picker' }, QUICK.map((q) => h('button', { onclick: () => { pickerFor = null; S.react(m.id, q); snd.tick(); } }, q))) : null,
          rx.length ? h('div', { class: 'rxs' }, rx.map(([em, ids]) => h('button', { class: ids.includes(me) ? 'on' : '', onclick: () => S.react(m.id, em) }, em, ' ', ids.length))) : null));
        prev = m; continue;
      }
      prev = null;
    }
    chatList.replaceChildren(...out);
    if (atBottom) chatList.scrollTop = chatList.scrollHeight;
  }

  // ------------------------------------------------------------ world callbacks
  api.onSelect = (id) => { if (id) openExpense(id); else closePanel(); };
  api.onDeselect = () => closePanel(true);
  api.onHover = (e, x, y) => {
    if (!e || mobile() || ui.panel === 'expense') { tip.classList.remove('on'); return; }
    const n = Object.keys(e.parts).filter((k) => e.parts[k] > 0).length;
    tip.replaceChildren(h('b', {}, CATS[e.cat]?.e + ' ' + e.title), h('span', {}, `${fmt(baseCents(e), base())} · ${P(e.paidBy).name} paid · ${n} way${n > 1 ? 's' : ''}`));
    tip.style.transform = `translate(${Math.min(x + 16, innerWidth - 250)}px, ${Math.min(y + 18, innerHeight - 70)}px)`;
    tip.classList.add('on');
  };
  api.onLevel = (level, stopId) => { ui.level = level; ui.stopId = stopId; renderTop(); };
  let lastRead = '';
  api.onCam = (c) => {
    const s = `${c.k.toFixed(2)}|${Math.round(c.x)}|${Math.round(c.y)}`;
    if (s === lastRead) return; lastRead = s;
    root.style.setProperty('--rx', `${(-c.x * c.k) % 60}px`);
    root.style.setProperty('--ry', `${(-c.y * c.k) % 60}px`);
    readout.textContent = `×${c.k.toFixed(2)}  ${Math.round(c.x)},${Math.round(c.y)}`;
  };

  // ------------------------------------------------------------ keyboard
  addEventListener('keydown', (e) => {
    if (hasModal()) { if (e.key === 'Escape') topModal().dismiss !== false && topModal().close(); return; }
    const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    if (e.key === 'Escape') {
      if (typing) return e.target.blur();
      if (ui.panel) closePanel(); else if (ui.level) world.fitAll();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey) return;
    if (e.key === '+' || e.key === '=') world.zoomBy(1.4);
    else if (e.key === '-') world.zoomBy(1 / 1.4);
    else if (e.key === '0') { closePanel(true); world.fitAll(); }
    else if (e.key === 'n' || e.key === 'a') { e.preventDefault(); openAdd(); }
    else if (e.key === 'c') toggleChat();
    else if (e.key === 'l') openLedger();
  });

  // ------------------------------------------------------------ data → UI
  S.subscribe(() => {
    if (!S.get()) return;
    world.relayout();
    renderTop(); renderChip(); renderDock(); renderBadge();
    if (ui.panel === 'chat') { S.markRead(); renderChat(); renderBadge(); }
    if (ui.panel === 'expense') expEl.firstChild?._refresh?.();
  });

  K.refresh = () => { world.relayout(); renderTop(); renderChip(); renderDock(); renderBadge(); applyInsets(); };
  K.closePanel = closePanel;
  applyInsets();
  K.refresh();
  world.fitAll();
  return { hide(v) { root.classList.toggle('veiled', v); } };
}
