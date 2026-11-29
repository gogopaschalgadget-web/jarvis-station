// cas-ticks.js - sends each step tick to the server and keeps the ticks that could not be sent until they can be.
// The tick always shows at once; a send that fails (offline, slow, refused) never changes what he sees and never blocks Done.
// Stored on the phone: card ids and step numbers only. No token, no card text. Storage missing or full means the memory lasts while the app is open.
// The step route also takes { id, index, state: 'off' }, an untick. An untick of a step the server holds is queued like a tick and sent in the same order as the waiting ticks, one at a time.
// An untick of a tick that never left the phone just clears it. Waiting ticks and unticks go out one after another, in the order he made them.
export const TICK_KEY = 'desk-tick-queue';
export const MAX_TRIES = 3;          // sends per tick per app load, the first one included
export const TICK_TIMEOUT_MS = 8000; // one send gives up after this long
export const DONE_WAIT_MS = 1500;    // Done waits at most this long for ticks that are waiting to go
const MAX_CARDS = 40;
const MAX_STEPS = 60;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

const emptyState = () => ({ v: 1, q: {}, un: {}, o: {}, s: [] });
const cleanMap = raw => {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of Object.keys(raw).slice(0, MAX_CARDS)) {
    if (!ID_RE.test(id) || !Array.isArray(raw[id])) continue;
    const idx = [...new Set(raw[id].filter(n => Number.isInteger(n) && n >= 0 && n < MAX_STEPS))].sort((a, b) => a - b);
    if (idx.length) out[id] = idx;
  }
  return out;
};
/** The order he made the waiting ticks and unticks in: [[card id, step number], ...] for a tick and [card id, step number, 'off'] for an untick, only entries that are really waiting, each once. */
const cleanSeq = (raw, q, o) => {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const p of raw.slice(0, MAX_CARDS * MAX_STEPS * 2)) {
    if (!Array.isArray(p) || (p.length !== 2 && !(p.length === 3 && p[2] === 'off'))) continue;
    const [id, n] = p;
    const off = p.length === 3;
    const map = off ? o : q;
    if (typeof id === 'string' && Array.isArray(map[id]) && map[id].includes(n) && !out.some(x => x[0] === id && x[1] === n && (x[2] === 'off') === off)) out.push(off ? [id, n, 'off'] : [id, n]);
  }
  return out;
};
/** What was stored, checked: anything off shape is dropped. */
export function cleanTickState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return emptyState();
  const q = cleanMap(raw.q);
  const o = cleanMap(raw.o);
  return { v: 1, q, un: cleanMap(raw.un), o, s: cleanSeq(raw.s, q, o) };
}

/** The one 422 the server sends for a tick that is only a matter of time: its words are "rewards are not available right now, try the step again later". */
export const retryLaterRefusal = (status, json) => status === 422 && !!json && typeof json.detail === 'string' && /try the step again later/i.test(json.detail);

/** A refusal that will not change by trying again (the card is not open, no such step, held), as opposed to offline, busy, signed out, a server fault, or "try the step again later". */
export const permanentRefusal = (status, json) => Number.isInteger(status) && status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status) && !retryLaterRefusal(status, json);

/** The step numbers the server says are ticked for one card, from the Desk read's `steps_done` ({ id: [numbers] }); a set (empty when it says nothing). */
export function serverTicks(stepsDone, id) {
  const a = stepsDone && typeof stepsDone === 'object' && !Array.isArray(stepsDone) && Object.prototype.hasOwnProperty.call(stepsDone, id) ? stepsDone[id] : null;
  return new Set(Array.isArray(a) ? a.filter(n => Number.isInteger(n) && n >= 0 && n < MAX_STEPS) : []);
}

/**
 * storage: localStorage or null. send(body): posts { id, index } to the step route and answers { ok, status, json }; it must give up by itself (timeout) and never throw.
 * onPaid(id, index, json): called once when the server accepts a tick, with its answer (xp_gained, rank_up).
 * onOff(id, index, outcome): called once when an untick has its answer. outcome.kind is 'done' (the server unticked it; outcome.json is its answer), 'old' (an older server took it for a tick and did not untick it)
 * or 'refused' (a plain refusal: outcome.detail is the server's words, outcome.ticked says whether the server still holds the step).
 */
