// cas-slide.js - the slide to confirm: one bottom sheet with a track and a knob, used by Stuck and by every button that sends something. Server text goes in with textContent only.

import { slideFraction, slideDone } from './cas-stuck.js?v=cas107';

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * The sheet. `spec` is {title, quote, note, label, aria}: every one is plain text. Nothing is sent by showing it; only a full slide (or Enter / ArrowRight on the track) calls `onConfirm`, once.
 * Cancel and a tap on the scrim call `onCancel`. `wrap.slide(fraction)` is the same finish the knob uses.
 */
export function slideSheet(spec, onConfirm, onCancel) {
  const wrap = node('div', 'dk-sheetwrap');
  const scrim = node('div', 'dk-scrim');
  scrim.addEventListener('click', onCancel);
  const sheet = node('div', 'dk-sheet');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', spec.aria || spec.title);
  const label = spec.label || 'Slide to confirm';
  const track = node('div', 'dk-slide');
  track.setAttribute('role', 'slider');
  track.setAttribute('aria-label', label);
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '100');
  track.setAttribute('aria-valuenow', '0');
  track.tabIndex = 0;
  const knob = node('div', 'dk-knob', '→');
  track.append(knob, node('span', 'dk-slidelabel', label));
  let sent = false;
  let startX = null;
  const travel = () => Math.max(1, track.clientWidth - knob.clientWidth - 8);
  const place = f => { knob.style.transform = `translateX(${Math.round(f * travel())}px)`; track.setAttribute('aria-valuenow', String(Math.round(f * 100))); };
  const finish = fraction => {
    if (sent) return;
    if (slideDone(fraction)) { sent = true; place(1); onConfirm(); } else place(0);
  };
  knob.addEventListener('pointerdown', e => { startX = e.clientX; if (knob.setPointerCapture) knob.setPointerCapture(e.pointerId); e.preventDefault(); });
  knob.addEventListener('pointermove', e => { if (startX != null) place(slideFraction(e.clientX - startX, travel())); });
  knob.addEventListener('pointerup', e => { if (startX == null) return; const f = slideFraction(e.clientX - startX, travel()); startX = null; finish(f); });
  knob.addEventListener('pointercancel', () => { startX = null; place(0); });
  track.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); finish(1); } });
  const cancel = node('button', 'dk-link dk-sheetcancel', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onCancel(); });
  sheet.append(node('div', 'dk-grab'), node('h4', 'dk-sheeth', spec.title));
  if (spec.quote != null && spec.quote !== '') sheet.append(node('p', 'dk-sheetq', spec.quote));
  if (spec.note) sheet.append(node('p', 'dk-sheetnote', spec.note));
  sheet.append(track, cancel);
  wrap.append(scrim, sheet);
  wrap.slide = finish;
  return wrap;
}

/** Show the sheet and run `fn` only after the slide is done. A tap on the button that opened it sends nothing. */
export function confirmThen(spec, fn) {
  const sheet = slideSheet(spec, () => { sheet.remove(); fn(); }, () => sheet.remove());
  document.body.append(sheet);
  return sheet;
}
