// cas-ticks.js - sends each step tick to the server and keeps the ticks that could not be sent until they can be.
// The tick always shows at once; a send that fails (offline, slow, refused) never changes what he sees and never blocks Done.
// Stored on the phone: card ids and step numbers only. No token, no card text. Storage missing or full means the memory lasts while the app is open.
// The server has a tick route but no untick: an untick is phone only (the phone remembers it so the box does not jump back).
export const TICK_KEY = 'desk-tick-queue';
export const MAX_TRIES = 3;          // sends per tick per app load, the first one included
export const TICK_TIMEOUT_MS = 8000; // one send gives up after this long
export const DONE_WAIT_MS = 1500;    // Done waits at most this long for ticks that are waiting to go
const MAX_CARDS = 40;
const MAX_STEPS = 60;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

const emptyState = () => ({ v: 1, q: {}, un: {} });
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
/** What was stored, checked: anything off shape is dropped. */
export function cleanTickState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return emptyState();
  return { v: 1, q: cleanMap(raw.q), un: cleanMap(raw.un) };
}

/** A refusal that will not change by trying again (the card is not open, no such step, held), as opposed to offline, busy, signed out or a server fault. */
export const permanentRefusal = status => Number.isInteger(status) && status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

/** The step numbers the server says are ticked for one card, from the Desk read's `steps_done` ({ id: [numbers] }); a set (empty when it says nothing). */
export function serverTicks(stepsDone, id) {
  const a = stepsDone && typeof stepsDone === 'object' && !Array.isArray(stepsDone) && Object.prototype.hasOwnProperty.call(stepsDone, id) ? stepsDone[id] : null;
  return new Set(Array.isArray(a) ? a.filter(n => Number.isInteger(n) && n >= 0 && n < MAX_STEPS) : []);
}

/**
 * storage: localStorage or null. send(body): posts { id, index } to the step route and answers { ok, status, json }; it must give up by itself (timeout) and never throw.
 */
