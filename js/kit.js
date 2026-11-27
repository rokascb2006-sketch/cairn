// Shared UI plumbing: late-bound app handles, avatars, modal stack, toasts.
import { h } from './util.js';
import * as S from './store.js';

export const K = { world: null, ui: { panel: null, expId: null, person: null, level: 0, stopId: null } };
export const D = () => S.view();
export const base = () => D().trip.base;
export const P = (id) => D().people.find((p) => p.id === id) || { id, name: '?', color: '#888' };
export const mobile = () => matchMedia('(max-width: 760px)').matches;

export const av = (p, cls = '') => h('span', { class: 'av ' + cls, style: { '--c': p.color } }, h('i', {}, (p.name[0] || '?').toUpperCase()));

const layers = () => document.getElementById('layers');
const stack = [];

export function openModal(node, { cls = '', dismiss = true, onclose } = {}) {
  const scrim = h('div', { class: 'scrim' });
  const box = h('div', { class: 'modal ' + cls }, node);
  scrim.append(box);
  const api = {
    el: box,
    close() {
      const i = stack.indexOf(api); if (i < 0) return;
      stack.splice(i, 1);
      scrim.classList.add('out');
      setTimeout(() => scrim.remove(), 220);
      onclose?.();
    },
    dismiss,
  };
  if (dismiss) scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) api.close(); });
  layers().append(scrim);
  requestAnimationFrame(() => scrim.classList.add('in'));
  stack.push(api);
  return api;
}
export const topModal = () => stack[stack.length - 1];
export const hasModal = () => stack.length > 0;

export function toast(msg, actions = [], ms = 4200) {
  const t = h('div', { class: 'toast' }, h('span', {}, msg),
    ...actions.map((a) => h('button', { onclick: () => { a.fn(); t.remove(); } }, a.label)));
  layers().append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

export function confirmBox(title, text, okLabel = 'Do it', danger = false) {
  return new Promise((res) => {
    let done = false;
    const fin = (v) => { if (done) return; done = true; m.close(); res(v); };
    const m = openModal(h('div', { class: 'confirm' },
      h('h3', {}, title), h('p', {}, text),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', onclick: () => fin(false) }, 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => fin(true) }, okLabel))),
      { cls: 'small', onclose: () => { if (!done) { done = true; res(false); } } });
  });
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).then(() => true, () => fallback());
  return Promise.resolve(fallback());
  function fallback() {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = text;
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove(); return ok;
  }
}
