// cas-desk.js - the Desk tab: every open card is a mission. Server text goes in with textContent only.

import { renderBulletin, initOrders, loadOrders, addRow, loadDashboard, renderOrders, renderDashboard, dashLoops, ordersPill, typingInOrders } from './cas-orders.js?v=cas130';
import { syncLook } from './cas-themes.js?v=cas111';
import { barAnimates } from './cas-reveal-logic.js?v=cas117';
import { initReveal, scheduleReveal, cancelReveal, pollReveals, revealWaiting } from './cas-reveal.js?v=cas117';
import { normalizeStuckMeta, stuckStatus, clockNow, ageSeconds, heldLine, heldRepeated, slideFraction, slideDone, normalizeRepairXp, repairChip, STUCK_MAX, countLine, countNear, oneLine, UNSTUCK_NOTE, SEND_NOTE } from './cas-stuck.js?v=cas107';
import { normalizeEffort, effortTag, earnedTag, ruleOf, previewOf, promiseTag, pictureLine, whyLine, doneTapLine, lowerPreview, raisePreview } from './cas-effort.js?v=cas130';
import { makeTickSync, TICK_TIMEOUT_MS, serverTicks } from './cas-ticks.js?v=cas129';
import { makePlaceStore, restoreTargetOf, wantsDeskOf } from './cas-place.js?v=cas124';
import { initCreature, loadCreature, tileNode, denNode, creatureShown, cheer, setRule } from './cas-creature.js?v=cas123';
import { normalizeProgress, xpLine, rankUpOf, plateFor, nextPlate, makeRankMemory } from './cas-progress.js?v=cas104';
import { showRankUp } from './cas-rankup.js?v=cas104';
import { initGallery, invalidateGallery } from './cas-gallery.js?v=cas117';
import { stillFor, startPicture, watchMachines, machineName } from './cas-machines.js?v=cas104';
import { tileArt, PLACES, ROWS, BENCH, tileBuckets, loopsFor, lampFor, tileAfterJump, viewFor } from './cas-places.js?v=cas104';
import { slideSheet, confirmThen, SLIDE_WORDS, slideLabel, slideTo, sheetDone, sheetFail, SLIDE_RETRY } from './cas-slide.js?v=cas130';
import { makeArranger } from './cas-arrange.js?v=cas128';
import { openIds, returnDay, LANDING_SUB, DESK_SUBS, unseenLinks, SHOWN, rankItems, itemsById, orderedIds, moveTo, stepBy, dropIndex, pinnedAfterMove, stepParts, stepDetail, termMap, textParts, plainItem, undoneLine, undoResultLine, xpStays, doneNoteText, ORCHESTRATOR_NOTE, cleanSources, holdUntil, holdDates, serverDay, heldCards, dayWords, HOLD_REASONS, isHttps, linkHost, linkAction, deskRows, casMessage } from './cas-desk-logic.js?v=cas130';
import { normalizeBlueprints, blueprintView, ideasForPlace, dependsTitles, STATE_WORDS, makeWanter, makeAskLog, askedLine, OPEN_STATES, ideaArt, drawerPlan } from './cas-blueprints.js?v=cas97';

export { rankItems, actions, stuckSheet, whyInput, stepsList, kidCard };

const FRESH_MS = 60_000;
const OLD_FEED_S = 6 * 3600;
const DAY_S = 24 * 3600;
const TICK_MS = 30_000;
const TIMEOUT_MS = 15_000;
const TOAST_MS = 8_000;
const RERANK_S = 120;
const KIND = { decide: 'Decide', confirm: 'Confirm', review: 'Review', 'do-by-hand': 'Do by hand', update: 'Update' };
const SAY = { 0: 'Could not reach the server. Nothing was changed.', 429: 'Too many changes in a minute. Wait a moment.', 409: 'The list changed. It is reloaded.' };

let _o = { apiBase: '', getToken: () => '', openTab: () => {}, openThread: () => {}, openCas: () => {}, send: null };
let _panel = null;
let _state = 'idle';
let _data = null;
let _loadedAt = 0;
let _inflight = false;
let _doneOpen = false;
let _answeredOpen = false;
let _moreOpen = false;
let _lookBase = 0;
let _refreshFailed = false;
let _toast = null;
let _toastTimer = 0;
let _rerankTimer = 0;
let _openInit = false;
let _tick = 0;
let _loadSeq = 0;   // moves on each time a Desk read replaces the data: a tick or untick answer that lands after one must not move numbers that read already holds
const _stale = new WeakSet();   // tick and untick answers that may hold old numbers (a Desk read landed, or was still on its way, when they came); kept here so the server's own answer object is never written to
const _paidBefore = new Set();   // card ids whose undo said the card had paid XP: a second Done on them pays nothing more
let _stopMachines = () => {};
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('station-look', () => { try { if (_panel) draw(); } catch { /* the next draw fixes it */ } });
export function forgetRank() { _rankMemory.forget(); }
const _rankMemory = makeRankMemory((() => { try { return localStorage; } catch { return null; } })());
const _open = new Set();
const _place = makePlaceStore((() => { try { return localStorage; } catch { return null; } })());
const _start = _place.get();   // where he was when the app started, read before anything writes a new place over it
let _placeDone = false;
let _placeScroll = null;
/** For app.js: did he leave the Desk with a card open (so a start goes back there), remember which tab he is on, and forget it all on sign-out. */
export const deskPlaceWanted = () => { try { return wantsDeskOf(_start); } catch { return false; } };
export const rememberTab = tab => { try { _place.setTab(tab); } catch { /* no memory is fine */ } };
export const forgetPlace = () => { _paidBefore.clear(); try { localStorage.removeItem('desk-tick-paid'); } catch { /* nothing to forget */ } try { _place.forget(); } catch { /* nothing to forget */ } try { _sync.forget(); } catch { /* nothing to forget */ } };
/** One tick to the server's step route, with a time limit so a slow or dead network never holds anything. Never throws. */
async function sendTick(body) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { try { if (ctl) ctl.abort(); } catch { /* already over */ } }, TICK_TIMEOUT_MS);
  const seq0 = _loadSeq;
  try {
    const tok = _o.getToken();
    if (!tok) return { ok: false, status: 0, json: {} };
    const res = await fetch(`${_o.apiBase}/api/station/desk/step`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    const json = await res.json().catch(() => ({}));
    if ((_loadSeq !== seq0 || _inflight) && json && typeof json === 'object' && !Array.isArray(json)) _stale.add(json);   // a Desk read landed meanwhile, or is still on its way and may have started before the server took this
    return { ok: res.ok, status: res.status, json };
  } catch { return { ok: false, status: 0, json: {} }; } finally { clearTimeout(timer); }
}
/** What the ticked steps of a card have paid, kept on the phone by card id (whole numbers only) so the tag can say "left" after a reload. */
const PAID_KEY = 'desk-tick-paid';
const PAID_MAX = 60;
const paidRead = () => {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(PAID_KEY) || '{}');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) for (const k of Object.keys(raw).slice(0, PAID_MAX)) if (/^[A-Za-z0-9_.:-]{1,80}$/.test(k) && Number.isInteger(raw[k]) && raw[k] > 0 && raw[k] <= 1000) out[k] = raw[k];
  } catch { /* unreadable: nothing remembered */ }
  return out;
};
const paidWrite = o => { try { if (Object.keys(o).length) localStorage.setItem(PAID_KEY, JSON.stringify(o)); else localStorage.removeItem(PAID_KEY); } catch { /* no memory is fine */ } };
function paidAdd(id, n) { const o = paidRead(); o[id] = Math.min(1000, (o[id] || 0) + n); const keys = Object.keys(o); if (keys.length > PAID_MAX) delete o[keys[0]]; paidWrite(o); }
function paidSub(id, n) { const o = paidRead(); if (id in o) { if (o[id] > n) o[id] -= n; else delete o[id]; paidWrite(o); } }
function paidClear(id) { const o = paidRead(); if (id in o) { delete o[id]; paidWrite(o); } }
/** The card's promise with what its ticked steps have paid, when it is known and the promise is not for a choice card. */
const promiseOf = id => { const p = previewOf(_data, id); const n = p && !p.byChoice ? paidRead()[id] : 0; return n ? { ...p, paid: n } : p; };