export function makeTickSync(storage, send) {
  let mem = emptyState();
  let generation = 0;               // sign-out moves it on: a late answer then changes nothing
  const server = new Map();         // card id -> Set of steps the server holds, from the last Desk read and from answers
  const tries = new Map();          // "id|index" -> sends made in this app load
  const inflight = new Map();       // "id|index" -> the promise of the send going now
  const dead = new Set();           // refused for good in this load
  const load = () => {
    try { const s = storage && storage.getItem(TICK_KEY); if (s) mem = cleanTickState(JSON.parse(s)); } catch { /* unreadable: keep memory */ }
    return mem;
  };
  const save = () => { try { if (storage) storage.setItem(TICK_KEY, JSON.stringify(mem)); } catch { /* full or blocked */ } };
  const has = (map, id, i) => Array.isArray(map[id]) && map[id].includes(i);
  const put = (map, id, i) => { const s = new Set(map[id] || []); s.add(i); map[id] = [...s].sort((a, b) => a - b); };
  const drop = (map, id, i) => { const s = new Set(map[id] || []); s.delete(i); if (s.size) map[id] = [...s].sort((a, b) => a - b); else delete map[id]; };
  const keyOf = (id, i) => id + '|' + i;
  const okStep = (id, i) => ID_RE.test(String(id)) && Number.isInteger(i) && i >= 0 && i < MAX_STEPS;
  const learn = (id, list) => { const s = server.get(id) || new Set(); list.forEach(n => s.add(n)); server.set(id, s); };

  function attempt(id, i) {
    const key = keyOf(id, i);
    if (inflight.has(key)) return inflight.get(key);   // never a second send while one is going
    if (dead.has(key) || (tries.get(key) || 0) >= MAX_TRIES) return Promise.resolve(false);
    tries.set(key, (tries.get(key) || 0) + 1);
    const gen = generation;
    const p = (async () => {
      let res;
      try { res = await send({ id, index: i }); } catch { res = { ok: false, status: 0, json: {} }; }
      inflight.delete(key);
      if (gen !== generation) return false;
      load();
      if (res && res.ok) {
        drop(mem.q, id, i); save();
        learn(id, res.json && Array.isArray(res.json.steps_done) ? res.json.steps_done.filter(n => Number.isInteger(n)) : [i]);
        return true;
      }
      if (res && permanentRefusal(res.status)) { drop(mem.q, id, i); save(); dead.add(key); }
      return false;
    })();
    inflight.set(key, p);
    return p;
  }

  const sync = {
    /** He ticked a step: queued first (so it survives a closed app), then sent. The returned promise is for tests; the card never waits for it. */
    tick(id, i) {
      if (!okStep(id, i)) return Promise.resolve(false);
      load(); put(mem.q, id, i); drop(mem.un, id, i);
      if (Object.keys(mem.q).length > MAX_CARDS) delete mem.q[Object.keys(mem.q).find(k => k !== id)];
      save();
      return attempt(id, i);
    },
    /** He unticked: nothing is sent (the server cannot take a tick back); a tick still waiting to go is dropped; the phone remembers the untick. */
    untick(id, i) {
      if (!okStep(id, i)) return;
      load(); drop(mem.q, id, i); put(mem.un, id, i); save();
    },
    /** The steps that show ticked for a card: what this phone holds plus what the server holds, less what he unticked here. */
    shown(id, local) {
      load();
      const s = new Set([...(local || []), ...(server.get(id) || [])]);
      (mem.un[id] || []).forEach(n => s.delete(n));
      return s;
    },
    /** A Desk read arrived: take the server's state, and queue the ticks this phone holds that the server does not (ticks made before they were sent, or by an older build).
     *  cards: [{ id, ticks }] for the open cards with steps, ticks being the numbers this phone holds. Only when the read carries `steps_done` at all. */
    reconcile(stepsDone, cards) {
      if (!stepsDone || typeof stepsDone !== 'object' || Array.isArray(stepsDone)) return;
      load();
      server.clear();
      for (const c of cards || []) {
        const held = serverTicks(stepsDone, c.id);
        server.set(c.id, held);
        held.forEach(n => drop(mem.q, c.id, n));   // the server has it: nothing left to send
        for (const n of c.ticks || []) if (!held.has(n) && !has(mem.un, c.id, n) && okStep(c.id, n)) put(mem.q, c.id, n);
      }
      save();
    },
    /** Ticks held on the phone for a card, not yet confirmed. */
    queued(id) { return new Set(load().q[id] || []); },
    /** Send what is waiting, at most MAX_TRIES per tick per load. Never throws. */
    async flush(onlyId) {
      load();
      const jobs = [];
      for (const id of Object.keys(mem.q)) if (!onlyId || id === onlyId) for (const i of mem.q[id]) jobs.push(attempt(id, i));
      await Promise.all(jobs);
    },
    /** Before Done: give the card's waiting ticks a short, fixed chance to reach the server first, then go on whatever happened. */
    async settle(id, ms = DONE_WAIT_MS) {
      load();
      const mine = [...inflight.entries()].filter(([k]) => k.startsWith(id + '|')).map(([, p]) => p);
      if (!(mem.q[id] || []).length && !mine.length) return;
      const sends = [...(mem.q[id] || []).map(i => attempt(id, i)), ...mine];
      let timer = 0;
      const wait = new Promise(r => { timer = setTimeout(r, ms); });
      await Promise.race([Promise.all(sends).catch(() => {}), wait]);
      clearTimeout(timer);
    },
    /** The card is finished: forget its queue and its untick marks. */
    clearCard(id) { load(); delete mem.q[id]; delete mem.un[id]; server.delete(id); save(); },
    /** Drop what belongs to cards that are not open any more. Call only with a real, complete list. */
    prune(openIds) {
      load();
      const keep = new Set(openIds || []);
      let changed = false;
      for (const m of [mem.q, mem.un]) for (const id of Object.keys(m)) if (!keep.has(id)) { delete m[id]; changed = true; }
      for (const id of [...server.keys()]) if (!keep.has(id)) server.delete(id);
      if (changed) save();
    },
    /** Sign-out: everything goes, and any send still in the air changes nothing when it lands. */
    forget() {
      generation++; mem = emptyState(); server.clear(); tries.clear(); inflight.clear(); dead.clear();
      try { if (storage) storage.removeItem(TICK_KEY); } catch { /* nothing to forget */ }
    },
    /** For tests: sends made so far for one tick in this load. */
    triesFor(id, i) { return tries.get(keyOf(id, i)) || 0; },
  };
  return sync;
}