export function makeTickSync(storage, send, onPaid, onOff) {
  let mem = emptyState();
  let generation = 0;               // sign-out moves it on: a late answer then changes nothing
  const server = new Map();         // card id -> Set of steps the server holds, from the last Desk read and from answers
  const tries = new Map();          // "id|index" -> sends made in this app load
  const inflight = new Map();       // "id|index" -> the promise of the send going now
  const dead = new Set();           // refused for good in this load
  const attempted = new Set();      // "id|index" sent at least once in this load (a retry round does not forget it)
  const going = new Set();          // "id|index" ticked just now whose send is about to start or is running
  const sentOk = new Set();         // "id|index" the server accepted in this load
  let chain = Promise.resolve();    // waiting ticks go out one at a time through this
  const load = () => {
    try { const s = storage && storage.getItem(TICK_KEY); if (s) mem = cleanTickState(JSON.parse(s)); } catch { /* unreadable: keep memory */ }
    return mem;
  };
  const save = () => { try { if (storage) storage.setItem(TICK_KEY, JSON.stringify(mem)); } catch { /* full or blocked */ } };
  const has = (map, id, i) => Array.isArray(map[id]) && map[id].includes(i);
  const put = (map, id, i) => { const s = new Set(map[id] || []); s.add(i); map[id] = [...s].sort((a, b) => a - b); };
  const drop = (map, id, i) => { const s = new Set(map[id] || []); s.delete(i); if (s.size) map[id] = [...s].sort((a, b) => a - b); else delete map[id]; };
  const qput = (id, i) => { put(mem.q, id, i); if (!mem.s.some(p => p[0] === id && p[1] === i && p[2] !== 'off')) mem.s.push([id, i]); };
  const qdrop = (id, i) => { drop(mem.q, id, i); mem.s = mem.s.filter(p => !(p[0] === id && p[1] === i && p[2] !== 'off')); };
  const odrop = (id, i) => { drop(mem.o, id, i); mem.s = mem.s.filter(p => !(p[0] === id && p[1] === i && p[2] === 'off')); };
  const order = () => {
    const out = mem.s.filter(p => has(p[2] === 'off' ? mem.o : mem.q, p[0], p[1]));
    for (const id of Object.keys(mem.q)) for (const i of mem.q[id]) if (!out.some(p => p[0] === id && p[1] === i && p[2] !== 'off')) out.push([id, i]);
    for (const id of Object.keys(mem.o)) for (const i of mem.o[id]) if (!out.some(p => p[0] === id && p[1] === i && p[2] === 'off')) out.push([id, i, 'off']);
    return out;
  };
  const keyOf = (id, i, op) => (op === 'off' ? 'off:' : '') + id + '|' + i;
  const okStep = (id, i) => ID_RE.test(String(id)) && Number.isInteger(i) && i >= 0 && i < MAX_STEPS;
  const learn = (id, list) => { const s = server.get(id) || new Set(); list.forEach(n => s.add(n)); server.set(id, s); };

  /** An untick has its answer. */
  function settleOff(id, i, res) {
    const tkey = keyOf(id, i);
    const json = res && res.json && typeof res.json === 'object' ? res.json : {};
    const list = Array.isArray(json.steps_done) ? json.steps_done.filter(n => Number.isInteger(n)) : null;
    const told = outcome => { if (typeof onOff === 'function') { try { onOff(id, i, outcome); } catch { /* a line on screen never undoes anything */ } } };
    const forgetTick = () => { sentOk.delete(tkey); attempted.delete(tkey); tries.delete(tkey); dead.delete(tkey); };
    const okey = keyOf(id, i, 'off');
    if (res && (res.ok || permanentRefusal(res.status, json))) tries.delete(okey);   // an answer settles this untick: the next one starts with fresh tries
    if (res && res.ok) {
      odrop(id, i);
      if (json.unticked === true) {
        server.set(id, new Set(list || [...(server.get(id) || [])].filter(n => n !== i)));
        if (list) for (const k of [...sentOk]) { const at = k.lastIndexOf('|'); if (k.slice(0, at) === id && !list.includes(Number(k.slice(at + 1)))) sentOk.delete(k); }   // the answer is the server's word on every step of this card
        forgetTick(); save();
        told({ kind: 'done', json });
      } else {   // an older server took it for a tick: the step is still ticked there
        drop(mem.un, id, i);
        learn(id, [i, ...(list || [])]); save();
        told({ kind: 'old', json });
      }
      return true;
    }
    if (res && permanentRefusal(res.status, json)) {
      odrop(id, i);
      const detail = typeof json.detail === 'string' ? json.detail : '';
      const ticked = !/not ticked/i.test(detail);   // "that step is not ticked": the server holds it unticked already
      if (ticked) drop(mem.un, id, i); else { const s = new Set(server.get(id) || []); s.delete(i); server.set(id, s); forgetTick(); }
      save();
      told({ kind: 'refused', detail, ticked });
      return true;
    }
    return false;
  }

  function attempt(id, i, op) {
    const off = op === 'off';
    const key = keyOf(id, i, op);
    if (inflight.has(key)) return inflight.get(key);   // never a second send while one is going
    if (dead.has(key) || (tries.get(key) || 0) >= MAX_TRIES) return Promise.resolve(false);
    tries.set(key, (tries.get(key) || 0) + 1);
    attempted.add(key);
    const gen = generation;
    const p = (async () => {
      let res;
      try { res = await send(off ? { id, index: i, state: 'off' } : { id, index: i }); } catch { res = { ok: false, status: 0, json: {} }; }
      inflight.delete(key);
      if (gen !== generation) return false;
      load();
      if (off) return settleOff(id, i, res);
      if (res && res.ok) {
        qdrop(id, i); save();
        learn(id, [i, ...(res.json && Array.isArray(res.json.steps_done) ? res.json.steps_done.filter(n => Number.isInteger(n)) : [])]);
        sentOk.add(key);
        if (typeof onPaid === 'function') { try { onPaid(id, i, res.json || {}); } catch { /* a line on screen never undoes a tick */ } }
        return true;
      }
      if (res && permanentRefusal(res.status, res.json)) { qdrop(id, i); save(); dead.add(key); }
      return false;
    })();
    inflight.set(key, p);
    return p;
  }

  /** One pass over the waiting ticks in the order he ticked them, one at a time. A send that fails for a reason that may pass (offline, slow, try later) stops the pass, so a later tick never goes ahead of an earlier one. */
  async function runQueue(onlyId) {
    load();
    for (const [id, i, op] of order()) {
      if (onlyId && id !== onlyId) continue;
      load();
      const key = keyOf(id, i, op);
      if (!has(op === 'off' ? mem.o : mem.q, id, i) || dead.has(key) || (tries.get(key) || 0) >= MAX_TRIES) continue;
      const sent = await attempt(id, i, op);
      if (!sent && !dead.has(key)) break;
    }
  }
  const drain = onlyId => { chain = chain.then(() => runQueue(onlyId), () => runQueue(onlyId)); return chain; };

  const sync = {
    /** He ticked a step: queued first (so it survives a closed app), then sent. The returned promise is for tests; the card never waits for it. */
    tick(id, i) {
      if (!okStep(id, i)) return Promise.resolve(false);
      load();
      if (has(mem.o, id, i) && !inflight.has(keyOf(id, i, 'off'))) {   // an untick still waiting is cancelled: the server never took the tick back, so there is nothing to send
        odrop(id, i); drop(mem.un, id, i); save();
        return Promise.resolve(true);
      }
      qput(id, i); drop(mem.un, id, i);
      if (Object.keys(mem.q).length > MAX_CARDS) { const gone = Object.keys(mem.q).find(k => k !== id); delete mem.q[gone]; mem.s = mem.s.filter(p => p[0] !== gone); }
      save();
      const key = keyOf(id, i);
      going.add(key);
      return drain().then(() => { going.delete(key); return sentOk.has(key); });
    },
    /** He unticked. A step the server holds (an answer accepted it, or a Desk read says so) gets an untick sent: { kept: false, queued: true, done } where done settles when the pass is over.
     *  A tick that is in the air ('air') or was sent with no accepted answer yet ('waiting') stays ticked: { kept: true, why }.
     *  A tick that never left the phone is cleared (and the phone remembers it): { kept: false }. */
    untick(id, i) {
      if (!okStep(id, i)) return { kept: false };
      load();
      const key = keyOf(id, i);
      if ((server.get(id) || new Set()).has(i) || sentOk.has(key)) {   // the server holds it: the untick is queued and sent in order
        put(mem.un, id, i); put(mem.o, id, i);
        if (!mem.s.some(p => p[0] === id && p[1] === i && p[2] === 'off')) mem.s.push([id, i, 'off']);
        save();
        return { kept: false, queued: true, done: drain().then(() => true) };
      }
      if (going.has(key) || inflight.has(key)) return { kept: true, why: 'air' };
      if (attempted.has(key) && !dead.has(key)) return { kept: true, why: 'waiting' };
      qdrop(id, i); put(mem.un, id, i); save();
      return { kept: false };
    },
    /** The steps that show ticked for a card: what this phone holds, less what he unticked here, plus what the server holds (the server's ticks always show). */
    shown(id, local) {
      load();
      const s = new Set(local || []);
      (mem.un[id] || []).forEach(n => s.delete(n));
      (server.get(id) || new Set()).forEach(n => s.add(n));
      (mem.o[id] || []).forEach(n => { if (has(mem.un, id, n)) s.delete(n); });   // an untick waiting to go: the step shows unticked although the server still holds it
      return s;
    },
    /** A Desk read arrived: take the server's state, and queue the ticks this phone holds that the server does not (ticks made before they were sent, or by an older build).
     *  A step the server accepted during this load counts as held even when this read began before it landed, so it is never sent twice.
     *  cards: [{ id, ticks }] for the open cards with steps, ticks being the numbers this phone holds. Only when the read carries `steps_done` at all.
     *  Answers the steps he unticked here that the server turns out to hold: [[card id, step number], ...], so the screen can say why the box ticked again. */
    reconcile(stepsDone, cards) {
      if (!stepsDone || typeof stepsDone !== 'object' || Array.isArray(stepsDone)) return [];
      load();
      server.clear();
      const flipped = [];
      for (const c of cards || []) {
        const held = serverTicks(stepsDone, c.id);
        for (const k of sentOk) { const at = k.lastIndexOf('|'); if (k.slice(0, at) === c.id) held.add(Number(k.slice(at + 1))); }
        server.set(c.id, held);
        held.forEach(n => { qdrop(c.id, n); if (has(mem.un, c.id, n) && !has(mem.o, c.id, n)) { drop(mem.un, c.id, n); flipped.push([c.id, n]); } });   // the server has it: nothing left to send
        for (const n of c.ticks || []) if (!held.has(n) && !has(mem.un, c.id, n) && okStep(c.id, n)) qput(c.id, n);
      }
      save();
      return flipped;
    },
    /** Ticks held on the phone for a card, not yet confirmed. */
    queued(id) { return new Set(load().q[id] || []); },
    /** The cards that have ticks waiting to be sent. */
    queuedCards() { load(); return [...new Set([...Object.keys(mem.q), ...Object.keys(mem.o)])]; },
    /** The unticks waiting to be sent for a card. */
    queuedOff(id) { return new Set(load().o[id] || []); },
    /** True when the server holds this tick: a Desk read says so, or it accepted the send in this load. */
    held(id, i) { return (server.get(id) || new Set()).has(i) || sentOk.has(keyOf(id, i)); },
    /** Send what is waiting, at most MAX_TRIES per tick per load. Never throws. */
    async flush(onlyId) { await drain(onlyId); },
    /** The network is back: every waiting tick gets a fresh set of tries (not the ones the server refused for good), then the queue goes out in order. */
    async retryAll() { tries.clear(); await drain(); },
    /** Before Done: give the card's waiting ticks a short, fixed chance to reach the server first, then go on whatever happened. */
    async settle(id, ms = DONE_WAIT_MS) {
      load();
      const mine = [...inflight.keys()].some(k => k.replace(/^off:/, '').startsWith(id + '|'));
      if (!(mem.q[id] || []).length && !(mem.o[id] || []).length && !mine) return;
      let timer = 0;
      const wait = new Promise(r => { timer = setTimeout(r, ms); });
      await Promise.race([drain().catch(() => {}), wait]);
      clearTimeout(timer);
    },
    /** The card is finished: forget its queue and its untick marks. */
    clearCard(id) { load(); delete mem.q[id]; delete mem.un[id]; delete mem.o[id]; mem.s = mem.s.filter(p => p[0] !== id); server.delete(id); save(); },
    /** Drop what belongs to cards that are not open any more. Call only with a real, complete list. */
    prune(openIds) {
      load();
      const keep = new Set(openIds || []);
      let changed = false;
      for (const m of [mem.q, mem.un, mem.o]) for (const id of Object.keys(m)) if (!keep.has(id)) { delete m[id]; changed = true; }
      mem.s = mem.s.filter(p => keep.has(p[0]));
      for (const id of [...server.keys()]) if (!keep.has(id)) server.delete(id);
      if (changed) save();
    },
    /** Sign-out: everything goes, and any send still in the air changes nothing when it lands. */
    forget() {
      generation++; mem = emptyState(); server.clear(); tries.clear(); inflight.clear(); dead.clear(); sentOk.clear(); going.clear(); attempted.clear();
      try { if (storage) storage.removeItem(TICK_KEY); } catch { /* nothing to forget */ }
    },
    /** For tests: sends made so far for one tick in this load. */
    triesFor(id, i) { return tries.get(keyOf(id, i)) || 0; },
  };
  return sync;
}
