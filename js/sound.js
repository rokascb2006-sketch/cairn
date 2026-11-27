// Tiny synthesized sound effects (no files). Off if the user mutes or the browser blocks audio.
let ctx = null;
let on = (() => { try { return localStorage.getItem('cairn.sound') !== '0'; } catch { return true; } })();
const ac = () => {
  try { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); } catch {}
  return ctx;
};
function tone(freq, t0, dur, type = 'sine', vol = 0.12) {
  const c = ac(); if (!c || !on) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + t0);
  g.gain.setValueAtTime(0.0001, c.currentTime + t0);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + t0); o.stop(c.currentTime + t0 + dur + 0.05);
}
export const isOn = () => on;
export function setOn(v) { on = v; try { localStorage.setItem('cairn.sound', v ? '1' : '0'); } catch {} }
export const plink = () => { tone(1318, 0, 0.5, 'sine', 0.1); tone(1975, 0.06, 0.6, 'sine', 0.06); tone(2637, 0.12, 0.7, 'triangle', 0.025); };
export const tick = () => tone(900, 0, 0.06, 'triangle', 0.05);
export const pop = () => { tone(440, 0, 0.12, 'sine', 0.1); tone(660, 0.05, 0.14, 'sine', 0.07); };
export const chime = () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.6, 'sine', 0.08)); };
export const stamp = () => { tone(110, 0, 0.18, 'square', 0.08); tone(70, 0.02, 0.22, 'sine', 0.14); };
