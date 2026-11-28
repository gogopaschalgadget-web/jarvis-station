import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTickSync, cleanTickState, permanentRefusal, serverTicks, TICK_KEY, MAX_TRIES, TICK_TIMEOUT_MS, DONE_WAIT_MS } from '../js/cas-ticks.js';
import { doneTapLine, whyLine, promiseTag } from '../js/cas-effort.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const memStorage = (seed = {}) => { const m = { ...seed }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const ok = (steps_done = []) => ({ ok: true, status: 200, json: { ok: true, steps_done } });
const fail = status => ({ ok: false, status, json: {} });
const rig = (answer = () => ok()) => { const sent = []; const send = async b => { sent.push(b); return answer(b, sent.length); }; return { sent, send }; };

test('a tick is sent to the step route with the card id and the step number, and leaves the queue when the server answers', async () => {
  const st = memStorage(); const { sent, send } = rig(b => ok([b.index]));
  const s = makeTickSync(st, send);
  assert.equal(await s.tick('card-1', 2), true);
  assert.deepEqual(sent, [{ id: 'card-1', index: 2 }]);
  assert.equal(s.queued('card-1').size, 0);
  assert.deepEqual([...s.shown('card-1', new Set([2]))], [2]);
});

test('the tick is queued on the phone before it is sent, so a closed app keeps it', async () => {
  const st = memStorage(); let release; const gate = new Promise(r => { release = r; });
  const s = makeTickSync(st, async () => { await gate; return ok(); });
  const p = s.tick('card-1', 0);
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]).q, { 'card-1': [0] }, 'stored while the send is still in the air');
  release(); await p;
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]).q, {});
});

test('untick sends nothing (the server has no untick), drops a tick still waiting, and the phone remembers it', async () => {
  const st = memStorage(); const { sent, send } = rig(() => fail(0));
  const s = makeTickSync(st, send);
  await s.tick('c', 1);
  assert.deepEqual([...s.queued('c')], [1]);
  s.untick('c', 1);
  assert.equal(s.queued('c').size, 0);
  assert.equal(sent.length, 1, 'no send for the untick');
  await s.flush();
  assert.equal(sent.length, 1, 'the unticked step is never sent later');
  assert.equal(s.shown('c', new Set()).has(1), false);
});

test('an untick of a step the server already holds stays unticked on the phone after a new Desk read', () => {
  const s = makeTickSync(memStorage(), rig().send);
  const cards = [{ id: 'c', ticks: [] }];
  s.reconcile({ c: [0, 1] }, cards);
  assert.deepEqual([...s.shown('c', new Set())].sort(), [0, 1]);
  s.untick('c', 1);
  s.reconcile({ c: [0, 1] }, cards);
  assert.deepEqual([...s.shown('c', new Set())], [0]);
});

test('offline: the tick stays shown and queued; three tries at most per load, then no more until the app is opened again', async () => {
  const st = memStorage(); let up = false; const { sent, send } = rig(() => (up ? ok() : fail(0)));
  const s = makeTickSync(st, send);
  await s.tick('c', 3);
  assert.deepEqual([...s.shown('c', new Set([3]))], [3], 'still shown');
  await s.flush();
  await s.flush();
  await s.flush(); await s.flush();
  assert.equal(sent.length, MAX_TRIES);
  assert.equal(MAX_TRIES, 3);
  assert.equal(s.triesFor('c', 3), 3);
  assert.deepEqual([...s.queued('c')], [3], 'kept for the next load');
  const next = makeTickSync(st, send);
  up = true;
  await next.flush();
  assert.equal(sent.length, MAX_TRIES + 1);
  assert.equal(next.queued('c').size, 0);
});

test('a success on a later try clears the tick from the queue', async () => {
  const st = memStorage(); let n = 0; const { send } = rig(() => (++n < 2 ? fail(500) : ok()));
  const s = makeTickSync(st, send);
  await s.tick('c', 0); assert.equal(s.queued('c').size, 1);
  await s.flush(); assert.equal(s.queued('c').size, 0);
});

test('a refusal that will not change (card not open, no such step, held) drops the tick from the queue and is not retried in this load', async () => {
  const st = memStorage(); const { sent, send } = rig(() => fail(422));
  const s = makeTickSync(st, send);
  await s.tick('c', 0);
  assert.equal(s.queued('c').size, 0);
  await s.flush();
  assert.equal(sent.length, 1);
  assert.equal(permanentRefusal(422), true);
  for (const t of [0, 401, 403, 408, 429, 500, 503]) assert.equal(permanentRefusal(t), false, String(t));
});