/** One short line under a step: what the server did with his tick. Plain fixed words and whole numbers only, set as text. */
const _tickNotes = new Map();
const _savedLine = new Map();   // "id|step" -> "Saved. +10 XP." for a tick the server took in this load
const _unsent = new Set();      // "id|step": a send round ended and the tick is still only on this phone
const UNSENT = 'Not sent yet';
/** After a send round: a tick still waiting to go reads "Not sent yet" and stays so until it is saved; the ones that went do not. */
function markUnsent(ids) {
  let changed = false;
  for (const id of ids) {
    const waiting = new Set([..._sync.queued(id), ..._sync.queuedOff(id)]);
    for (const n of waiting) { const k = id + '|' + n; if (!_unsent.has(k)) { _unsent.add(k); changed = true; } }
    for (const k of [..._unsent]) if (k.startsWith(id + '|') && !waiting.has(Number(k.slice(id.length + 1)))) { _unsent.delete(k); changed = true; }
  }
  if (changed) drawQuiet();
}
/** The line under a step that does not go away by itself: Not sent yet while it waits, Saved once the server has it. A short note (a refusal, a rank-up) shows over it for a few seconds. */
function tickLine(cardId, i) {
  const key = cardId + '|' + i;
  const note = _tickNotes.get(key);
  if (note) return { text: note, cls: 'dk-tickline' };
  if ((_sync.queued(cardId).has(i) || _sync.queuedOff(cardId).has(i)) && _unsent.has(key)) return { text: UNSENT, cls: 'dk-tickline unsent' };
  if (_lasting.has(key)) return { text: _lasting.get(key), cls: 'dk-tickline' };
  if (_sync.held(cardId, i)) return { text: _savedLine.get(key) || 'Saved.', cls: 'dk-tickline' };
  return null;
}
const TICK_KEPT = { air: 'Saving now. Done counts every step.', waiting: 'Not sent yet. It sends when the signal is back.' };
const OLD_UNTICK = 'Saved. This cannot be unticked yet.';
const SERVER_HAS = 'The server has this step ticked.';
const _lasting = new Map();   // "id|step" -> a line that stays until he taps that step again (an older server cannot untick)
const TICK_NOTE_MS = 6000;
function tickNote(id, index, text) {
  const key = id + '|' + index;
  _tickNotes.set(key, text);
  drawQuiet();
  setTimeout(() => { if (_tickNotes.get(key) === text) { _tickNotes.delete(key); drawQuiet(); } }, TICK_NOTE_MS);
}
/** The server took a tick: say what it paid, and move the card's tag and the progress numbers by that much now; a rank-up loads the Desk quietly so the rank line is the server's own. */
function tickPaid(id, index, json) {
  const gained = json && Number.isInteger(json.xp_gained) && json.xp_gained > 0 ? json.xp_gained : 0;
  const up = rankUpOf(json);
  const card = _data && _data.feed && Array.isArray(_data.feed.items) ? _data.feed.items.find(i => i && String(i.id) === String(id) && i.status === 'open') : null;
  const stale = !!(json && typeof json === 'object' && _stale.has(json));   // a Desk read landed while this answer was on its way: it may already hold this payment, so the phone changes no number and asks again
  if (gained && _data && card && !stale) {   // a card Done has already closed was counted by Done's own reload
    const pv = _data.xp_preview && _data.xp_preview[id];
    const choiceCard = (Array.isArray(card.choices) && card.choices.length > 0) || !!(pv && pv.answered_by_choice);   // the server's number for a choice card already counts the steps ticked: it does not move when a step pays
    if (lowerPreview(pv, choiceCard, gained)) paidAdd(id, gained);
    const pr = _data.progress;
    if (pr && typeof pr.xp === 'number') pr.xp += gained;
    if (pr && pr.today && typeof pr.today.xp === 'number') pr.today.xp += gained;
  }
  const key = id + '|' + index;
  const saved = ['Saved.', gained ? '+' + gained + ' XP.' : ''].filter(Boolean).join(' ');
  _savedLine.set(key, saved);
  _unsent.delete(key);
  _tickNotes.delete(key);   // a note about waiting or sending is out of date now
  if (up) { tickNote(id, index, saved + ' Rank up: ' + up.name + '.'); load(true); } else { drawQuiet(); if (gained && stale) load(true); }
}
/** The server took XP back with an untick: lower the numbers that count it by exactly that much, once, and never below zero. */
function xpTakenBack(id, back, json) {
  if (!_data) return;
  if (json && typeof json === 'object' && _stale.has(json)) { load(true); return; }   // a read landed meanwhile: it may already hold the refund, so nothing moves twice
  const card = _data.feed && Array.isArray(_data.feed.items) ? _data.feed.items.find(i => i && String(i.id) === String(id) && i.status === 'open') : null;
  if (card) {
    const pv = _data.xp_preview && _data.xp_preview[id];
    const choiceCard = (Array.isArray(card.choices) && card.choices.length > 0) || !!(pv && pv.answered_by_choice);
    if (raisePreview(pv, choiceCard, back)) paidSub(id, back);
  }
  const pr = _data.progress;
  if (pr && typeof pr.xp === 'number') pr.xp = Math.max(0, pr.xp - back);
  if (pr && pr.today && typeof pr.today.xp === 'number') pr.today.xp = Math.max(0, pr.today.xp - back);
}
/** The words for a server refusal: its own plain sentence with a capital and a full stop. */
const refusalWords = detail => {
  const t = typeof detail === 'string' ? detail.trim().replace(/\.+$/, '').slice(0, 160) : '';
  return t ? t.replace(/^./, c => c.toUpperCase()) + '.' : 'Not saved. Try again.';
};
/** Make the phone's ticks for a card match what the server just said it holds (the `steps_done` of its answer); ticks still waiting to be sent stay. */
function followServer(id, json) {
  if (!json || !Array.isArray(json.steps_done)) return;
  const have = _place.ticked(id);
  const waiting = _sync.queued(id);
  [...have].forEach(n => { if (!_sync.held(id, n) && !waiting.has(n)) _place.setTick(id, n, false); });
  json.steps_done.forEach(n => { if (Number.isInteger(n) && !have.has(n) && !_sync.queuedOff(id).has(n)) _place.setTick(id, n, true); });
}
/** The server answered an untick. Done: the box is empty and the step shows the server's own line; when the answer says XP was taken back (`xp_refunded`) the XP numbers on screen drop by that much, and an answer without it (an older server) moves none. Old server: it stays ticked and says so. Refused: the server's words, and the box goes back to what the server holds. */
function tickOff(id, index, out) {
  const key = id + '|' + index;
  _unsent.delete(key); _tickNotes.delete(key); _lasting.delete(key);
  if (out.kind === 'done') {
    _savedLine.delete(key);
    _place.setTick(id, index, false);
    followServer(id, out.json);
    const back = out.json && Number.isInteger(out.json.xp_refunded) && out.json.xp_refunded > 0 && out.json.xp_refunded <= 1000 ? out.json.xp_refunded : 0;
    if (back) xpTakenBack(id, back, out.json);
    const line = out.json && typeof out.json.line === 'string' ? out.json.line.trim().slice(0, 160) : '';
    tickNote(id, index, line || 'Unticked.');
    return;
  }
  if (out.kind === 'old') { _place.setTick(id, index, true); _lasting.set(key, OLD_UNTICK); drawQuiet(); return; }
  _place.setTick(id, index, out.ticked);
  tickNote(id, index, refusalWords(out.detail));
}
const _sync = makeTickSync((() => { try { return localStorage; } catch { return null; } })(), sendTick, tickPaid, tickOff);
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('online', () => { try { _sync.retryAll().then(() => markUnsent(_sync.queuedCards().concat([..._unsent].map(k => k.slice(0, k.lastIndexOf('|')))))).catch(() => {}); } catch { /* the next load tries again */ } });
const _effOpen = new Set();
let _den = false;
const _whys = new Map();
const _need = new Set();
const _busy = new Set();
const _sentKids = new Set();
let _onData = () => {};
let _sub = LANDING_SUB;
const _arr = makeArranger({ storage: (() => { try { return window.localStorage; } catch { return null; } })(), doc: typeof document === 'undefined' ? undefined : document, onChange: () => { if (_panel) draw(); }, known: ['creature', 'rank', 'numbers', 'report:Production', 'report:Operation', 'report:Analytics', 'report:Learning'] });
const SUBS = DESK_SUBS;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function button(cls, text, fn) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(e); });
  return b;
}

export function doneList(data) {
  const log = data && data.done_log;
  if (Array.isArray(log)) return log.map(d => ({ title: d.title, project: d.project, note: [d.date, d.answer ? shorten(d.answer, 110) : ''].filter(Boolean).join(' · '), seen: d.first_seen || 0, earned: earnedTag(d), tap: doneTapLine(d, stepCount(data, d.card_id)), ...undoFacts(d) }));
  const feed = data && data.feed;
  const out = ((feed && feed.done_since_last_look) || []).map(d => ({ title: d.title, project: d.project, note: '', seen: 0, earned: earnedTag(d), tap: doneTapLine(d) }));
  ((feed && feed.items) || []).filter(i => i.status !== 'open').forEach(i => {
    out.push({ title: i.title, project: i.project, note: i.status === 'done' ? 'Done' : 'Answered' + (i.answer ? ': ' + shorten(i.answer, 110) : ''), seen: 0 });
  });
  return out;
}

/** How many steps a card has, while the feed still holds it; null when the phone no longer knows. */
function stepCount(data, id) {
  const items = data && data.feed && Array.isArray(data.feed.items) ? data.feed.items : [];
  const hit = typeof id === 'string' && id ? items.find(i => i && i.id === id) : null;
  return hit && Array.isArray(hit.steps) ? hit.steps.length : null;
}

/** What a done-log line knows about its card, from the server: the card id, the tap that answered it, whether that tap can be undone, and when it was. Anything else reads as nothing. */
function undoFacts(d) {
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const ev = d && d.answer_event && typeof d.answer_event === 'object' ? d.answer_event : null;
  return {
    id: typeof d.card_id === 'string' && d.card_id ? d.card_id : null,
    undoable: d.undoable === true && !!(typeof d.card_id === 'string' && d.card_id),
    undoneAt: d.undone && typeof d.undone === 'object' ? num(d.undone.at) : null,
    xpEarned: Number.isInteger(d.xp_earned) && d.xp_earned > 0,
    answerWords: ev ? (ev.kind === 'done' ? 'Done' : String(ev.choice || 'Answered')) : '',
    answerWhy: ev && typeof ev.why === 'string' ? ev.why : '',
    fromOrchestrator: d.source === 'orchestrator' && !ev,
  };
}

function lastLook() { try { return Number(localStorage.getItem('desk-last-look')) || 0; } catch { return 0; } }
function setLastLook(t) { try { localStorage.setItem('desk-last-look', String(t)); } catch { /* no storage: no memory */ } }
function shorten(text, max) { return text.length > max ? text.slice(0, max - 1).trimEnd() + '...' : text; }
function words(id) { return String(id || '').replace(/-/g, ' '); }
const field = (name, fallback) => (_data && _data[name]) || fallback;

function age(data) {
  const raw = ageSeconds(data, _loadedAt, Date.now());
  if (raw == null) return { text: 'age unknown', old: false, day: false };
  const s = Math.max(0, Math.round(raw));
  const text = s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 172800 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago';
  return { text, old: s > OLD_FEED_S, day: s > DAY_S };
}
function srcText() { return 'Source: orchestrator feed, sent ' + age(_data).text; }
function oldText(a) { return a.day ? 'This list is over a day old. The PC has not sent a newer one, so it may be out of date.' : 'This list is old. The PC has not sent a newer one.'; }

function tickAges() {
  if (!_panel || _state !== 'ready' || !_data) return;
  const a = age(_data);
  _panel.querySelectorAll('.dk-src').forEach(n => { n.textContent = srcText(); });
  const warn = _panel.querySelector('.dk-old');
  if (warn) { warn.hidden = !a.old; warn.textContent = oldText(a); }
}
function startTick() {
  if (_tick) return;
  _tick = setInterval(() => { if (!document.hidden && _panel && _panel.classList.contains('visible')) tickAges(); }, TICK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tickAges(); });
}


