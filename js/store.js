import { uid, PALETTE } from './util.js';
import { defaultRates, mergeTrips, live } from './money.js';
import { makeDemo } from './seed.js';

const KEY = 'cairn.v1';
const subs = new Set();
let data = load();
let saveTimer = 0;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { data ? localStorage.setItem(KEY, JSON.stringify(data)) : localStorage.removeItem(KEY); } catch {}
  }, 60);
}
function emit() { subs.forEach((f) => f(data)); }
function commit() { save(); emit(); }

export const get = () => data;
export const demo = (() => { let d; return () => (d ||= makeDemo()); })();
export const view = () => data || demo();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

// Other tabs / windows editing the same trip.
addEventListener('storage', (e) => {
  if (e.key === KEY) { data = load(); emit(); }
});

// ---- per-device settings (never shared) ----
const lk = (k) => `cairn.${k}.${data?.trip?.id || 'none'}`;
export function me() {
  if (!data) return null;
  const id = localStorage.getItem(lk('me'));
  return data.people.find((p) => p.id === id)?.id || data.people[0]?.id;
}
export function setMe(id) { try { localStorage.setItem(lk('me'), id); } catch {} emit(); }
export function hasChosenMe() { return !!localStorage.getItem(lk('me')); }
export function lastRead() { return +localStorage.getItem(lk('read')) || 0; }
export function markRead() { try { localStorage.setItem(lk('read'), String(Date.now())); } catch {} }

// ---- trips ----
export function createTrip({ name, base, names, meIndex = 0, firstStop = '' }) {
  const people = names.map((n, i) => ({ id: uid('p'), name: n.trim(), color: PALETTE[i % PALETTE.length] }));
  data = {
    trip: { id: uid('t'), name: name.trim() || 'Our trip', base, rates: defaultRates(base), created: Date.now() },
    people,
    stops: [{ id: uid('s'), name: firstStop.trim() || 'Start', order: 0 }],
    expenses: [], settlements: [],
    messages: [{ id: uid('m'), kind: 'sys', from: null, text: `Trip “${name.trim() || 'Our trip'}” started. Drop a coin to log the first expense.`, ts: Date.now() }],
  };
  try { localStorage.setItem(lk('me'), people[meIndex].id); } catch {}
  commit();
}
export function loadDemo() {
  data = makeDemo();
  try { localStorage.setItem(lk('me'), data.people[0].id); } catch {}
  commit();
}
export function resetAll() { data = null; commit(); }
export function adopt(incoming) { data = incoming; commit(); }
export function mergeIn(incoming) {
  const m = mergeTrips(data, incoming);
  if (!m) return false;
  data = m; commit(); return true;
}
export function renameTrip(name) { data.trip.name = name; commit(); }
export function addPerson(name) {
  const p = { id: uid('p'), name: name.trim(), color: PALETTE[data.people.length % PALETTE.length] };
  data.people.push(p);
  sys(`${p.name} joined the trip.`);
  return p;
}
export function setRate(cur, v) { data.trip.rates[cur] = v; commit(); }

// ---- stops ----
export function addStop(name) {
  const order = Math.max(-1, ...data.stops.map((s) => s.order)) + 1;
  const s = { id: uid('s'), name: name.trim(), order };
  data.stops.push(s); commit();
  return s;
}
export function renameStop(id, name) { data.stops.find((s) => s.id === id).name = name; commit(); }

// ---- expenses ----
export function addExpense(x) {
  const now = Date.now();
  const e = { id: uid('e'), ts: now, upd: now, by: me(), rate: data.trip.rates[x.cur] || 1, ...x };
  data.expenses.push(e);
  data.messages.push({ id: uid('m'), kind: 'expense', from: e.paidBy, expense: e.id, ts: now, reactions: {} });
  commit();
  return e;
}
export function updateExpense(id, patch) {
  const e = data.expenses.find((x) => x.id === id);
  Object.assign(e, patch, { upd: Date.now() });
  commit();
}
export function deleteExpense(id) {
  const e = data.expenses.find((x) => x.id === id);
  e.del = true; e.upd = Date.now();
  commit();
}

// ---- chat ----
export function addMessage({ text, expense = null, kind = 'msg', from }) {
  const m = { id: uid('m'), kind, from: from === undefined ? me() : from, text, expense, ts: Date.now(), reactions: {} };
  data.messages.push(m); commit();
  return m;
}
export const sys = (text) => addMessage({ text, kind: 'sys', from: null });
export function react(msgId, emoji) {
  const m = data.messages.find((x) => x.id === msgId);
  if (!m) return;
  m.reactions ||= {};
  const list = (m.reactions[emoji] ||= []);
  const i = list.indexOf(me());
  if (i >= 0) list.splice(i, 1); else list.push(me());
  if (!list.length) delete m.reactions[emoji];
  m.upd = Date.now();
  commit();
}

// ---- settlements ----
export function settle(from, to, cents) {
  const s = { id: uid('s'), from, to, cents, ts: Date.now(), upd: Date.now() };
  data.settlements.push(s);
  data.messages.push({ id: uid('m'), kind: 'settle', from, to, cents, ts: s.ts, reactions: {} });
  commit();
  return s;
}

export const person = (id) => data?.people.find((p) => p.id === id) || view().people.find((p) => p.id === id);
export const stops = () => [...view().stops].sort((a, b) => a.order - b.order);
export const expenses = () => live(view().expenses);