test('no double send: the same tick tapped twice, or found again by a Desk read while it is in the air, goes out once', async () => {
  const st = memStorage(); let release; const gate = new Promise(r => { release = r; });
  const sent = []; const s = makeTickSync(st, async b => { sent.push(b); await gate; return ok([b.index]); });
  const a = s.tick('c', 4); const b = s.tick('c', 4);
  s.reconcile({}, [{ id: 'c', ticks: [4] }]);
  const f = s.flush();
  release(); await Promise.all([a, b, f]);
  assert.equal(sent.length, 1);
});

test('a tick the server already holds is not sent again; a tick only this phone holds (made before this build) is queued and sent', async () => {
  const { sent, send } = rig(b => ok([b.index]));
  const s = makeTickSync(memStorage(), send);
  s.reconcile({ c: [0] }, [{ id: 'c', ticks: [0, 2] }]);
  assert.deepEqual([...s.queued('c')], [2]);
  await s.flush();
  assert.deepEqual(sent, [{ id: 'c', index: 2 }]);
});

test('a Desk read without steps_done (rewards off or a failed part) queues nothing and does not guess that the server holds none', () => {
  const s = makeTickSync(memStorage(), rig().send);
  s.reconcile(undefined, [{ id: 'c', ticks: [1] }]);
  s.reconcile(null, [{ id: 'c', ticks: [1] }]);
  s.reconcile([1], [{ id: 'c', ticks: [1] }]);
  assert.equal(s.queued('c').size, 0);
});

test('on open the ticks are the server state merged with the ones still queued on the phone', () => {
  const st = memStorage({ [TICK_KEY]: JSON.stringify({ v: 1, q: { c: [5] }, un: {} }) });
  const s = makeTickSync(st, rig().send);
  s.reconcile({ c: [0, 1] }, [{ id: 'c', ticks: [5] }]);
  assert.deepEqual([...s.shown('c', new Set([5]))].sort((a, b) => a - b), [0, 1, 5]);
  assert.deepEqual([...serverTicks({ c: [0, 1, 'x', -1, 99] }, 'c')], [0, 1]);
  assert.equal(serverTicks(null, 'c').size, 0);
});

test('Done is never blocked: a send that hangs holds Done for the short fixed wait at most, a failing one for no time, and no queue means no wait', async () => {
  const hang = makeTickSync(memStorage(), () => new Promise(() => {}));
  hang.tick('c', 0).catch(() => {});
  const t0 = Date.now(); await hang.settle('c', 60);
  const took = Date.now() - t0;
  assert.ok(took >= 50 && took < 400, 'waited about the limit, no more: ' + took);
  assert.ok(DONE_WAIT_MS <= 2000, 'the real limit is short');
  const bad = makeTickSync(memStorage(), async () => fail(0)); await bad.tick('c', 0);
  const t1 = Date.now(); await bad.settle('c', 500); assert.ok(Date.now() - t1 < 100);
  const none = makeTickSync(memStorage(), rig().send);
  const t2 = Date.now(); await none.settle('c', 500); assert.ok(Date.now() - t2 < 100);
  const thrower = makeTickSync(memStorage(), async () => { throw new Error('boom'); });
  await thrower.tick('c', 0); await thrower.settle('c', 50);
});

test('Done sends the waiting ticks of that card first when it can, so the server log shows them as ticked', async () => {
  const { sent, send } = rig(b => ok([b.index]));
  const s = makeTickSync(memStorage(), send);
  s.reconcile({}, [{ id: 'c', ticks: [0, 1] }]);
  await s.settle('c', 500);
  assert.deepEqual(sent.map(b => b.index).sort(), [0, 1]);
});

test('finishing a card clears its queue and unticks; pruning drops cards that are not open', async () => {
  const st = memStorage(); const s = makeTickSync(st, async () => fail(0));
  await s.tick('a', 0); await s.tick('b', 1); s.untick('b', 2);
  s.clearCard('a');
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: { b: [1] }, un: { b: [2] } });
  s.prune(['zzz']);
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: {}, un: {} });
});

test('sign-out clears the queue and the memory; a send still in the air changes nothing when it lands', async () => {
  const st = memStorage(); let release; const gate = new Promise(r => { release = r; });
  const s = makeTickSync(st, async () => { await gate; return ok([0]); });
  const p = s.tick('c', 0);
  s.forget();
  assert.equal(TICK_KEY in st.m, false);
  release(); await p;
  assert.equal(TICK_KEY in st.m, false, 'the late answer did not write the queue back');
  assert.equal(s.shown('c', new Set()).size, 0, 'and the server state it carried was not kept');
});

