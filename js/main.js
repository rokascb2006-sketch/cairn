import * as S from './store.js';
import { createWorld } from './world.js';
import { mountUI } from './ui.js';
import { showWelcome, applySync } from './sheets.js';
import { K, toast } from './kit.js';

const canvas = document.getElementById('world');
const hudRoot = document.getElementById('hud');
window.__cairn = { S, get world() { return world; } };
const cb = { getData: () => S.view() };
const world = createWorld(canvas, cb);
mountUI(hudRoot, world, cb);

// Without a saved trip the demo drifts behind the welcome card.
function boot() {
  if (!S.get()) {
    hudRoot.classList.add('veiled');
    world.setDrift(true);
    showWelcome((kind) => {
      hudRoot.classList.remove('veiled');
      world.setDrift(false);
      world.reset(); K.refresh();
      setTimeout(() => toast(kind === 'demo' ? 'Demo trip loaded. Dive in: scroll, pinch, click a coin.' : 'Trip created. Tap “Drop a coin” to log the first expense.'), 900);
    });
  }
}
K.onReset = (adopted) => {
  world.reset(); K.refresh();
  if (!adopted && !S.get()) { hudRoot.classList.add('veiled'); boot(); }
};

async function fromHash() {
  if (!location.hash.startsWith('#sync=')) return false;
  const code = location.hash;
  history.replaceState(null, '', location.pathname);
  try { await applySync(code); return true; } catch (e) { toast('That sync link didn’t work.'); return false; }
}

fromHash().then(() => { if (S.get()) K.refresh(); boot(); });
addEventListener('hashchange', fromHash);

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