async function post(path, body) {
  try {
    const res = await fetch(`${_o.apiBase}/api/station/desk${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + _o.getToken() }, body: JSON.stringify(body || {}),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json };
  } catch { return { ok: false, status: 0, json: {} }; }
}

function say(text, undo) {
  clearTimeout(_toastTimer);
  _toast = { text, undo };
  drawQuiet();
  _toastTimer = setTimeout(() => { _toast = null; const n = _panel && _panel.querySelector('.dk-toast'); if (n) n.remove(); }, TOAST_MS);
}

/** The plain line for a send the server refused or could not take; the same words go on the toast and on a slide sheet that is still open. */
const failWords = res => SAY[res.status] || (typeof res.json.detail === 'string' && res.status === 422 ? res.json.detail.replace(/^./, c => c.toUpperCase()) + '.' : 'Not saved. Try again.');

async function answer(id, kind, extra = {}) {
  if (_busy.has(id)) return false;
  _busy.add(id);
  const wasPaid = _paidBefore.has(id) || !!(_data && Array.isArray(_data.done_log) && _data.done_log.some(d => d && d.card_id === id && Number.isInteger(d.xp_earned) && d.xp_earned > 0));   // read before the answer reloads the Desk
  if (kind === 'done') { try { await _sync.settle(id); } catch { /* waiting ticks never block Done */ } }
  const res = await post('/answer', { id, kind, ...extra });
  _busy.delete(id);
  if (!res.ok) {
    const why = failWords(res);
    say(why);
    sheetFail(why);   // a slide that sent this stays open and says so, ready to slide again
    if (res.status === 422 || res.status === 409) load(true);
    return false;
  }
  sheetDone();
  _whys.delete(id);
  _need.delete(id);
  if (kind === 'done' || kind === 'choice') { _place.clearCard(id); _sync.clearCard(id); }
  if (kind === 'done' || kind === 'choice' || kind === 'undo') paidClear(id);   // the card is finished: its ticks and its place are forgotten
  const undoable = kind === 'choice' || kind === 'done' || kind === 'notnow';
  const xp = kind === 'done' || kind === 'choice' ? xpLine(res.json) : '';
  const up = rankUpOf(res.json);
  if (kind === 'done') scheduleReveal(id); else if (kind === 'undo') cancelReveal(id);
  const paidNow = Number.isInteger(res.json.xp_gained) && res.json.xp_gained > 0;   // the server's own number: nothing gained means nothing to celebrate
  if (kind === 'undo' && res.json.xp_paid === true) _paidBefore.add(id);
  if ((kind === 'done' || kind === 'choice') && paidNow) { try { cheer(res.json.xp_gained); loadCreature(true).then(() => { if (_panel) drawQuiet(); }); } catch { /* a nicety */ } }
  say(kind === 'undo' ? undoResultLine(res.json) : (kind === 'done' || kind === 'choice') && !paidNow ? nothingPaidLine(wasPaid, res.json.line, up) : [res.json.line || 'Saved.', xp, up ? 'Rank up: ' + up.name + '.' : ''].filter(Boolean).join(' '), undoable ? () => answer(id, 'undo') : null);
  await load(true);
  return true;
}

/** The line for a Done or a choice that gained no XP: no celebration. It is the server's own line (plain "Saved." when it sent none); the sentence about nothing more being paid is added only when the phone knows the card paid before (its undo said so, or its Done log row shows XP earned). */
export const nothingPaidLine = (wasPaid, serverLine, up) => {
  const line = typeof serverLine === 'string' ? serverLine.trim().slice(0, 160) : '';
  return [line || 'Saved.', wasPaid ? 'Nothing more was paid, this card already paid.' : '', up && up.name ? 'Rank up: ' + up.name + '.' : ''].filter(Boolean).join(' ');
};
const ask = (title, quote, note, label, retryLabel) => ({ title, quote, note, label, ...(retryLabel ? { retryLabel } : {}) });
/** What the Undo sheet says about the card afterwards: a Done answer comes back as not done, a choice comes back with no answer. The XP sentence is there only when the row or answer shows XP was earned. */
export function undoNote(said, paid) {
  return (said === 'Done' ? 'The card goes back on your list as not done.' : 'The card goes back on your list with no answer.') + (paid === true ? ' ' + xpStays(said) : '');
}
/** Take an answer back, from the Answered fold, a Done log line or the old card: always this slide, with these words; then the card is back in the list, opened. */
function undoWithSlide(id, title, said, label = slideLabel('undo'), paid = false) {
  confirmThen(ask('Take this answer back?', (title || words(id)) + (said ? ': ' + said : ''), undoNote(said, paid), label),
    async () => { if (await answer(id, 'undo')) openCard(id); });
}

/** What the Done slide says about the steps: how many are not ticked, and that Done will mark them. */
export function doneNote(item) {
  const total = item && Array.isArray(item.steps) ? item.steps.length : 0;
  const have = _sync.shown(item.id, _place.ticked(item.id));
  let left = 0;
  for (let i = 0; i < total; i++) if (!have.has(i)) left++;
  return doneNoteText(total, left);
}

const _holdWhy = new Map();
let _tile = null;
let _bpOpen = false;
let _bpIdea = null;
const _bpFilter = { fun: 'all', size: 'all' };
const _bpOpenGroups = new Set();
let _holdFor = null;
let _holdPick = false;
const _holdDate = new Map();
let _heldOpen = false;

/** The slide comes after the reason is known: a missing reason is asked for first, and only a full slide sends the hold. */
function holdConfirm(id, until, when, key) {
  if (!(_holdWhy.get(id) || '').trim()) { holdCard(id, until); return; }
  confirmThen(ask('Hold this card?', words(id) + ': ' + (_holdWhy.get(id) || '').trim(), 'It leaves your list and comes back ' + when + '.', slideLabel(key)), () => holdCard(id, until));
}

async function holdCard(id, until) {
  const reason = (_holdWhy.get(id) || '').trim();
  if (!reason) { _need.add('hold:' + id); draw(); return; }
  if (_busy.has(id)) return;
  _busy.add(id);
  const res = await post('/hold', { item_id: id, until, reason });
  _busy.delete(id);
  if (!res.ok) {
    const why = failWords(res);
    say(why);
    sheetFail(why);
    if (res.status === 422 || res.status === 409) load(true);
    return false;
  }
  sheetDone();
  _holdWhy.delete(id); _holdDate.delete(id); _need.delete('hold:' + id); _holdFor = null; _holdPick = false;
  say(res.json.line || 'Held. It comes back ' + (dayWords(returnDay(until, serverDay(_data))) || 'on the day you chose') + '.', () => unhold(id));
  await load(true);
  return true;
}

async function unhold(id) {
  if (_busy.has('unhold:' + id)) return false;
  _busy.add('unhold:' + id);
  const res = await post('/unhold', { item_id: id });
  _busy.delete('unhold:' + id);
  say(res.ok ? 'Back on your list.' : (SAY[res.status] || 'Not saved. Try again.'));
  if (res.ok) sheetDone(); else sheetFail(SAY[res.status]);
  await load(true);
  return res.ok;
}

async function commitOrder(next, moved) {
  const mine = pinnedAfterMove(next, field('mine', []), moved);
  _data = { ..._data, order: next, mine, rerank: null, rerank_in: RERANK_S };
  draw();
  const res = await post('/order', { order: next, moved });
  if (!res.ok) say(SAY[res.status] || 'Not saved. Try again.');
  await load(true);
}

async function release(id) {
  const res = await post('/release', { id });
  if (!res.ok) { say(SAY[res.status] || 'Not saved. Try again.'); sheetFail(SAY[res.status]); } else sheetDone();
  await load(true);
  return res.ok;
}

async function undoRerank() {
  const res = await post('/rerank/undo');
  if (!res.ok) say(SAY[res.status] || 'Not saved. Try again.');
  await load(true);
}


function openCard(id) {
  const held = heldCards(_data).find(h => h.id === id);
  if (held) {
    _sub = 'desk';
    _heldOpen = true;
    say('That card is on hold until ' + (dayWords(held.back) || 'its return day') + '.');
    const row = _panel && _panel.querySelector(`[data-held="${CSS.escape(id)}"]`);
    if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  const ids = openIds(_data);
  if (!ids.includes(id)) { say('That one is already done.'); return; }
  _open.add(id);
  _place.setOpen(id);
  const items = itemsById(_data);
  _tile = tileAfterJump(_tile, items.get(id));
  if (viewFor(ids, items, _tile).indexOf(id) >= SHOWN) _moreOpen = true;
  draw();
  const node = _panel && _panel.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (node) node.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

function linkNode(link, text, cls) {
  const act = linkAction(link);
  const label = text || link.label;
  if (act.type === 'open') {
    const host = linkHost(act.href);
    const a = el('a', cls || 'dk-chip', cls ? label : label + (host ? ' · ' + host : '') + ' ↗');
    a.href = act.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.addEventListener('click', e => e.stopPropagation());
    return a;
  }
  if (act.type === 'card') return button(cls || 'dk-chip', label, () => openCard(act.id));
  if (act.type === 'tab') return button(cls || 'dk-chip', label, () => _o.openTab(act.id));
  if (act.type === 'thread') return button(cls || 'dk-chip', label, () => _o.openThread(act.id));
  if (act.type === 'pc') return el('span', 'dk-chip pc', 'On the PC: ' + link.label);
  return null;
}

function chips(links, seen) {
  const nodes = (seen ? unseenLinks(links, seen) : links || []).map(l => linkNode(l)).filter(Boolean);
  if (!nodes.length) return null;
  const row = el('div', 'dk-chips');
  row.append(...nodes);
  return row;
}

function titleNode(item) {
  const h = el('h3', 'dk-title');
  const link = item.primary_link && linkAction(item.primary_link).type !== 'pc' ? linkNode(item.primary_link, item.title, 'dk-tlink') : null;
  if (link) h.append(link); else h.textContent = item.title;
  return h;
}

function richText(tag, cls, text, terms) {
  const node = el(tag, cls);
  textParts(text, terms).forEach(p => {
    if (p.term) node.append(button('dk-term', p.term.name, () => toggleTerm(node, p.term)));
    else node.append(document.createTextNode(p.text));
  });
  return node;
}

function toggleTerm(host, term) {
  const next = host.nextElementSibling;
  if (next && next.classList.contains('dk-termbox') && next.dataset.key === term.key) { next.remove(); return; }
  if (next && next.classList.contains('dk-termbox')) next.remove();
  const box = el('div', 'dk-termbox');
  box.dataset.key = term.key;
  box.append(el('b', '', term.name));
  [['What it is', term.what], ['Why the form wants it', term.why], ['How to find yours', term.find]].forEach(([h, v]) => {
    if (v) { box.append(el('span', 'dk-termh', h)); box.append(el('span', '', v)); }
  });
  if (term.source && isHttps(term.source.url)) box.append(linkNode({ kind: 'url', label: 'Source: ' + term.source.label, target: term.source.url }));
  box.append(button('dk-link', 'Close', () => box.remove()));
  host.after(box);
}

/** The tick box before a step: his ticks stay on this phone with the card, so he can leave to read another site and find his place again. */
function tickBox(cardId, index, li, on) {
  const b = el('button', 'dk-tick');
  b.type = 'button';
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-label', 'Step ' + (index + 1) + ' done');
  b.append(el('span', 'dk-tick-m', '✓'));
  const paint = v => { b.setAttribute('aria-checked', String(v)); li.classList.toggle('ticked', v); };
  paint(on);
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation();
    if (_sync.shown(cardId, _place.ticked(cardId)).has(index)) {
      const u = _sync.untick(cardId, index);
      if (u.kept) { paint(true); tickNote(cardId, index, TICK_KEPT[u.why] || TICK_KEPT.waiting); return; }   // its tick is in the air or waiting to be saved: the box never shows empty
      _lasting.delete(cardId + '|' + index); _tickNotes.delete(cardId + '|' + index);
      _place.setTick(cardId, index, false); paint(false);   // one tap, no slide: the box empties now
      if (u.queued) u.done.then(() => markUnsent([cardId])).catch(() => {});   // the server holds it: the untick is sent in order, and says Not sent yet if it cannot go
      return;
    }
    _lasting.delete(cardId + '|' + index);
    _place.setTick(cardId, index, true);   // the tick shows at once and is kept on the phone
    _sync.tick(cardId, index).then(() => markUnsent([cardId])).catch(() => {});   // the send is never waited for
    paint(true);
  });
  return b;
}

function stepsList(steps, terms, seen, cardId) {
  const ol = el('ol', 'dk-steps');
  const ticked = cardId ? _sync.shown(cardId, _place.ticked(cardId)) : new Set();
  steps.forEach((s, i) => {
    const p = stepParts(s);
    const detail = stepDetail(s);
    const li = terms && terms.size ? richText('li', '', p.text, terms) : el('li', '', p.text);
    if (cardId) li.prepend(tickBox(cardId, i, li, ticked.has(i)));
    const line = cardId ? tickLine(cardId, i) : null;
    if (line) li.append(el('small', line.cls, line.text));
    if (detail.length) {
      const d = el('details', 'dk-sd');
      d.append(el('summary', '', 'Details'));
      const list = el('ol', '');
      detail.forEach(x => list.append(terms && terms.size ? richText('li', '', x, terms) : el('li', '', x)));
      d.append(list);
      li.append(d);
    }
    const row = chips(p.links, seen);
    if (row) li.append(row);
    ol.append(li);
  });
  return ol;
}

function sourcesBlock(item) {
  const list = cleanSources(item.sources);
  if (!list.length) return null;
  const d = el('details', 'dk-sources');
  d.append(el('summary', '', `Sources (${list.length})`));
  const ul = el('ul', '');
  list.forEach(s => {
    const li = el('li', '');
    li.append(linkNode({ kind: 'url', label: s.label, target: s.url }, s.label + ' ↗', 'dk-inline'));
    if (s.used_for) li.append(el('span', '', 'Used for: ' + s.used_for));
    ul.append(li);
  });
  d.append(ul);
  return d;
}

function valuesBlock(values, items) {
  const box = el('div', 'dk-vals');
  values.forEach(v => {
    const row = el('div', 'dk-val');
    row.append(el('b', '', v.label + ': '));
    if (v.value != null) {
      row.append(el('span', 'dk-valtext', v.value));
      const copy = button('dk-copy', 'Copy', async () => {
        try { await navigator.clipboard.writeText(v.value); copy.textContent = 'Copied'; } catch { copy.textContent = 'Press and hold to copy'; }
      });
      row.append(copy);
    } else if (v.from && items.has(v.from)) {
      row.append(button('dk-chip', 'Made by: ' + items.get(v.from).title, () => openCard(v.from)));
    }
    box.append(row);
  });
  return box;
}

function whyInput(id, placeholder) {
  const wrap = el('div', 'dk-whywrap');
  const input = el('textarea', 'dk-whyin' + (_need.has(id) ? ' need' : ''));
  input.rows = 3;
  input.maxLength = STUCK_MAX;
  input.placeholder = placeholder;
  input.value = _whys.get(id) || '';
  const count = el('p', 'dk-count', countLine(input.value.length));
  const show = () => { count.textContent = countLine(input.value.length); count.classList.toggle('near', countNear(input.value.length)); };
  show();
  input.addEventListener('input', () => { _whys.set(id, input.value); _need.delete(id); input.classList.remove('need'); show(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
  input.addEventListener('click', e => e.stopPropagation());
  wrap.append(input, count);
  return wrap;
}

function stuckNoteBox(b) {
  const box = el('div', 'dk-casdid');
  box.append(el('small', 'dk-cdh', b.label), el('p', 'dk-cdnote', b.note));
  if (b.tapped) box.append(el('p', 'dk-cdtime', 'Stuck tapped: ' + b.tapped));
  if (b.changed) box.append(el('p', 'dk-cdtime', "Card's words last changed: " + b.changed));
  return box;
}

const stuckSpec = question => ({ title: 'Send this to Cas?', aria: 'Send this to Cas', quote: '\u201c' + question + '\u201d',
    note: 'Cas will write repair missions for this card. Cas never spends money; a question about cost only gets an explanation.', label: slideLabel('stuck'), retryLabel: SLIDE_RETRY });
function stuckSheet(question, onConfirm, onCancel) {
  return slideSheet(stuckSpec(question), onConfirm, onCancel);
}

function openStuckSheet(item, why) {
  confirmThen(stuckSpec(why), () => answer(item.id, 'stuck', { why }));   // the sheet stays until the server has taken it; a failure keeps it open with the retry slide
}

function goToMissions(c, id) {
  c.open = true;
  _open.add(id);
  _place.setOpen(id);
  const target = c.querySelector('.dk-kids') || c.querySelector('.dk-acts');
  if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function actions(item, stuckNow, kidsNode) {
  const box = el('div', 'dk-acts');
  const text = () => oneLine(_whys.get(item.id));
  if (stuckNow) {
    const st = stuckNow.status || stuckStatus(null, null, !!stuckNow.hasKids);
    const said = stuckNow.why ? 'You said: ' + stuckNow.why : '';
    const noteBox = st.box ? stuckNoteBox(st.box) : null;
    const missionsLine = st.kind === 'missions' ? 'Repair missions are below.' : '';
    const statusLine = (noteBox ? (st.kind === 'left' ? st.next : '') : [st.line || missionsLine, st.next].filter(Boolean).join(' '));
    const heldShown = stuckNow.held && !(st.box && heldRepeated(st.box.note, stuckNow.held));
    [said && el('p', 'dk-stuckline said', said), noteBox, statusLine && el('p', 'dk-stuckline ' + st.kind, statusLine),
      heldShown && el('p', 'dk-heldline', stuckNow.held), kidsNode].filter(Boolean).forEach(part => box.append(part));   // reads in the order it happened: what you said, what Cas did, the missions
    box.append(button('dk-act', SLIDE_WORDS.unstuck, () => confirmThen(ask('Take it off Stuck?', item.title, UNSTUCK_NOTE, slideLabel('unstuck')), () => answer(item.id, 'unstuck'))), el('p', 'dk-note dk-actnote', UNSTUCK_NOTE));
    return box;
  }
  const hasChoices = item.choices && item.choices.length;
  if (hasChoices) {
    const list = el('div', 'dk-choices');
    item.choices.forEach((c, i) => list.append(button('dk-choice', c.label, () => { const why = text(); confirmThen(ask('Send this answer?', c.label + (why ? ' (' + why + ')' : ''), item.title, slideTo(c.label)), () => answer(item.id, 'choice', { choice: i, why })); })));
    box.append(list);
  }
  box.append(whyInput(item.id, hasChoices ? 'Why, or what is in the way' : 'If stuck: what is in the way?'));
  if (_need.has(item.id)) box.append(el('p', 'dk-needline', 'Say in a line what is in the way, then press Stuck.'));
  const row = el('div', 'dk-row2');
  if (!hasChoices) row.append(button('dk-act done', SLIDE_WORDS.done, () => { const why = text(); confirmThen(ask('Mark this done?', item.title + (why ? ' (' + why + ')' : ''), doneNote(item), slideLabel('done')), () => answer(item.id, 'done', { why })); }));
  row.append(button('dk-act', SLIDE_WORDS.stuck, () => {
    if (!text()) { _need.add(item.id); draw(); const n = _panel.querySelector(`[data-id="${CSS.escape(item.id)}"] .dk-whyin`); if (n) n.focus(); return; }
    openStuckSheet(item, text());
  }));
  box.append(row);
  return box;
}

async function sendToCas(kid, parent, why) {
  if (_busy.has(kid.id)) return false;
  if (!_o.send) { _o.openCas(casMessage(parent, kid, why)); return true; }
  _busy.add(kid.id);
  if (!_sentKids.has(kid.id)) {
    try { await _o.send(casMessage(parent, kid, why)); } catch { _busy.delete(kid.id); const text = 'Not sent. Try again.'; say(text); sheetFail(text); return false; }   // the sheet stays open with the retry slide
    _sentKids.add(kid.id);
  }
  _busy.delete(kid.id);
  if (!(await answer(kid.id, 'done'))) return false;   // the message went; only marking it done failed, and answer() has shown that on the sheet
  say('Sent to Cas.');
  return true;
}

let _kidOpen = null;

function kidCard(item, done, stuckNow, parent, why, chip) {
  const k = el('details', 'dk-kid' + (done ? ' finished' : ''));
  k.dataset.id = item.id;
  const head = el('summary', 'dk-kidhead');
  head.append(titleNode(item));
  if (chip) head.append(el('span', 'dk-xp', chip));
  if (item.minutes != null) head.append(el('span', 'dk-min', item.minutes + ' min'));
  k.append(head);
  if (done) { k.append(el('p', 'dk-sum', 'Done.')); return k; }
  k.open = _kidOpen === item.id;
  k.addEventListener('toggle', () => {
    if (k.open) {
      _kidOpen = item.id;
      k.parentElement.querySelectorAll('details.dk-kid').forEach(o => { if (o !== k) o.open = false; });
    } else if (_kidOpen === item.id) _kidOpen = null;
  });
  if (item.summary) k.append(el('p', 'dk-sum', item.summary));
  if (item.cas_prompt) {
    k.append(button('dk-act cas', SLIDE_WORDS.sendToCas, () => confirmThen(ask('Send this to Cas?', item.title, SEND_NOTE + ' A message cannot be unsent.', slideLabel('sendToCas'), SLIDE_RETRY), () => sendToCas(item, parent, why))), el('p', 'dk-note dk-actnote', SEND_NOTE));
    return k;
  }
  const seen = new Set();
  if (item.steps && item.steps.length) k.append(stepsList(item.steps, null, seen, item.id));
  const row = chips(item.links, seen);
  if (row) k.append(row);
  k.append(actions(item, stuckNow));
  return k;
}

const visibleKids = (kids, stuck) => (stuck || kids.some(k => !k.done) ? kids : []);

function holdSheet(item) {
  const id = item.id;
  const box = el('div', 'dk-holdbox');
  box.append(el('p', 'dk-holdh', 'Hold this card. Why?'));
  const chipRow = el('div', 'dk-holdchips');
  HOLD_REASONS.forEach(r => chipRow.append(button('dk-hchip' + ((_holdWhy.get(id) || '') === r ? ' on' : ''), r, () => { _holdWhy.set(id, r); _need.delete('hold:' + id); draw(); })));
  box.append(chipRow);
  const input = el('input', 'dk-whyin dk-holdin' + (_need.has('hold:' + id) ? ' need' : ''));
  input.type = 'text'; input.maxLength = 200; input.placeholder = 'Or say why in a line';
  input.value = _holdWhy.get(id) || '';
  input.addEventListener('input', () => { _holdWhy.set(id, input.value); _need.delete('hold:' + id); input.classList.remove('need'); });
  input.addEventListener('click', e => e.stopPropagation());
  box.append(input);
  if (_need.has('hold:' + id)) box.append(el('p', 'dk-needline', 'Pick a reason or write one, then choose when.'));
  const day = serverDay(_data);
  const dates = holdDates(day);
  const row = el('div', 'dk-row2');
  row.append(button('dk-act', SLIDE_WORDS.backTomorrow, () => holdConfirm(id, holdUntil('tomorrow', day), 'tomorrow', 'backTomorrow')));
  row.append(button('dk-act', SLIDE_WORDS.thisWeekend, () => holdConfirm(id, holdUntil('weekend', day), 'at the weekend', 'thisWeekend')));
  row.append(button('dk-act', 'Pick a date', () => { _holdPick = !_holdPick; draw(); }));
  box.append(row);
  if (holdUntil('weekend', day) === dates.today) box.append(el('p', 'dk-hold', 'It is the weekend, so This weekend means back tomorrow.'));
  if (_holdPick) {
    const pick = el('div', 'dk-holdpick');
    const d = el('input', 'dk-whyin'); d.type = 'date'; d.min = dates.today; d.max = dates.max; d.value = _holdDate.get(id) || dates.today;
    d.addEventListener('change', () => _holdDate.set(id, d.value));
    d.addEventListener('click', e => e.stopPropagation());
    pick.append(d, button('dk-act', SLIDE_WORDS.backOnDay, () => { const u = holdUntil('date', day, d.value); if (u) holdConfirm(id, u, 'on the day you picked', 'backOnDay'); else say('Pick a day from today to 90 days ahead.'); }));
    box.append(pick);
  }
  box.append(button('dk-notoday', 'Cancel', () => { _holdFor = null; _holdPick = false; draw(); }));
  return box;
}

function heldStrip(list) {
  const box = el('details', 'dk-fold dk-heldstrip');
  box.open = _heldOpen;
  box.addEventListener('toggle', () => { _heldOpen = box.open; });
  box.append(el('summary', '', `Held (${list.length})`));
  list.forEach(h => {
    const row = el('div', 'dk-donerow');
    row.dataset.held = h.id;
    row.append(el('span', '', h.title || words(h.id)));
    row.append(el('small', '', [h.back ? 'Back ' + dayWords(h.back) : '', h.reason].filter(Boolean).join(' · ')));
    row.append(button('dk-link', SLIDE_WORDS.unhold, () => confirmThen(ask('Put this card back?', h.title || words(h.id), 'It comes back on your list now.', slideLabel('unhold')), () => unhold(h.id))));
    box.append(row);
  });
  return box;
}

const LAMP = { running: 'Running', waiting: 'Waiting on you', blocked: 'Blocked', none: 'Not reported' };

const _barPct = new Map();

function barNode(key, pct) {
  const bar = el('div', 'bb-bar');
  const fill = el('i', '');
  const prev = _barPct.get(key);
  _barPct.set(key, pct);
  if (barAnimates(prev, pct)) {
    fill.style.width = (prev == null ? 0 : prev) + '%';
    requestAnimationFrame(() => { fill.style.width = pct + '%'; });
  } else fill.style.width = pct + '%';
  bar.append(fill);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuenow', String(pct));
  return bar;
}

function progressBlock(p) {
  const box = el('div', 'bb-prog');
  const plate = el('div', 'bb-plate');
  const medal = el('div', 'bb-medal', String(p.rank.index));
  medal.dataset.slot = 'rank-medallion';
  const lead = el('div', 'bb-lead');
  const art = plateFor(p.rank.index);
  if (art) {
    const img = el('img', 'bb-plateimg');
    img.alt = p.rank.name + ' plate'; img.decoding = 'async'; img.src = art;
    img.addEventListener('error', () => { img.remove(); lead.classList.remove('pic'); });
    lead.classList.add('pic');
    lead.append(img);
  }
  lead.append(medal);
  const body = el('div', 'bb-platebody');
  body.append(el('small', '', 'Owner'), el('b', '', p.rank.name));
  body.append(el('span', '', p.rank.nextAt == null ? p.xp.toLocaleString('en-US') + ' XP. Top rank.' : p.xp.toLocaleString('en-US') + ' of ' + p.rank.nextAt.toLocaleString('en-US') + ' XP to ' + (p.rank.nextName || 'the next rank')));
  body.append(barNode('rank', p.rank.pct));
  plate.append(lead, body);
  const next = nextPlate(p);
  if (next && next.file) {
    const nx = el('div', 'bb-next');
    nx.title = 'Next: ' + (next.name || 'the next rank') + ', ' + next.toGo.toLocaleString('en-US') + ' XP to go';
    const nimg = el('img', 'bb-nextimg');
    nimg.alt = ''; nimg.decoding = 'async'; nimg.src = next.file;
    nimg.addEventListener('error', () => nx.remove());
    nx.append(nimg, el('small', '', next.toGo.toLocaleString('en-US') + ' to go'));
    plate.append(nx);
  }
  box.append(plate);
  if (p.desks.length) {
    const grid = el('div', 'bb-desks');
    p.desks.forEach(d => {
      const c = el('div', 'bb-desk' + (d.placeholder ? ' placeholder' : ''));
      c.dataset.slot = 'machine-' + d.id;
      const still = stillFor(d);
      if (still) {
        const pic = el('img', 'bb-machine');
        pic.alt = ''; pic.loading = 'lazy'; pic.decoding = 'async'; pic.src = startPicture(d);
        pic.dataset.still = still; pic.dataset.desk = d.id; pic.dataset.tier = d.tier || ''; pic.dataset.xp = String(d.xp == null ? 0 : d.xp); pic.dataset.placeholder = d.placeholder ? '1' : '0';
        pic.addEventListener('error', () => { if (pic.getAttribute('src') !== still) { pic.dataset.failed = '1'; pic.setAttribute('src', still); } else pic.remove(); });
        c.append(pic);
      }
      c.append(el('b', '', d.name), el('small', '', [machineName(d), d.tier].filter(Boolean).join(' · ') || 'Not reported'));
      if (d.placeholder) c.append(el('em', '', 'Placeholder: Chris does this by hand now, automation later'));
      else if (d.xp != null) c.append(barNode('desk:' + d.id, d.pct), el('span', '', d.nextAt == null ? d.xp + ' XP' : d.xp + ' / ' + d.nextAt + ' XP'));
      if (d.legendary) c.append(el('em', '', d.legendary));
      grid.append(c);
    });
    box.append(grid);
  }
  return box;
}

function placesMap(buckets, loops) {
  const map = el('div', 'wd-map');
  [...ROWS, ['bench', 'Bench']].forEach(([key, label]) => {
    const row = PLACES.filter(p => p.row === key);
    if (key === 'bench') row.push(BENCH);
    if (!row.length) return;
    map.append(el('h3', 'wd-rowh', label));
    const grid = el('div', 'wd-grid');
    row.forEach(p => {
      const lamp = lampFor(p, loops);
      const n = (buckets.get(p.id) || []).length;
      const t = button('wd-tile' + (p.built ? '' : ' blue') + (_tile === p.id ? ' on' : ''), '', () => { _tile = _tile === p.id ? null : p.id; draw(); });
      t.setAttribute('aria-pressed', String(_tile === p.id));
      const art = tileArt(p);
      if (art) {
        const img = el('img', 'wd-art');
        img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.src = art;
        img.addEventListener('error', () => img.remove());
        t.append(img);
      }
      const txt = el('div', 'wd-txt');
      txt.append(el('b', '', p.name), el('small', 'wd-lamp ' + (p.built ? lamp : 'blueprint'), p.built ? LAMP[lamp] : 'Blueprint, not built yet'));
      t.append(txt);
      if (n) t.append(el('span', 'wd-count', String(n)));
      grid.append(t);
    });
    map.append(grid);
  });
  return map;
}

const _asked = makeAskLog((() => { try { return localStorage; } catch { return null; } })());
const _wanter = makeWanter(id => post('/blueprint', { id }), t => say(t), () => draw(), _asked);

function artImg(src, cls) {
  if (!src) return null;
  const img = el('img', cls);
  img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.src = src;
  img.addEventListener('error', () => img.remove());
  return img;
}

function ideaDetail(idea, list) {
  const box = el('div', 'bp-detail bp-' + idea.state);
  box.dataset.slot = 'blueprint-' + idea.area;
  const pic = artImg(ideaArt(idea), 'bp-art big');
  if (pic) box.append(pic);
  box.append(el('b', '', idea.title));
  box.append(el('p', 'bp-tags', [STATE_WORDS[idea.state], idea.size && idea.size + ' size', idea.fun && ({ fun: 'Fun', work: 'Work', both: 'Fun and work' })[idea.fun]].filter(Boolean).join(' · ')));
  const askedText = askedLine(_asked.days(idea));
  if (askedText) box.append(el('p', 'bp-asked', askedText));
  if (idea.oneLine) box.append(el('p', '', idea.oneLine));
  if (idea.said) { const p = el('p', 'bp-said'); p.append(el('b', '', 'Chris said: '), document.createTextNode(idea.said)); box.append(p); }
  if (idea.needs) { const p = el('p', ''); p.append(el('b', '', 'Needs from Chris: '), document.createTextNode(idea.needs)); box.append(p); }
  const deps = dependsTitles(idea, list);
  if (deps.length) { const p = el('p', ''); p.append(el('b', '', 'Depends on: '), document.createTextNode(deps.join(', '))); box.append(p); }
  if (OPEN_STATES.includes(idea.state)) box.append(button('dk-act bp-want', _wanter.isBusy() ? 'Sending...' : _wanter.label(idea), () => confirmThen(ask('Send this to the orchestrator?', idea.title, 'It asks to start work on this idea. It cannot be taken back.', slideLabel('want')), () => _wanter.tap(idea))));
  return box;
}

function ideaTile(idea, grid) {
  const t = button('bp-tile bp-' + idea.state + (idea.state === 'parked' ? ' parked' : '') + (_bpIdea === idea.id ? ' on' : ''), '', () => { _bpIdea = _bpIdea === idea.id ? null : idea.id; draw(); });
  t.dataset.slot = 'blueprint-' + idea.area;
  const pic = artImg(ideaArt(idea), 'bp-art');
  if (pic) t.append(pic);
  t.setAttribute('aria-pressed', String(_bpIdea === idea.id));
  t.append(el('b', '', idea.title));
  t.append(el('small', '', [idea.state === 'parked' ? 'Parked' : '', idea.size, idea.fun === 'both' ? 'fun and work' : idea.fun].filter(Boolean).join(' · ')));
  grid.append(t);
}

function ideaGrid(items, list) {
  const wrap = el('div', 'bp-wrap');
  const grid = el('div', 'bp-grid');
  items.forEach(i => ideaTile(i, grid));
  wrap.append(grid);
  const open = items.find(i => i.id === _bpIdea);
  if (open) wrap.append(ideaDetail(open, list));
  return wrap;
}

function placeIdeas(place, list) {
  const items = ideasForPlace(list, place);
  if (!items.length) return null;
  const box = el('div', 'bp-place');
  box.append(el('p', 'wd-sub', 'Ideas for this place (' + items.length + ')'), ideaGrid(items, list));
  return box;
}

function blueprintDrawer(list) {
  if (!list.length) return null;
  const view = blueprintView(list, _bpFilter);
  const box = el('details', 'bp-drawer');
  box.open = _bpOpen;
  box.addEventListener('toggle', () => { if (box.open !== _bpOpen) { _bpOpen = box.open; draw(); } });
  box.append(el('summary', '', `Blueprints (${view.openCount})`));
  if (!_bpOpen) return box;
  const chips = (label, key, options) => {
    const row = el('div', 'bp-chips');
    row.append(el('small', '', label));
    options.forEach(([val, name]) => row.append(button('bp-chip' + (_bpFilter[key] === val ? ' on' : ''), name, () => { _bpFilter[key] = val; draw(); })));
    return row;
  };
  box.append(chips('Kind', 'fun', [['all', 'All'], ['fun', 'Fun'], ['work', 'Work']]), chips('Size', 'size', [['all', 'All'], ['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]));
  if (!view.groups.length) box.append(el('p', 'dk-note', 'No ideas match these filters.'));
  drawerPlan(view, _bpOpenGroups).forEach(g => {
    const d = el('details', 'bp-group');
    d.open = g.open;
    d.addEventListener('toggle', () => {
      if (d.open && !_bpOpenGroups.has(g.key)) { _bpOpenGroups.add(g.key); draw(); } else if (!d.open && _bpOpenGroups.has(g.key)) _bpOpenGroups.delete(g.key);
    });
    d.append(el('summary', '', `${g.label} (${g.count})`));
    if (d.open) d.append(ideaGrid(g.items, list));
    box.append(d);
  });
  const plain = (title, rows) => {
    if (!rows.length) return;
    const d = el('details', 'bp-group bp-plain');
    d.append(el('summary', '', `${title} (${rows.length})`));
    rows.forEach(r => { const line = el('div', 'bp-row'); line.append(el('span', '', r.title), el('small', '', STATE_WORDS[r.state])); d.append(line); });
    box.append(d);
  };
  plain('Already built or being built', view.built);
  plain('Dropped', view.dropped);
  return box;
}

function tileHeader(id, loops) {
  const place = [...PLACES, BENCH].find(p => p.id === id);
  const box = el('div', 'wd-open');
  const head = el('div', 'wd-openh');
  head.append(el('h3', '', place.name), button('dk-link', 'Show all cards', () => { _tile = null; draw(); }));
  box.append(head);
  if (!place.built) box.append(el('p', 'dk-note', 'Blueprint: this place is not on the 3D map yet.'));
  const real = loopsFor(place, loops);
  if (real.length) {
    box.append(el('p', 'wd-sub', 'Bots, machines and agents'));
    real.forEach(l => {
      const line = el('div', 'wd-loop');
      line.append(el('span', '', l.name), el('span', 'wd-proof', (l.proof && l.proof.state === 'proven') ? 'Unlocked, proven' : 'Locked, not earned: not yet proven'));
      box.append(line);
    });
  }
  if (place.built && place.id !== BENCH.id) box.append(button('dk-act', 'Open the 3D map', () => _o.openTab('station')));
  return box;
}

function card(item, n, ctx) {
  const c = el('details', 'dk-card' + (ctx.mine ? ' mine' : '') + (ctx.stuckNow ? ' stuck' : '') + (ctx.snoozed ? ' snoozed' : ''));
  c.dataset.id = item.id;
  c.open = _open.has(item.id);
  c.addEventListener('toggle', () => { if (c.open) _open.add(item.id); else _open.delete(item.id); });
  const top = el('summary', 'dk-top');
  top.addEventListener('click', e => {   // only his own tap on the card top counts as opening or closing: a redraw also flips the card, and must not move his place
    if (e.target && e.target.closest && e.target.closest('button, a, input, textarea')) return;
    if (!c.open) _place.setOpen(item.id); else if (_place.get().open === item.id) _place.setOpen(null);
  });
  top.append(el('span', 'dk-num', String(n)), el('span', 'dk-proj', words(item.project)), el('span', 'dk-kind dk-kind-' + item.kind, KIND[item.kind] || item.kind));
  const eff = normalizeEffort(item);
  const promise = promiseOf(item.id);
  if (eff || promise) {
    const choices = !!(item.choices && item.choices.length);
    const tag = button('dk-eff' + (_effOpen.has(item.id) ? ' on' : ''), promiseTag(eff, promise, ruleOf(_data), choices), () => { if (_effOpen.has(item.id)) _effOpen.delete(item.id); else _effOpen.add(item.id); draw(); });
    tag.setAttribute('aria-expanded', _effOpen.has(item.id) ? 'true' : 'false');
    tag.title = 'Tap to see how this is worked out';
    top.append(tag);
  }
  if (item.minutes != null) top.append(el('span', 'dk-min', 'takes ' + item.minutes + ' min'));
  top.append(titleNode(item));
  const pl = pictureLine(promise);
  if (pl) top.append(el('span', 'dk-reward', pl));
  if ((eff || promise) && _effOpen.has(item.id)) top.append(el('p', 'dk-effwhy', whyLine(eff, promise, !!(item.choices && item.choices.length)) || 'No reason was given for this size.'));
  const marks = el('div', 'dk-marks');
  if (ctx.mine) { marks.append(el('span', 'dk-mark', 'Your order')); marks.append(button('dk-rel', SLIDE_WORDS.release, () => confirmThen(ask('Release this card?', item.title, 'It goes back to the automatic order.', slideLabel('release')), () => release(item.id)))); }
  if (ctx.stuckNow && ctx.stuckNow.status && ctx.stuckNow.status.working) marks.append(el('span', 'dk-mark warn', 'Cas is working on it'));
  else if (ctx.stuckNow && ctx.stuckNow.status && ctx.stuckNow.status.kind === 'timeout') marks.append(el('span', 'dk-mark warn', 'Cas has not answered'));
  else if (ctx.stuckNow && ctx.stuckNow.status && ctx.stuckNow.status.kind === 'left') marks.append(el('span', 'dk-mark warn', 'No repair missions'));
  if (ctx.snoozed) marks.append(el('span', 'dk-mark', 'Not today'), button('dk-rel', SLIDE_WORDS.bringBack, () => confirmThen(ask('Bring this card back?', item.title, 'It comes back on your list now.', slideLabel('bringBack')), () => answer(item.id, 'undo'))));
  if (ctx.stuckNow) marks.append(button('dk-stamp', 'STUCK', () => goToMissions(c, item.id)));
  if (marks.childNodes.length) top.append(marks);
  top.append(grip(item, ctx));
  c.append(top);

  const body = el('div', 'dk-cbody');
  const back = item.returned_from_hold;
  if (back && typeof back === 'object' && back.reason) body.append(el('p', 'dk-backhold', `Back from hold: ${back.reason}, held on ${dayWords(back.held_on) || 'an earlier day'}.`));
  if (item.rank_reason) body.append(el('p', 'dk-why', item.rank_reason));
  const terms = termMap(item);
  if (item.summary) body.append(terms.size ? richText('p', 'dk-sum', item.summary, terms) : el('p', 'dk-sum', item.summary));
  if (ctx.waiting.length) {
    const w = el('p', 'dk-unl wait');
    w.append(el('b', '', 'Needs first: '));
    ctx.waiting.forEach((x, i) => { if (i) w.append(', '); w.append(button('dk-inline', x.title, () => openCard(x.id))); });
    body.append(w);
  }
  const seen = new Set();
  if (item.steps && item.steps.length) body.append(stepsList(item.steps, terms, seen, item.id));
  if (item.values && item.values.length) body.append(valuesBlock(item.values, ctx.items));
  const row = chips(item.links, seen);
  if (row) body.append(row);
  if (ctx.hint) { const u = el('p', 'dk-unl'); u.append(el('b', '', 'Doing this unlocks: '), document.createTextNode(ctx.hint)); body.append(u); }
  if (item.unblocks) { const u = el('p', 'dk-unb'); u.append(el('b', '', 'Unblocks: '), document.createTextNode(item.unblocks)); body.append(u); }
  let kidsNode = null;
  if (ctx.kids.length) {
    kidsNode = el('div', 'dk-kids');
    kidsNode.append(el('p', 'dk-kidsh', 'Missions to get you unstuck'));
    ctx.kids.forEach(k => { if (ctx.items.has(k.id)) kidsNode.append(kidCard(ctx.items.get(k.id), k.done, ctx.stuckMap[k.id] !== undefined ? { why: ctx.stuckMap[k.id] } : null, item, ctx.stuckNow && ctx.stuckNow.why, repairChip(ctx.repairXp[k.id]))); });
    if (!ctx.stuckNow) body.append(kidsNode);
  }
  body.append(actions(item, ctx.stuckNow && { ...ctx.stuckNow, hasKids: ctx.kids.length > 0 }, ctx.stuckNow ? kidsNode : null));
  const addNode = addRow(item);
  if (addNode) body.append(addNode);
  if (!ctx.snoozed && !ctx.stuckNow) body.append(button('dk-notoday', SLIDE_WORDS.notToday, () => confirmThen(ask('Not today?', item.title, 'The card goes off your list and comes back tomorrow.', slideLabel('notToday')), () => answer(item.id, 'notnow'))));
  if (!ctx.snoozed) body.append(_holdFor === item.id ? holdSheet(item) : button('dk-notoday', 'Hold this card', () => { _holdFor = item.id; _holdPick = false; draw(); }));
  const sources = sourcesBlock(item);
  if (sources) body.append(sources);
  body.append(el('p', 'dk-src', srcText()));
  c.append(body);
  return c;
}


function grip(item, ctx) {
  const box = el('div', 'dk-grip');
  const order = orderedIds(_data);
  const pos = order.indexOf(item.id);
  const handle = el('div', 'dk-handle');
  handle.setAttribute('role', 'button');
  handle.setAttribute('aria-label', 'Drag to reorder');
  handle.append(el('i'), el('i'), el('i'));
  handle.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  if (ctx.drag) handle.addEventListener('pointerdown', e => startDrag(e, handle, item.id));
  else handle.classList.add('still');
  const ud = el('div', 'dk-ud');
  const up = button('dk-step', '▲', () => { const n = stepBy(orderedIds(_data), item.id, -1); if (n) commitOrder(n, item.id); });
  const down = button('dk-step', '▼', () => { const n = stepBy(orderedIds(_data), item.id, 1); if (n) commitOrder(n, item.id); });
  up.setAttribute('aria-label', 'Move up');
  down.setAttribute('aria-label', 'Move down');
  up.disabled = pos <= 0;
  down.disabled = pos < 0 || pos >= order.length - 1;
  ud.append(up, down);
  box.append(handle, ud);
  return box;
}

function startDrag(e, handle, id) {
  if (e.button !== undefined && e.button > 0) return;
  e.preventDefault();
  const cards = [...(_panel.querySelectorAll('.dk-main > .dk-card'))];
  const idx = cards.findIndex(c => c.dataset.id === id);
  if (idx < 0) return;
  const rects = cards.map(c => c.getBoundingClientRect());
  const mids = rects.map(r => r.top + r.height / 2);
  const lift = cards[idx];
  const step = rects[idx].height + 12;
  const startY = e.clientY;
  let target = idx;
  lift.classList.add('lifted');
  try { handle.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  const move = ev => {
    const dy = ev.clientY - startY;
    lift.style.transform = `translateY(${dy}px) scale(1.02)`;
    target = dropIndex(mids, idx, mids[idx] + dy);
    cards.forEach((c, j) => {
      if (j === idx) return;
      c.style.transform = idx < target && j > idx && j <= target ? `translateY(${-step}px)` : idx > target && j >= target && j < idx ? `translateY(${step}px)` : '';
    });
  };
  const end = ev => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', end);
    handle.removeEventListener('pointercancel', end);
    cards.forEach(c => { c.style.transform = ''; c.classList.remove('lifted'); });
    const shown = cards.map(c => c.dataset.id);
    const order = orderedIds(_data);
    const next = ev.type === 'pointerup' && target !== idx ? moveTo(order, id, order.indexOf(shown[target])) : null;
    if (next) commitOrder(next, id);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}


function subTabs() {
  const row = el('div', 'or-tabs');
  SUBS.forEach(([key, label]) => {
    const b = button('or-tab' + (_sub === key ? ' on' : ''), label, () => { _arr.leave(); _sub = key; loadSub(); draw(); });
    b.setAttribute('aria-pressed', String(_sub === key));
    row.append(b);
  });
  return row;
}

function loadSub(force) {
  if (_sub === 'orders') loadOrders(force); else if (_sub === 'dashboard') loadDashboard(force); else if (_sub === 'bulletin' || _sub === 'desk') { load(force); loadDashboard(force); loadOrders(force); } else load(force);
}

async function jumpToCard(id) {
  _sub = 'desk';
  _tile = null;
  _open.add(id);
  _place.setOpen(id);
  draw();
  if (_state !== 'ready') await load(true);
  if (_state !== 'ready') { say('The Desk is not available right now.'); return; }
  if (!orderedIds(_data || {}).includes(id)) { say('That card is not on the Desk right now.'); return; }
  draw();
  openCard(id);
}

function toastNode() {
  if (!_toast) return null;
  const t = el('div', 'dk-toast');
  t.append(el('span', '', _toast.text));
  if (_toast.undo) t.append(button('dk-link', 'Undo', () => { const fn = _toast.undo; _toast = null; fn(); }));
  return t;
}

function typingInName() { const a = typeof document !== 'undefined' ? document.activeElement : null; return !!(a && a.classList && a.classList.contains('cr-name-input')); }

/** A redraw nobody tapped for (a toast, a refresh, the creature arriving): it waits while a name is being typed, so the box is never wiped. A tap still redraws at once. */
function drawQuiet() { if (!typingInName()) draw(); }

/** One Done log line: title, project, date and answer, the XP it paid, the steps the Done tap marked, and what the server says about taking it back. Tapping the line opens the old card read only. */
export function doneRow(d) {
  const row = el('div', 'dk-donerow tap');
  row.append(el('span', '', d.title));
  if (d.project || d.note) row.append(el('small', '', [d.project ? words(d.project) : '', d.note].filter(Boolean).join(' · ')));
  row.append(el('small', 'dk-taphint', 'Tap to open'));
  if (d.answerWords && !(d.answerWords === 'Done' && !d.answerWhy) && !String(d.note || '').includes(d.answerWords)) row.append(el('small', 'dk-taplog', 'Your answer: ' + d.answerWords + (d.answerWhy ? ' (' + d.answerWhy + ')' : '')));
  if (d.earned) row.append(el('span', 'dk-eff earned', d.earned));
  if (d.tap) row.append(el('small', 'dk-taplog', d.tap));
  if (d.undoneAt != null) row.append(el('small', 'dk-undone', undoneLine(d.undoneAt, d.answerWords, d.xpEarned)));
  if (d.fromOrchestrator) row.append(el('small', 'dk-taplog', ORCHESTRATOR_NOTE));
  if (d.undoable) row.append(button('dk-link dk-undo', SLIDE_WORDS.undo, () => undoWithSlide(d.id, d.title, d.answerWords, undefined, d.xpEarned)));
  row.setAttribute('role', 'button');
  row.tabIndex = 0;
  row.addEventListener('click', () => oldCard(d));
  row.addEventListener('keydown', e => { if (e.key === 'Enter') oldCard(d); });
  return row;
}

/** The address and the sign-in token the sends use, for the tests (the page sets them through initDesk). */
export const setSendOptions = options => { _o = { ..._o, ...options }; };

/** For tests: what the card's tag says (the server's number and what its ticked steps have paid), and a forced Desk read. */
export const xpLeftOf = id => { const p = promiseOf(id); return p ? { xp: p.xp, paid: p.paid || 0 } : null; };
export const reloadDesk = () => load(true);
/** The words of the last toast, for the tests. */
export const lastToast = () => (_toast ? _toast.text : '');

/** An old Done log card, read only: what he answered, when it was undone, the card's own words if the feed still holds them, and the same Undo. Server text goes in as text. */
export function oldCard(d) {
  const wrap = el('div', 'dk-sheetwrap');
  const scrim = el('div', 'dk-scrim');
  const close = () => wrap.remove();
  scrim.addEventListener('click', close);
  const sheet = el('div', 'dk-sheet dk-oldcard');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Old card');
  sheet.append(el('div', 'dk-grab'), el('h4', 'dk-sheeth', d.title));
  if (d.project) sheet.append(el('p', 'dk-sheetnote', words(d.project)));
  if (d.answerWords) sheet.append(el('p', 'dk-sheetq', 'Your answer: ' + d.answerWords + (d.answerWhy ? ' (' + d.answerWhy + ')' : '')));
  else if (d.note) sheet.append(el('p', 'dk-sheetq', d.note));
  const item = d.id && _data && _data.feed && Array.isArray(_data.feed.items) ? _data.feed.items.find(i => i && i.id === d.id) : null;
  if (item && item.summary) sheet.append(el('p', 'dk-sheetnote', item.summary));
  if (item && Array.isArray(item.steps) && item.steps.length) {
    const ol = el('ol', 'dk-steps');
    item.steps.forEach(st => ol.append(el('li', '', stepParts(st).text)));
    sheet.append(ol);
  }
  if (d.undoneAt != null) sheet.append(el('p', 'dk-sheetnote dk-undone', undoneLine(d.undoneAt, d.answerWords, d.xpEarned)));
  if (d.fromOrchestrator) sheet.append(el('p', 'dk-sheetnote', ORCHESTRATOR_NOTE));
  if (d.undoable) sheet.append(button('dk-act dk-undo', SLIDE_WORDS.undo, () => { close(); undoWithSlide(d.id, d.title, d.answerWords, undefined, d.xpEarned); }));
  sheet.append(button('dk-link dk-sheetcancel', 'Close', close));
  wrap.append(scrim, sheet);
  document.body.append(wrap);
}

function draw() {
  const panel = _panel;
  if (!panel) return;
  if ((_sub === 'orders' || _sub === 'dashboard') && typingInOrders()) return;
  const scroll = panel.scrollTop;
  const typing = document.activeElement && document.activeElement.classList.contains('dk-whyin') ? document.activeElement.closest('[data-id]') : null;
  const typingId = typing && typing.dataset.id;
  panel.replaceChildren();
  _stopMachines();
  _stopMachines = () => {};
  const head = el('div', 'dk-head');
  head.append(el('h2', 'dk-h', 'Desk'));
  const wrap = el('div', 'dk-body');
  panel.append(head, subTabs(), wrap);

  if (_sub === 'orders' || _sub === 'dashboard') {
    clearTimeout(_rerankTimer);
    head.append(el('span', 'dk-pill', _sub === 'orders' ? ordersPill() : 'Dashboard'));
    if (_sub === 'orders') renderOrders(wrap); else renderDashboard(wrap);
    panel.scrollTop = scroll;
    return;
  }

  if (_sub === 'bulletin' && _arr.isOn()) wrap.append(_arr.bar());
  if (_state === 'idle' || _state === 'loading') { wrap.append(el('p', 'dk-note', 'Loading...')); return; }
  if (_state === 'failed') {
    wrap.append(el('p', 'dk-note', 'Not available right now.'), button('dk-btn', 'Try again', () => load(true)));
    return;
  }
  if (_state === 'empty') { wrap.append(el('p', 'dk-note', 'Nothing here yet. The list appears once the PC sends it.')); return; }
  if (_sub === 'bulletin') {
    clearTimeout(_rerankTimer);
    const need = openIds(_data).length;
    const logged = Math.max(doneList(_data).length, Number(_data.done_total) || 0);
    head.append(el('span', 'dk-pill' + (need ? '' : ' none'), need ? need + ' need you' : 'All clear'));
    const bbToast = toastNode();
    if (bbToast) wrap.append(bbToast);
    const prog = normalizeProgress(_data && _data.progress);
    try { setRule(ruleOf(_data)); } catch { /* the Den falls back to pictures only */ }
    if (_den && !creatureShown()) _den = false;
    if (_den) {
      try { wrap.replaceChildren(denNode(need, () => { _den = false; draw(); })); panel.scrollTop = 0; return; } catch { _den = false; }
    }
    const groups = [];
    try { const tile = tileNode(need, () => { _den = true; draw(); }); if (tile) groups.push({ id: 'creature', label: 'Creature', nodes: [tile] }); } catch { /* the Bulletin Board never depends on the creature */ }
    if (prog) {
      const rank = [progressBlock(prog)];
      if (revealWaiting()) rank.push(el('p', 'dk-note', revealWaiting() === 1 ? 'A picture is on its way.' : revealWaiting() + ' pictures are on their way.'));
      groups.push({ id: 'rank', label: 'Owner rank', nodes: rank });
    } else if (revealWaiting()) {
      groups.push({ id: 'rank', label: 'Pictures note', nodes: [el('p', 'dk-note', revealWaiting() === 1 ? 'A picture is on its way.' : revealWaiting() + ' pictures are on their way.')] });
    }
    const board = el('div');
    renderBulletin(board, [{ label: 'Cards that need you', value: String(need), note: 'on the Work Desk' }, { label: 'Done log', value: String(logged), note: 'cards finished' }]);
    const fixed = [];
    let last = null;
    Array.from(board.childNodes).forEach((n, i) => {
      if (i === 0) { last = { id: 'numbers', label: 'Numbers', nodes: [n] }; groups.push(last); }
      else if (n.className === 'bb-h') { last = { id: 'report:' + n.textContent, label: n.textContent, nodes: [n] }; groups.push(last); }
      else if (last && last.id !== 'numbers') last.nodes.push(n);
      else fixed.push(n);
    });
    wrap.append(..._arr.arrange(groups, fixed));
    _arr.restoreFocus();
    try { _stopMachines = watchMachines(wrap); } catch { /* the pictures stay stills */ }
    panel.scrollTop = scroll;
    return;
  }

  const items = itemsById(_data);
  const heldList = heldCards(_data);
  const ids = openIds(_data);
  if (!_openInit && ids.length) { _open.add(ids[0]); _openInit = true; }
  const mine = new Set(field('mine', []));
  const snoozed = new Set(field('snoozed', []));
  const stuckMap = field('stuck', {});
  const stuckMeta = normalizeStuckMeta(_data.stuck_meta);
  const repairXp = normalizeRepairXp(_data.repair_xp);
  const nowSecs = clockNow(_data, _loadedAt, Date.now());
  const kidsMap = field('children', {});
  const waitMap = field('waiting', {});
  const hints = field('hints', {});
  const a = age(_data);
  head.append(el('span', 'dk-pill' + (ids.length ? '' : ' none'), ids.length ? ids.length + ' need you' : 'All clear'));
  if (_refreshFailed) wrap.append(el('p', 'dk-stale', 'Could not refresh just now. This is the last list received.'));
  const oldNote = el('p', 'dk-stale dk-old', oldText(a));
  oldNote.hidden = !a.old;
  wrap.append(oldNote);

  const toast = toastNode();
  if (toast) wrap.append(toast);
  const rr = _data.rerank;
  if (rr && rr.line) {
    const n = el('div', 'dk-note2');
    n.append(el('span', '', rr.line), button('dk-link', 'Undo', undoRerank));
    wrap.append(n);
  }
  if (_data.rerank_in != null) wrap.append(el('p', 'dk-hold', `Your order holds. The rest re-ranks in about ${Math.max(1, Math.ceil(_data.rerank_in / 60))} min.`));
  const strip = _data.strip;
  if (strip && items.has(strip.id)) {
    const s = el('div', 'dk-strip');
    const t = el('div');
    t.append(el('b', '', 'Biggest unlock right now'), el('span', '', strip.text));
    s.append(t, button('dk-show', 'Show me', () => openCard(strip.id)));
    wrap.append(s);
  }
  if (!ids.length) wrap.append(el('p', 'dk-note', 'Nothing needs you right now.'));

  const make = (id, n, drag) => {
    const item = items.get(id);
    const ctx = {
      drag, items, stuckMap, repairXp, mine: mine.has(id), snoozed: snoozed.has(id), stuckNow: id in stuckMap ? { why: stuckMap[id], held: heldLine(field('held', {})[id]), status: stuckStatus(stuckMeta[id], nowSecs, (kidsMap[id] || []).length > 0) } : null,
      hint: hints[id], waiting: waitMap[id] || [], kids: visibleKids(kidsMap[id] || [], id in stuckMap),
    };
    try { return card(item, n, ctx); } catch (e) {
      console.warn('Desk card fell back to plain form:', id, e && e.message);
      try { return card(plainItem(item), n, ctx); } catch { return el('p', 'dk-note', 'This card could not be shown.'); }
    }
  };
  const loops = dashLoops();
  const buckets = tileBuckets(ids, items);
  wrap.append(placesMap(buckets, loops));
  if (_tile) wrap.append(tileHeader(_tile, loops));
  const view = viewFor(ids, items, _tile);
  const main = el('div', 'dk-main');
  view.slice(0, SHOWN).forEach(id => main.append(make(id, ids.indexOf(id) + 1, !_tile)));
  if (_tile && !view.length) main.append(el('p', 'dk-note', 'No cards on this tile right now.'));
  wrap.append(main);
  const bpList = normalizeBlueprints(_data && _data.feed && _data.feed.blueprints);
  if (view.length > SHOWN) {
    const more = el('details', 'dk-fold');
    more.open = _moreOpen;
    more.addEventListener('toggle', () => { _moreOpen = more.open; });
    more.append(el('summary', '', `Top ${SHOWN} shown, ${view.length - SHOWN} more folded`));
    view.slice(SHOWN).forEach(id => more.append(make(id, ids.indexOf(id) + 1, false)));
    wrap.append(more);
  }

  if (_tile) {
    const place = [...PLACES, BENCH].find(p => p.id === _tile);
    const ideas = place && placeIdeas(place, bpList);
    if (ideas) wrap.append(ideas);
  }

  if (heldList.length) wrap.append(heldStrip(heldList));
  if (!_tile) {
    const drawer = blueprintDrawer(bpList);
    if (drawer) wrap.append(drawer);
  }

  const answered = field('answered', []);
  if (answered.length) {
    const box = el('details', 'dk-fold dk-ans');
    box.open = _answeredOpen;
    box.addEventListener('toggle', () => { _answeredOpen = box.open; });
    box.append(el('summary', '', `Answered (${answered.length})`));
    answered.forEach(x => {
      const row = el('div', 'dk-donerow');
      row.append(el('span', '', x.title));
      row.append(el('small', '', [words(x.project), x.kind === 'done' ? 'Done' : x.choice, x.why].filter(Boolean).join(' · ')));
      row.append(button('dk-link', SLIDE_WORDS.undoAnswer, () => undoWithSlide(x.id, x.title, x.kind === 'done' ? 'Done' : x.choice, slideLabel('undoAnswer'), Number.isInteger(x.xp_earned) && x.xp_earned > 0)));
      box.append(row);
    });
    wrap.append(box);
  }

  const done = doneList(_data);
  if (done.length) {
    const box = el('details', 'dk-fold dk-done');
    const fresh = _lookBase ? done.filter(d => d.seen > _lookBase).length : 0;
    const total = Math.max(done.length, Number(_data.done_total) || 0);
    box.open = _doneOpen;
    box.append(el('summary', '', fresh ? `Done since you last looked (${fresh} new, ${total} logged)` : `Done log (${total})`));
    box.addEventListener('toggle', () => { _doneOpen = box.open; if (box.open && _data && _data.now) setLastLook(_data.now); });
    done.forEach(d => box.append(doneRow(d)));
    wrap.append(box);
  }
  panel.scrollTop = scroll;
  const again = typingId && panel.querySelector(`[data-id="${CSS.escape(typingId)}"] .dk-whyin`);
  if (again) again.focus();
  clearTimeout(_rerankTimer);
  if (_data.rerank_in != null) _rerankTimer = setTimeout(() => load(true), (Math.min(_data.rerank_in, RERANK_S) + 3) * 1000);
}

let _inflightP = Promise.resolve();

function load(force) {
  if (_inflight) {
    if (force) _inflightP = _inflightP.then(() => doLoad(true));
    return _inflightP;
  }
  _inflightP = doLoad(force);
  return _inflightP;
}

/** The server's ticks come in beside the ones this phone holds; ticks only this phone holds are queued to go; then the queue gets its tries. Never throws. */
function syncTicks(data) {
  const cards = data.feed.items.filter(i => i && i.status === 'open' && Array.isArray(i.steps) && i.steps.length).map(i => ({ id: String(i.id), ticks: [..._place.ticked(String(i.id))] }));
  _sync.reconcile(data.steps_done, cards).forEach(([id, n]) => tickNote(id, n, SERVER_HAS));   // he unticked it here, but the server had it: say so
  if (data.steps_done && typeof data.steps_done === 'object') {
    cards.forEach(c => { const have = _place.ticked(c.id); _sync.shown(c.id, have).forEach(n => { if (!have.has(n)) _place.setTick(c.id, n, true); }); });
  }
  _sync.flush().then(() => markUnsent(cards.map(c => c.id))).catch(() => {});
}

async function doLoad(force) {
  if (_inflight) return;
  if (!force && _state === 'ready' && Date.now() - _loadedAt < FRESH_MS) return;
  _inflight = true;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  if (_state !== 'ready') { _state = 'loading'; draw(); }
  try {
    const tok = _o.getToken();
    const res = await fetch(`${_o.apiBase}/api/station/desk`, { headers: { Authorization: 'Bearer ' + tok }, signal: ctl.signal });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    if (!data || typeof data !== 'object') throw new Error('shape');
    if (_o.getToken() !== tok) throw new Error('signed out meanwhile');
    _loadSeq++;
    _data = data;
    const prog = normalizeProgress(data.progress);
    syncLook(prog);
    try {
      const up = _rankMemory.check(prog);
      if (up) showRankUp(document, { ...up, mode: document.documentElement.dataset.mode, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, say: t => { if (!_toast || !_toast.undo) say(t); else setTimeout(() => say(t), TOAST_MS + 500); } });
    } catch { /* the moment is a nicety; the Desk must load */ }
    if (!_doneOpen) _lookBase = lastLook();
    _state = data.feed && Array.isArray(data.feed.items) ? 'ready' : 'empty';
    _loadedAt = Date.now();
    if (_state === 'ready') { try { const open = data.feed.items.filter(i => i && i.status === 'open').map(i => String(i.id)); _place.prune(open); _sync.prune(open); syncTicks(data); for (const k of [..._paidBefore]) if (!open.includes(k)) _paidBefore.delete(k); restorePlace(); } catch { /* his place is a nicety */ } }
    try { loadCreature(false).then(r => { if (r && _panel && _sub === LANDING_SUB) drawQuiet(); }); } catch { /* the Desk never depends on the creature */ }
    _refreshFailed = false;
  } catch {
    if (_state !== 'ready') _state = 'failed';
    else _refreshFailed = true;
  } finally {
    clearTimeout(timer);
    _inflight = false;
  }
  drawQuiet();
  applyPlaceScroll();
  _onData();
}

/** The Desk cards as small missions, for the Missions tab. */
export function deskMissions() { return _state === 'ready' ? deskRows(_data) : []; }

/** Load the list without drawing it on screen first (the Missions tab asks). */
export function preloadDesk(done) { _onData = done || (() => {}); load(false); }

/** The checked progress block of the last Desk read, or null. */
export function deskProgress() { return normalizeProgress(_data && _data.progress); }

/** Once per start: if he left a card open, open it again (the Work Desk, that card, its place in the list). The ticks come back with the card itself. */
function restorePlace() {
  if (_placeDone || _state !== 'ready') return;
  _placeDone = true;
  const ids = openIds(_data);
  const t = _sub === LANDING_SUB || _sub === 'desk' ? restoreTargetOf(_start, ids) : null;   // not if he has already gone to Orders or the Dashboard
  if (!t) return;
  const items = itemsById(_data);
  _sub = 'desk';
  _tile = tileAfterJump(null, items.get(t.id));
  _open.add(t.id);
  _openInit = true;
  if (viewFor(ids, items, _tile).indexOf(t.id) >= SHOWN) _moreOpen = true;
  _placeScroll = t;
}
function applyPlaceScroll() {
  const t = _placeScroll;
  if (!t || !_panel) return;
  _placeScroll = null;
  const put = () => {
    const n = _panel.querySelector(`[data-id="${CSS.escape(t.id)}"]`);
    const r = n && n.getBoundingClientRect ? n.getBoundingClientRect() : null;
    const pr = _panel.getBoundingClientRect();
    // the same place relative to the card (the list above it may be laid out a little differently now); the plain number only when the card cannot be measured
    _panel.scrollTop = r && Number.isFinite(t.rel) ? Math.max(0, _panel.scrollTop + (r.top - pr.top) + t.rel) : t.scroll;
    if (r && pr.height > 0 && n.scrollIntoView) {
      const q = n.getBoundingClientRect();
      if (q.bottom < pr.top || q.top > pr.bottom) n.scrollIntoView({ block: 'start' });   // still not on screen: at least show the card
    }
  };
  put();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(put);
}
let _scrollTimer = 0;
function saveScroll() {
  if (!_panel || !_placeDone || _sub !== 'desk' || _state !== 'ready' || !_panel.classList.contains('visible')) return;
  try {
    const open = _place.get().open;
    if (!open) return;
    const n = _panel.querySelector(`[data-id="${CSS.escape(open)}"]`);
    const rel = n && n.getBoundingClientRect ? _panel.getBoundingClientRect().top - n.getBoundingClientRect().top : null;
    _place.setScroll(_panel.scrollTop, rel);
  } catch { /* no memory is fine */ }
}
function watchPlace(panel) {
  panel.addEventListener('scroll', () => { clearTimeout(_scrollTimer); _scrollTimer = setTimeout(saveScroll, 250); }, { passive: true });
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (document.hidden) saveScroll(); });
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pagehide', saveScroll);
}

export function startArrange() {   // Settings starts Arrange mode; there is no start button on the tab
  _sub = LANDING_SUB; _den = false;
  _arr.start();
}

export function showDesk() {
  if (!_panel) _panel = document.getElementById('panel-desk');
  if (_state === 'ready' || _state === 'empty' || _sub === 'orders' || _sub === 'dashboard') draw();
  startTick();
  loadSub(false);
  pollReveals();
}

export function initDesk(panel, options) {
  _panel = panel;
  watchPlace(panel);
  _o = { ..._o, ...options };
  initReveal({ apiBase: _o.apiBase, getToken: _o.getToken, say: t => say(t), onChoice: () => invalidateGallery() });
  initGallery({ apiBase: _o.apiBase, getToken: _o.getToken, say: t => say(t) });
  initCreature({ apiBase: _o.apiBase, getToken: _o.getToken });
  initOrders({ apiBase: _o.apiBase, getToken: _o.getToken, openCard: jumpToCard, showOrders: () => { _sub = 'orders'; draw(); }, redraw: draw, unavailable: () => { if (_sub === 'orders') { _sub = 'desk'; load(true); draw(); } } });
  draw();
}