test('nothing secret is stored: only card ids and step numbers, checked on read, and the send gets no token from this module', async () => {
  const st = memStorage(); const { send, sent } = rig(() => fail(0));
  const s = makeTickSync(st, send);
  await s.tick('card-9', 7);
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: { 'card-9': [7] }, un: {} });
  assert.deepEqual(Object.keys(sent[0]).sort(), ['id', 'index']);
  const dirty = cleanTickState({ v: 1, q: { 'ok-1': [1, 1, 2, -1, 'x', 99], '<b>bad</b>': [1], tok: 'abc' }, un: [1], token: 'secret' });
  assert.deepEqual(dirty, { v: 1, q: { 'ok-1': [1, 2] }, un: {} });
  for (const bad of [null, 5, 'x', [], { v: 2 }]) assert.deepEqual(cleanTickState(bad), { v: 1, q: {}, un: {} });
  assert.doesNotMatch(read('js/cas-ticks.js'), /getToken|Authorization|Bearer/);
});

test('storage that throws or is missing means no memory and no error', async () => {
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  const s = makeTickSync(bad, rig().send);
  assert.equal(await s.tick('c', 0), true);
  s.untick('c', 1); s.clearCard('c'); s.prune([]); s.forget();
  const none = makeTickSync(null, rig().send);
  assert.equal(await none.tick('c', 0), true);
});

test('the Desk wiring: every tick and untick goes through the sync, the send has a time limit and uses the step route, Done only waits the short fixed time, sign-out and finish clear it', () => {
  const desk = read('js/cas-desk.js'); const app = read('js/app.js'); const sw = read('sw.js');
  assert.match(desk, /import \{ makeTickSync, TICK_TIMEOUT_MS, serverTicks \} from '\.\/cas-ticks\.js\?v=cas\d+'/);
  assert.match(desk, /\/api\/station\/desk\/step/);
  assert.match(desk, /new AbortController\(\)/);
  assert.match(desk, /setTimeout\(\(\) => \{ try \{ if \(ctl\) ctl\.abort\(\)/);
  assert.match(desk, /_place\.setTick\(cardId, index, now\);/);
  assert.match(desk, /if \(now\) _sync\.tick\(cardId, index\)\.catch\(\(\) => \{\}\); else _sync\.untick\(cardId, index\);/);
  assert.match(desk, /if \(kind === 'done'\) \{ try \{ await _sync\.settle\(id\); \} catch/);
  assert.match(desk, /_place\.clearCard\(id\); _sync\.clearCard\(id\);/);
  assert.match(desk, /_sync\.prune\(open\); syncTicks\(data\);/);
  assert.match(desk, /_sync\.reconcile\(data\.steps_done, cards\);/);
  assert.match(desk, /window\.addEventListener\('online', \(\) => \{ try \{ _sync\.flush\(\);/);
  assert.match(desk, /try \{ _sync\.forget\(\); \}/);
  assert.match(app, /try \{ forgetPlace\(\); \}/, 'sign-out calls forgetPlace, which also forgets the ticks');
  assert.ok(sw.includes("'js/cas-ticks.js'"), 'the new module is in the offline list');
  assert.equal(TICK_TIMEOUT_MS, 8000);
});

test('the tag follows the server: "up to N XP" only while the server says up_to, plain "N XP" when it does not; the tap text matches', () => {
  const p = upTo => ({ xp: 60, upTo, rule: 'old', picture: 'common' });
  assert.equal(promiseTag(null, p(true), 'old'), 'up to 60 XP');
  assert.equal(promiseTag(null, p(false), 'old'), '60 XP');
  assert.match(whyLine(null, p(true)), /Finishing every step pays the most/);
  assert.match(whyLine(null, p(false)), /Tapping Done pays all of it/);
  assert.doesNotMatch(whyLine(null, p(false)), /Finishing every step/);
});

test('the Done log says how many steps the Done tap marked done, only when the row carries a count', () => {
  assert.equal(doneTapLine({ steps_done_by_tap: 3 }), '3 steps marked done by the Done tap');
  assert.equal(doneTapLine({ steps_done_by_tap: 1 }), '1 step marked done by the Done tap');
  assert.equal(doneTapLine({ steps_auto_done: 2 }), '2 steps marked done by the Done tap');
  for (const row of [{}, null, undefined, { steps_done_by_tap: 0 }, { steps_done_by_tap: -1 }, { steps_done_by_tap: '3' }, { steps_done_by_tap: 2.5 }, { steps_done_by_tap: 9999 }, { xp_earned: 60 }]) assert.equal(doneTapLine(row), '', JSON.stringify(row));
  const desk = read('js/cas-desk.js'); const css = read('css/cas-desk.css');
  assert.match(desk, /tap: doneTapLine\(d\)/);
  assert.match(desk, /if \(d\.tap\) row\.append\(el\('small', 'dk-taplog', d\.tap\)\)/);
  assert.match(css, /\.dk-donerow \.dk-taplog \{ text-transform: none; \}/);
});
