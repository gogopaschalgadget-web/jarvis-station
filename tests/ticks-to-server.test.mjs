import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTickSync, cleanTickState, permanentRefusal, retryLaterRefusal, serverTicks, TICK_KEY, MAX_TRIES, TICK_TIMEOUT_MS, DONE_WAIT_MS } from '../js/cas-ticks.js';
import { doneTapLine, whyLine, promiseTag, previewOf } from '../js/cas-effort.js';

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

test('untick sends nothing (the server has no untick), clears a tick that never left the phone, and the phone remembers it', async () => {
  const st = memStorage(); const { sent, send } = rig(() => fail(0));
  const s = makeTickSync(st, send);
  s.reconcile({}, [{ id: 'c', ticks: [1] }]);   // a tick only the phone holds, found on open: waiting, never sent
  assert.deepEqual([...s.queued('c')], [1]);
  assert.deepEqual(s.untick('c', 1), { kept: false });
  assert.equal(s.queued('c').size, 0);
  assert.equal(sent.length, 0, 'no send for the untick');
  await s.flush();
  assert.equal(sent.length, 0, 'the unticked step is never sent later');
  assert.equal(s.shown('c', new Set()).has(1), false);
});

test('an untick of a tick in the air or sent with no accepted answer stays ticked and sends nothing; one the server holds is sent as an untick', async () => {
  const st = memStorage(); let release; const gate = new Promise(r => { release = r; });
  const sent = []; const s = makeTickSync(st, async b => { sent.push(b); if (b.index === 5 && !b.state) await gate; if (b.state === 'off') return { ok: true, status: 200, json: { ok: true, unticked: true, steps_done: [], line: 'Unticked.' } }; return b.index === 6 ? fail(0) : ok([b.index]); });
  const air = s.tick('c', 5);                              // in the air
  assert.deepEqual(s.untick('c', 5), { kept: true, why: 'air' });
  release(); await air;
  await s.tick('c', 6);                                    // sent, no answer: the server may hold it
  assert.deepEqual(s.untick('c', 6), { kept: true, why: 'waiting' });
  assert.deepEqual([...s.shown('c', new Set([5, 6]))], [5, 6]);
  assert.equal(sent.length, 2, 'no send for those untick taps');
  s.clearCard('c');                                        // (the waiting tick 6 would go first, in order; that is tested in untick.test.mjs)
  s.reconcile({ d: [5] }, [{ id: 'd', ticks: [] }]);      // the server holds d:5
  const u = s.untick('d', 5);                              // a real untick
  assert.equal(u.kept, false); assert.equal(u.queued, true);
  assert.equal(s.shown('d', new Set([5])).has(5), false, 'it shows unticked at once');
  await u.done;
  assert.deepEqual(sent[2], { id: 'd', index: 5, state: 'off' });
});

test('the phone never shows a step unticked that the server holds, even with an old untick mark', () => {
  const s = makeTickSync(memStorage({ [TICK_KEY]: JSON.stringify({ v: 1, q: {}, un: { c: [1] }, s: [] }) }), rig().send);
  s.reconcile({ c: [0, 1] }, [{ id: 'c', ticks: [] }]);
  assert.deepEqual([...s.shown('c', new Set())], [0, 1]);
});

