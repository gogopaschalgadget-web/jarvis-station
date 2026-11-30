// cas-slide.js - the slide to confirm: one bottom sheet with a track and a knob, used by Stuck and by every button that sends something. Server text goes in with textContent only.

import { slideFraction, slideDone } from './cas-stuck.js?v=cas107';

/** The words on every button that opens the slide. The slide label is "Slide to " plus the word on the button he tapped, built from this table, so the two can never differ. */
export const SLIDE_WORDS = {
  done: 'Done', stuck: 'Stuck', unstuck: 'Unstuck', notToday: 'Not today', backTomorrow: 'Back tomorrow', thisWeekend: 'This weekend', backOnDay: 'Back on this day',
  unhold: 'Unhold', release: 'Release', bringBack: 'Bring back', undo: 'Undo', undoAnswer: 'Undo answer', sendToCas: 'Send to Cas', addToOrders: 'Add to Orders',
  want: 'I want to work on this', approve: 'Approve', split: 'Split it smaller', schedule: 'Schedule', drop: 'Drop it',
};
/** "Slide to " plus a button's own word. A word that is not fixed (a choice, a blueprint button) is passed as text. */
export const slideTo = word => 'Slide to ' + word;
/** The two slide labels that are not "Slide to " plus the button word: the button keeps its own words. Stuck sends the card to Cas (the label live main shows); the want button's sentence would read badly after "Slide to". */
export const SLIDE_LABELS = { stuck: 'Slide to send to Cas', want: 'Slide to work on this' };
/** The slide a sheet shows after its send failed, for the controls that ask for it (spec.retryLabel): "try again" is not a button word, so it is not capitalised. */
export const SLIDE_RETRY = slideTo('try again');
export const slideLabel = key => SLIDE_LABELS[key] || slideTo(SLIDE_WORDS[key]);

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * The sheet. `spec` is {title, quote, note, label, aria, retryLabel}: every one is plain text. Nothing is sent by showing it; only a full slide (or Enter / ArrowRight on the track) calls `onConfirm`, once.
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
  const labelNode = node('span', 'dk-slidelabel', label);
  track.append(knob, labelNode);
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
  const failLine = node('p', 'dk-sheetfail');
  failLine.setAttribute('role', 'alert');
  failLine.hidden = true;
  sheet.append(failLine, track, cancel);
  wrap.append(scrim, sheet);
  wrap.slide = finish;
  /** A send that failed: the sheet stays open, says so, and the slide is ready again. */
  wrap.fail = text => {
    sent = false;
    place(0);
    failLine.textContent = text || 'Not saved. Try again.';
    failLine.hidden = false;
    if (spec.retryLabel) { labelNode.textContent = spec.retryLabel; track.setAttribute('aria-label', spec.retryLabel); }   // the slide ready again says what it will do
  };
  return wrap;
}

let _current = null;
/** The send that a slide started has been taken by the server: the sheet goes. Does nothing when no slide is waiting. */
export function sheetDone() { const c = _current; _current = null; if (c) c.close(); }
/** The send that a slide started failed: the sheet stays open and shows why. Does nothing when no slide is waiting. */
export function sheetFail(text) { const c = _current; _current = null; if (c) c.fail(text); }

/**
 * Show the sheet and run `fn` only after the slide is done. A tap on the button that opened it sends nothing.
 * If `fn` gives back a promise, the sheet stays until it settles: a result of `false` (or a throw) leaves the sheet open with "Not saved. Try again." and the slide ready again.
 * `fn` may also call sheetDone() or sheetFail(text) itself, as soon as the server has answered.
 */
export function confirmThen(spec, fn) {
  const sheet = slideSheet(spec, () => {
    const ctl = { over: false,
      close() { if (this.over) return; this.over = true; if (_current === this) _current = null; sheet.remove(); },
      fail(text) { if (this.over) return; this.over = true; if (_current === this) _current = null; sheet.fail(text); } };
    _current = ctl;
    let r;
    try { r = fn(); } catch { ctl.fail(); return; }
    if (r && typeof r.then === 'function') r.then(v => (v === false ? ctl.fail() : ctl.close()), () => ctl.fail());
    else if (r === false) ctl.fail();
    else ctl.close();
  }, () => sheet.remove());
  document.body.append(sheet);
  return sheet;
}