test('an untick of a step only the phone held stays unticked after a new Desk read', () => {
  const s = makeTickSync(memStorage(), rig().send);
  const cards = [{ id: 'c', ticks: [0, 2] }];
  s.reconcile({ c: [0, 1] }, cards);
  assert.deepEqual([...s.shown('c', new Set([0, 2]))].sort(), [0, 1, 2]);
  s.untick('c', 2);
  s.reconcile({ c: [0, 1] }, cards);
  assert.deepEqual([...s.shown('c', new Set([0]))].sort(), [0, 1]);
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
  s.reconcile({}, [{ id: 'a', ticks: [0] }, { id: 'b', ticks: [1] }]); s.untick('b', 2);
  s.clearCard('a');
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: { b: [1] }, un: { b: [2] }, o: {}, s: [['b', 1]] });
  s.prune(['zzz']);
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: {}, un: {}, o: {}, s: [] });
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
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]), { v: 1, q: { 'card-9': [7] }, un: {}, o: {}, s: [['card-9', 7]] });
  assert.deepEqual(Object.keys(sent[0]).sort(), ['id', 'index']);
  const dirty = cleanTickState({ v: 1, q: { 'ok-1': [1, 1, 2, -1, 'x', 99], '<b>bad</b>': [1], tok: 'abc' }, un: [1], token: 'secret' });
  assert.deepEqual(dirty, { v: 1, q: { 'ok-1': [1, 2] }, un: {}, o: {}, s: [] });
  for (const bad of [null, 5, 'x', [], { v: 2 }]) assert.deepEqual(cleanTickState(bad), { v: 1, q: {}, un: {}, o: {}, s: [] });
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
  assert.match(desk, /_place\.setTick\(cardId, index, true\);/);
  assert.match(desk, /_sync\.tick\(cardId, index\)\.then\(\(\) => markUnsent\(\[cardId\]\)\)\.catch\(\(\) => \{\}\);/);
  assert.match(desk, /if \(u\.kept\) \{ paint\(true\); tickNote\(cardId, index, TICK_KEPT\[u\.why\] \|\| TICK_KEPT\.waiting\); return; \}/);
  assert.match(desk, /_place\.setTick\(cardId, index, false\); paint\(false\);/);
  assert.match(desk, /_sync\.retryAll\(\)/);
  assert.match(desk, /if \(kind === 'done'\) \{ try \{ await _sync\.settle\(id\); \} catch/);
  assert.match(desk, /_place\.clearCard\(id\); _sync\.clearCard\(id\);/);
  assert.match(desk, /_sync\.prune\(open\); syncTicks\(data\);/);
  assert.match(desk, /_sync\.reconcile\(data\.steps_done, cards\)\.forEach/);
  assert.match(desk, /window\.addEventListener\('online', \(\) => \{ try \{ _sync\.retryAll\(\)\.then\(\(\) => markUnsent/);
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
  assert.equal(doneTapLine({ steps_done_by_tap: 3 }), 'Done marked 3 steps for you.');
  assert.equal(doneTapLine({ steps_done_by_tap: 1 }), 'Done marked 1 step for you.');
  assert.equal(doneTapLine({ steps_done_by_tap: 3 }, 4), 'You ticked 1 step. Done marked the other 3.');
  assert.equal(doneTapLine({ steps_done_by_tap: 2 }, 5), 'You ticked 3 steps. Done marked the other 2.');
  assert.equal(doneTapLine({ steps_done_by_tap: 3 }, 3), 'You ticked no steps. Done marked all 3 steps.');
  assert.equal(doneTapLine({ steps_done_by_tap: 1 }, 1), 'You ticked no steps. Done marked the 1 step.');
  assert.equal(doneTapLine({ steps_done_by_tap: 0 }, 4), 'You ticked all 4 steps.');
  assert.equal(doneTapLine({ steps_done_by_tap: 3, steps_ticked_by_you: 2 }), 'You ticked 2 steps. Done marked the other 3.');
  assert.equal(doneTapLine({ steps_done_by_tap: 3 }, 2), 'Done marked 3 steps for you.', 'a total smaller than the count is not trusted');
  assert.equal(doneTapLine({ steps_auto_done: 2 }), '', 'the guessed name is gone: only steps_done_by_tap counts');
  for (const row of [{}, null, undefined, { steps_done_by_tap: 0 }, { steps_done_by_tap: -1 }, { steps_done_by_tap: '3' }, { steps_done_by_tap: 2.5 }, { steps_done_by_tap: 9999 }, { xp_earned: 60 }]) assert.equal(doneTapLine(row), '', JSON.stringify(row));
  const desk = read('js/cas-desk.js'); const css = read('css/cas-desk.css');
  assert.match(desk, /tap: doneTapLine\(d, stepCount\(data, d\.card_id\)\)/);
  assert.match(desk, /if \(d\.tap\) row\.append\(el\('small', 'dk-taplog', d\.tap\)\)/);
  assert.match(css, /\.dk-donerow \.dk-taplog \{ text-transform: none; \}/);
});

test('MUST 1: only Done and a tapped choice clear the card ticks; Not today, Stuck, Unstuck, Undo and Change answer leave them alone', () => {
  const desk = read('js/cas-desk.js').replace(/\r/g, '');
  assert.match(desk, /if \(kind === 'done' \|\| kind === 'choice'\) \{ _place\.clearCard\(id\); _sync\.clearCard\(id\); \}/);
  const lines = desk.split('\n').filter(l => l.includes('_sync.clearCard(id)'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^\s*if \(kind === 'done' \|\| kind === 'choice'\) \{/, 'the call sits inside the braces of the done-or-choice test');
  const body = desk.slice(desk.indexOf('async function answer('), desk.indexOf('const _holdWhy'));
  assert.doesNotMatch(body.replace(/if \(kind === 'done' \|\| kind === 'choice'\) \{[^}]*\}/, ''), /clearCard/, 'no other clearCard in answer()');
});

test('SHOULD 3: the step answer is used: onPaid gets xp_gained and rank_up, and the Desk moves the tag and the progress numbers', async () => {
  const seen = []; const s = makeTickSync(memStorage(), async () => ({ ok: true, status: 200, json: { ok: true, steps_done: [0], xp_gained: 12, rank_up: { to: 'Corporal', index: 2 } } }), (id, i, json) => seen.push([id, i, json.xp_gained, json.rank_up.to]));
  await s.tick('c', 0);
  assert.deepEqual(seen, [['c', 0, 12, 'Corporal']]);
  await s.tick('c', 0); await s.flush();
  assert.equal(seen.length, 2, 'every accepted send is reported; the Desk shows what the server said it paid');
  const bad = makeTickSync(memStorage(), rig().send, () => { throw new Error('screen fault'); });
  assert.equal(await bad.tick('c', 1), true, 'a fault in the line on screen never undoes the tick');
  const desk = read('js/cas-desk.js').replace(/\r/g, '');
  assert.match(desk, /function tickPaid\(id, index, json\)/);
  assert.match(read('js/cas-effort.js'), /pv\.xp = Math\.max\(0, pv\.xp - gained\)/);
  assert.match(desk, /pr\.xp \+= gained/);
  assert.match(desk, /\['Saved\.', gained \? '\+' \+ gained \+ ' XP\.' : ''\]/);
  assert.match(desk, /if \(up\) \{ tickNote\(id, index, saved \+ ' Rank up: ' \+ up\.name \+ '\.'\); load\(true\); \} else \{ drawQuiet\(\); if \(gained && stale\) load\(true\); \}/);
  assert.match(desk, /makeTickSync\([^\n]*sendTick, tickPaid, tickOff\)/);
  assert.match(desk, /li\.append\(el\('small', line\.cls, line\.text\)\)/, 'set as text, never as markup');
  assert.doesNotMatch(desk.slice(desk.indexOf('function tickPaid'), desk.indexOf('const _sync')), /innerHTML|insertAdjacentHTML/);
});

test('SHOULD 4: a card with choices never says Tapping Done pays all of it; a tapped choice pays only the decision bonus', () => {
  const p = { xp: 60, upTo: false, rule: 'old', picture: 'common' };
  assert.doesNotMatch(whyLine(null, p, true), /Tapping Done/);
  assert.match(whyLine(null, p, true), /Tapping a choice pays only the decision bonus/);
  assert.match(whyLine(null, p, false), /Tapping Done pays all of it/, 'a card with a Done button keeps its sentence');
  assert.equal(promiseTag(null, p, 'old', true), 'Decision bonus only');
  assert.equal(promiseTag(null, p, 'old', false), '60 XP');
  assert.equal(promiseTag(null, { ...p, upTo: true }, 'old', true), 'up to 60 XP', 'before the server half the old tag and text are unchanged');
  assert.match(whyLine(null, { ...p, upTo: true }, true), /Finishing every step pays the most/);
  assert.equal(promiseTag(null, { ...p, rule: 'flat' }, 'flat', true), '60 XP', 'flat and effort pay the full amount on a choice tap');
});

test('SHOULD 5: waiting ticks go out in the order he ticked them, one at a time', async () => {
  const st = memStorage(); let up = false; let live = 0; let most = 0; const okOrder = [];
  const s = makeTickSync(st, async b => { live++; most = Math.max(most, live); await Promise.resolve(); live--; if (!up) return fail(0); okOrder.push(b.id + ':' + b.index); return ok([b.index]); });
  await s.tick('c', 3); await s.tick('c', 1); await s.tick('d', 0); await s.tick('c', 2);
  assert.deepEqual(JSON.parse(st.m[TICK_KEY]).s, [['c', 3], ['c', 1], ['d', 0], ['c', 2]], 'the order is stored, not sorted');
  up = true; await s.retryAll();
  assert.deepEqual(okOrder, ['c:3', 'c:1', 'd:0', 'c:2']);
  assert.equal(most, 1, 'never two sends at once');
  assert.equal(s.queued('c').size + s.queued('d').size, 0);
});

test('SHOULD 5: a failure that may pass stops the pass, so a later tick never goes ahead of an earlier one', async () => {
  const sent = []; const s = makeTickSync(memStorage(), async b => { sent.push(b.index); return fail(503); });
  s.reconcile({}, [{ id: 'c', ticks: [4, 2] }]);
  await s.flush();
  assert.equal(sent.length, 1, 'only the first is tried while it keeps failing');
});

test('SHOULD 6: "rewards are not available right now, try the step again later" keeps the tick waiting; a real refusal drops it', async () => {
  const later = { detail: 'rewards are not available right now, try the step again later' };
  assert.equal(retryLaterRefusal(422, later), true);
  assert.equal(permanentRefusal(422, later), false);
  assert.equal(permanentRefusal(422, { detail: 'that card is not open' }), true);
  assert.equal(permanentRefusal(422, { detail: 'this card has no such step' }), true);
  assert.equal(permanentRefusal(422), true, 'a 422 with no words is a refusal, as before');
  assert.equal(retryLaterRefusal(500, later), false);
  let mode = 'later';
  const s = makeTickSync(memStorage(), async b => (mode === 'later' ? { ok: false, status: 422, json: later } : ok([b.index])));
  await s.tick('c', 0);
  assert.deepEqual([...s.queued('c')], [0], 'still waiting');
  mode = 'fine'; await s.flush();
  assert.equal(s.queued('c').size, 0, 'sent once the server could take it');
  const stuck = makeTickSync(memStorage(), async () => ({ ok: false, status: 422, json: later }));
  await stuck.tick('c', 0); for (let n = 0; n < 6; n++) await stuck.flush();
  assert.equal(stuck.triesFor('c', 0), MAX_TRIES, 'the limit per load still holds');
  assert.deepEqual([...stuck.queued('c')], [0], 'and it stays waiting for the next load');
  const real = makeTickSync(memStorage(), async () => ({ ok: false, status: 422, json: { detail: 'that card is not open' } }));
  await real.tick('c', 0);
  assert.equal(real.queued('c').size, 0);
});

test('the online event gives waiting ticks a fresh set of tries', async () => {
  let up = false; const sent = []; const s = makeTickSync(memStorage(), async b => { sent.push(b.index); return up ? ok([b.index]) : fail(0); });
  s.reconcile({}, [{ id: 'c', ticks: [0] }]);
  for (let n = 0; n < 4; n++) await s.flush();
  assert.equal(sent.length, MAX_TRIES);
  up = true; await s.retryAll();
  assert.equal(s.queued('c').size, 0);
  assert.equal(sent.length, MAX_TRIES + 1);
});

test('choice cards: answered_by_choice true shows the server number as what a choice pays; absent or false keeps Decision bonus only', () => {
  const P = extra => previewOf({ xp_preview: { c: { xp: 5, up_to: false, rule: 'old', size: 'm', picture: 'common', ...extra } } }, 'c');
  const absent = P({}); const no = P({ answered_by_choice: false }); const yes = P({ answered_by_choice: true }); const odd = P({ answered_by_choice: 'true' });
  assert.equal(absent.byChoice, undefined); assert.equal(no.byChoice, undefined); assert.equal(odd.byChoice, undefined); assert.equal(yes.byChoice, true);
  for (const p of [absent, no, odd]) { assert.equal(promiseTag(null, p, 'old', true), 'Decision bonus only'); assert.match(whyLine(null, p, true), /only the decision bonus/); }
  assert.equal(promiseTag(null, yes, 'old', true), '5 XP');
  assert.match(whyLine(null, yes, true), /what tapping a choice pays\. Each step you tick pays its own XP\./);
  for (const p of [absent, no, yes]) assert.doesNotMatch(whyLine(null, p, true), /Tapping Done/);
  assert.equal(promiseTag(null, no, 'old', false), '5 XP');
  assert.match(whyLine(null, no, false), /Tapping Done pays all of it/);
});

test('FIX 1: a tick that was sent with no answer, or is in the air, stays ticked with its own true line; only a step a server answer accepted gets an untick sent', async () => {
  let up = false; const s = makeTickSync(memStorage(), async b => (up ? ok([b.index]) : fail(0)));
  await s.tick('c', 0);                                   // offline: sent, no accepted answer
  const off = s.untick('c', 0);
  assert.deepEqual(off, { kept: true, why: 'waiting' }, 'waiting on the phone is not "saved"');
  assert.equal(s.shown('c', new Set([0])).has(0), true);
  up = true; await s.retryAll();
  assert.equal(s.untick('c', 0).queued, true, 'only now has a server answer accepted it');
  const desk = read('js/cas-desk.js');
  assert.doesNotMatch(desk, /Already saved/, 'the old line is gone');
  assert.match(desk, /waiting: 'Not sent yet\. It sends when the signal is back\.'/);
  assert.match(desk, /air: 'Saving now\. Done counts every step\.'/);
});

test('FIX 2: a Desk read that began before a tick landed does not send it again, and the server tick still shows', async () => {
  const seen = []; const { sent, send } = rig(b => ({ ok: true, status: 200, json: { ok: true, steps_done: [b.index], xp_gained: 10 } }));
  const s = makeTickSync(memStorage(), send, (id, i, j) => seen.push(j.xp_gained));
  await s.tick('c', 0);
  const flipped = s.reconcile({ c: [] }, [{ id: 'c', ticks: [0] }]);   // the stale read: the server list does not have it yet
  assert.deepEqual(flipped, []);
  assert.equal(s.queued('c').size, 0, 'not queued again');
  await s.flush();
  assert.equal(sent.length, 1, 'one send per accepted tick');
  assert.deepEqual(seen, [10], 'the line is made once, so +10 XP is not replaced by plain Saved');
  assert.equal(s.shown('c', new Set()).has(0), true, 'still shown as held');
  assert.equal(s.held('c', 0), true);
});

test('NOTE 6: an untick made before the first Desk read that the server turns out to hold is reported so the screen says why the box ticked again', () => {
  const s = makeTickSync(memStorage(), rig().send);
  s.reconcile({}, [{ id: 'c', ticks: [1] }]);
  assert.deepEqual(s.untick('c', 1), { kept: false });
  assert.deepEqual(s.reconcile({ c: [1] }, [{ id: 'c', ticks: [] }]), [['c', 1]]);
  assert.deepEqual(s.reconcile({ c: [1] }, [{ id: 'c', ticks: [] }]), [], 'said once');
  assert.match(read('js/cas-desk.js'), /_sync\.reconcile\(data\.steps_done, cards\)\.forEach\(\(\[id, n\]\) => tickNote\(id, n, SERVER_HAS\)\)/);
});

test('NOTE 5: a tick answer that lands after Done closed the card moves no Desk numbers; the 6 second note time and the whole-number xp are pinned', () => {
  const desk = read('js/cas-desk.js');
  const paid = desk.slice(desk.indexOf('function tickPaid'), desk.indexOf('const _sync'));
  assert.match(paid, /i\.status === 'open'/);
  assert.match(paid, /if \(gained && _data && card && !stale\)/);
  assert.match(paid, /Number\.isInteger\(json\.xp_gained\) && json\.xp_gained > 0/, 'xp_gained must be a whole number');
  assert.match(desk, /const TICK_NOTE_MS = 6000;/);
});

test('M5: card() hands hasChoices to whyLine and to promiseTag, so Tapping Done pays all of it never shows on an opened choice card', () => {
  const desk = read('js/cas-desk.js').replace(/\r/g, '');
  assert.match(desk, /whyLine\(eff, promise, !!\(item\.choices && item\.choices\.length\)\)/);
  assert.match(desk, /promiseTag\(eff, promise, ruleOf\(_data\), choices\)/);
  assert.match(desk, /const choices = !!\(item\.choices && item\.choices\.length\);/);
});
