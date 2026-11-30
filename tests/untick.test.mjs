import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTickSync, cleanTickState, TICK_KEY } from '../js/cas-ticks.js';

const memStorage = (seed = {}) => { const m = { ...seed }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const fakeNode = tag => {
  const node = { tag, className: '', textContent: '', children: [], type: '', attrs: {}, style: {}, listeners: {}, tabIndex: -1, clientWidth: 300,
    get childNodes() { return node.children; }, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, focus() {}, closest: () => null,
    addEventListener(name, fn) { (node.listeners[name] = node.listeners[name] || []).push(fn); },
    setAttribute(k, v) { node.attrs[k] = v; },
    append(...kids) { kids.forEach(k => node.children.push(k)); },
    prepend(...kids) { node.children.unshift(...kids); },
    remove() { node.removed = true; const b = globalThis.document && globalThis.document.body; if (b) b.children = b.children.filter(c => c !== node); },
    fire(name, event = {}) { (node.listeners[name] || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {}, ...event })); } };
  return node;
};
const freshDocument = () => { globalThis.document = { body: fakeNode('body'), documentElement: { dataset: {} }, createElement: fakeNode, createTextNode: t => ({ tag: '#text', textContent: String(t), children: [] }) }; };
freshDocument();
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem(k, v) { store[k] = String(v); }, removeItem(k) { delete store[k]; } };
const calls = [];
let reply = () => okJson({ ok: true });
const okJson = body => ({ ok: true, status: 200, json: async () => body });
const errJson = (status, body) => ({ ok: false, status, json: async () => body });
globalThis.fetch = async (url, o) => { calls.push({ url, method: o && o.method, body: o && o.body ? JSON.parse(o.body) : null }); const r = reply(url, o); if (r instanceof Error) throw r; return r; };

const desk = await import('../js/cas-desk.js');
const slide = await import('../js/cas-slide.js');
const logic = await import('../js/cas-desk-logic.js');

const walk = (node, out = []) => { out.push(node); (node.children || []).forEach(c => walk(c, out)); return out; };
const find = (root, cls) => walk(root).find(n => n.className === cls || (n.className || '').split(' ').includes(cls));
const wait = (ms = 15) => new Promise(r => setTimeout(r, ms));
const slideFully = sheet => { const knob = find(sheet, 'dk-knob'); knob.clientWidth = 46; knob.fire('pointerdown', { clientX: 0, pointerId: 1 }); knob.fire('pointerup', { clientX: 400 }); };
desk.setSendOptions({ apiBase: 'https://api.test', getToken: () => 'tok' });

const STEPS = ['first', 'second', 'third'];
const draw = id => desk.stepsList(STEPS, null, new Set(), id);
const lineOf = (ol, i) => { const l = walk(ol.children[i]).find(n => (n.className || '').startsWith('dk-tickline')); return l ? { text: l.textContent, cls: l.className } : null; };
const boxOf = (ol, i) => walk(ol.children[i]).find(n => n.className === 'dk-tick');
const shown = (ol, i) => boxOf(ol, i).attrs['aria-checked'];
const offs = () => calls.filter(c => c.body && c.body.state === 'off').map(c => c.body);
/** Tick step i and let the server save it (xp 10 once). */
const saveTick = async (id, i, steps_done) => { reply = () => okJson({ ok: true, steps_done, xp_gained: 10 }); boxOf(draw(id), i).fire('click'); await wait(60); };
const UNTICKED = { ok: true, steps_done: [], xp_gained: 0, rank_up: null, unticked: true, xp_paid: true, line: 'Unticked. The XP it paid stays.' };

// ---- U1: one tap unticks a saved step

test('U1: one tap on a saved step sends the untick, empties the box at once, and shows the server line; a lone tap needs no slide', async () => {
  calls.length = 0;
  await saveTick('u1', 0, [0]);
  assert.equal(shown(draw('u1'), 0), 'true');
  assert.equal(lineOf(draw('u1'), 0).text, 'Saved. +10 XP.');
  calls.length = 0;
  reply = () => okJson(UNTICKED);
  const tapped = boxOf(draw('u1'), 0);
  tapped.fire('click');
  assert.equal(tapped.attrs['aria-checked'], 'false', 'the box he tapped is empty at once');
  assert.equal(shown(draw('u1'), 0), 'false', 'and a redraw agrees');
  assert.equal(document.body.children.length, 0, 'no sheet, no slide');
  await wait(60);
  assert.deepEqual(calls.map(c => [c.url, c.body]), [['https://api.test/api/station/desk/step', { id: 'u1', index: 0, state: 'off' }]]);
  const ol = draw('u1');
  assert.equal(shown(ol, 0), 'false');
  assert.deepEqual(lineOf(ol, 0), { text: 'Unticked. The XP it paid stays.', cls: 'dk-tickline' }, 'the server words, nothing about XP added by the phone');
  assert.doesNotMatch(lineOf(ol, 0).text, /\+\d/);
});

test('U1: the server line is used as sent, and plain "Unticked." when it sends none', async () => {
  await saveTick('u1b', 0, [0]);
  reply = () => okJson({ ...UNTICKED, xp_paid: false, line: 'Unticked.' });
  boxOf(draw('u1b'), 0).fire('click'); await wait(60);
  assert.equal(lineOf(draw('u1b'), 0).text, 'Unticked.');
  await saveTick('u1c', 0, [0]);
  reply = () => okJson({ ok: true, steps_done: [], unticked: true });
  boxOf(draw('u1c'), 0).fire('click'); await wait(60);
  assert.equal(lineOf(draw('u1c'), 0).text, 'Unticked.');
});

test('U1: the card follows steps_done from the answer', async () => {
  await saveTick('u1d', 0, [0]);
  await saveTick('u1d', 1, [0, 1]);
  await saveTick('u1d', 2, [0, 1, 2]);
  assert.deepEqual([0, 1, 2].map(i => shown(draw('u1d'), i)), ['true', 'true', 'true']);
  reply = () => okJson({ ok: true, steps_done: [1], xp_gained: 0, rank_up: null, unticked: true, xp_paid: false, line: 'Unticked.' });   // the server holds only step 2 now (step 3 was unticked elsewhere)
  boxOf(draw('u1d'), 0).fire('click'); await wait(60);
  const ol = draw('u1d');
  assert.deepEqual([shown(ol, 0), shown(ol, 1), shown(ol, 2)], ['false', 'true', 'false']);
});

test('U1: tick, untick, tick again: each is sent, the last tick shows and pays nothing the phone invents', async () => {
  calls.length = 0;
  await saveTick('u1e', 0, [0]);
  reply = () => okJson({ ...UNTICKED, xp_paid: false, line: 'Unticked.' });
  boxOf(draw('u1e'), 0).fire('click'); await wait(60);
  assert.equal(shown(draw('u1e'), 0), 'false');
  reply = () => okJson({ ok: true, steps_done: [0], xp_gained: 0, rank_up: null });
  boxOf(draw('u1e'), 0).fire('click'); await wait(60);
  assert.deepEqual(calls.map(c => c.body), [{ id: 'u1e', index: 0 }, { id: 'u1e', index: 0, state: 'off' }, { id: 'u1e', index: 0 }]);
  const ol = draw('u1e');
  assert.equal(shown(ol, 0), 'true');
  assert.equal(lineOf(ol, 0).text, 'Saved.', 'the server paid 0, so the phone says plain Saved');
});

test('U1: an older server takes the untick for a tick: the box stays ticked and a lasting line says it cannot be unticked yet', async () => {
  await saveTick('u1f', 0, [0]);
  reply = () => okJson({ ok: true, steps_done: [0], xp_gained: 0, rank_up: null });   // no `unticked` field
  boxOf(draw('u1f'), 0).fire('click'); await wait(60);
  let ol = draw('u1f');
  assert.equal(shown(ol, 0), 'true');
  assert.deepEqual(lineOf(ol, 0), { text: 'Saved. This cannot be unticked yet.', cls: 'dk-tickline' });
  await wait(6300);
  ol = draw('u1f');
  assert.equal(lineOf(ol, 0).text, 'Saved. This cannot be unticked yet.', 'lasting: it does not go after the short note time');
  assert.equal(shown(ol, 0), 'true');
});

test('U1: a refused untick (422) shows the server words and puts the box back to what the server holds', async () => {
  const details = [
    ['that card is not open', 'That card is not open.', 'true'],
    ['that card is held or waiting on another card', 'That card is held or waiting on another card.', 'true'],
    ['this card has no such step', 'This card has no such step.', 'true'],
    ['a repair mission pays no XP', 'A repair mission pays no XP.', 'true'],
    ['index must be the number of a step', 'Index must be the number of a step.', 'true'],
    ['state must be "on" or "off"', 'State must be "on" or "off".', 'true'],
    ['that step is not ticked', 'That step is not ticked.', 'false'],   // the server holds it unticked already
  ];
  for (const [n, [detail, words, box]] of details.entries()) {
    const id = 'u1r' + n;
    await saveTick(id, 0, [0]);
    reply = () => errJson(422, { detail });
    boxOf(draw(id), 0).fire('click'); await wait(60);
    const ol = draw(id);
    assert.equal(lineOf(ol, 0).text, words, detail);
    assert.equal(shown(ol, 0), box, detail + ': box');
  }
});

test('U1: a refusal with no words gets the plain "Not saved. Try again." line', async () => {
  await saveTick('u1s', 0, [0]);
  reply = () => errJson(404, {});
  boxOf(draw('u1s'), 0).fire('click'); await wait(60);
  assert.equal(lineOf(draw('u1s'), 0).text, 'Not saved. Try again.');
  assert.equal(shown(draw('u1s'), 0), 'true');
});

test('U1: a send that fails (offline or 5xx) leaves the box unticked with a lasting "Not sent yet"; it goes later, in order, with the waiting ticks, one at a time', async () => {
  for (const down of [() => new Error('offline'), () => errJson(503, {})]) {
    const id = 'u1o' + (down() instanceof Error ? 'a' : 'b');
    await saveTick(id, 0, [0]);
    calls.length = 0;
    reply = down;
    boxOf(draw(id), 0).fire('click'); await wait(60);
    let ol = draw(id);
    assert.equal(shown(ol, 0), 'false', 'the box shows unticked');
    assert.deepEqual(lineOf(ol, 0), { text: 'Not sent yet', cls: 'dk-tickline unsent' });
    await wait(6300);
    assert.equal(lineOf(draw(id), 0).text, 'Not sent yet', 'lasting');
    // back online: the next tick on the card sends the waiting untick first, then itself
    calls.length = 0;
    reply = (u, o) => { const b = JSON.parse(o.body); return b.state === 'off' ? okJson({ ...UNTICKED, steps_done: [] }) : okJson({ ok: true, steps_done: [1], xp_gained: 10 }); };
    boxOf(draw(id), 1).fire('click'); await wait(80);
    assert.deepEqual(calls.map(c => c.body), [{ id, index: 0, state: 'off' }, { id, index: 1 }], 'in the order he made them, one at a time');
    ol = draw(id);
    assert.equal(shown(ol, 0), 'false');
    assert.notEqual((lineOf(ol, 0) || {}).text, 'Not sent yet');
  }
});

test('U1: waiting ticks and unticks go out in the order he made them, and a failed one stops the pass so nothing jumps ahead', async () => {
  const sent = []; let up = false;
  const send = async b => { sent.push(b); if (!up) return { ok: false, status: 0, json: {} }; return b.state === 'off' ? { ok: true, status: 200, json: { ok: true, unticked: true, steps_done: [], line: 'Unticked.' } } : { ok: true, status: 200, json: { ok: true, steps_done: [b.index], xp_gained: 0 } }; };
  const s = makeTickSync(memStorage(), send);
  s.reconcile({ c: [0] }, [{ id: 'c', ticks: [] }]);    // the server holds c:0
  s.tick('c', 1); await wait(5);                        // tick 1 waits first (offline)
  assert.equal(sent.length, 1, 'one try only: the failure stops the pass');
  await s.untick('c', 0).done;                          // then the untick of 0
  s.tick('c', 2); await wait(5);                        // then tick 2
  assert.ok(sent.every(b => b.index === 1 && !b.state), 'every pass starts with the oldest and goes no further while it fails');
  up = true; sent.length = 0;
  await s.retryAll();
  assert.deepEqual(sent.map(b => [b.index, b.state || 'on']), [[1, 'on'], [0, 'off'], [2, 'on']], 'the order he made them in');
  assert.equal(s.queuedOff('c').size, 0); assert.equal(s.queued('c').size, 0);
});

test('U1: a tick that never reached the server and is unticked is simply dropped; a tap on a waiting untick step cancels it with no send', async () => {
  const sent = []; const s = makeTickSync(memStorage(), async b => { sent.push(b); return { ok: false, status: 0, json: {} }; });
  s.reconcile({}, [{ id: 'c', ticks: [3] }]);
  assert.deepEqual(s.untick('c', 3), { kept: false });
  await s.flush();
  assert.equal(sent.length, 0);
  s.reconcile({ d: [1] }, [{ id: 'd', ticks: [] }]);
  const u = s.untick('d', 1); await u.done;               // waits (offline)
  assert.deepEqual([...s.queuedOff('d')], [1]);
  const before = sent.length;
  assert.equal(await s.tick('d', 1), true);              // ticked again before it ever left: nothing to send
  assert.equal(sent.length, before, 'no send at all');
  assert.equal(s.queuedOff('d').size, 0);
  assert.equal(s.shown('d', new Set([1])).has(1), true);
});

test('U1: a Desk read while an untick waits does not tick the box again; the waiting untick survives a stored restart', async () => {
  const st = memStorage();
  const s = makeTickSync(st, async () => ({ ok: false, status: 0, json: {} }));
  s.reconcile({ c: [0, 1] }, [{ id: 'c', ticks: [] }]);
  await s.untick('c', 0).done;
  assert.deepEqual(s.reconcile({ c: [0, 1] }, [{ id: 'c', ticks: [] }]), [], 'not reported as ticked again');
  assert.deepEqual([...s.shown('c', new Set())], [1], 'step 0 still shows unticked');
  const stored = JSON.parse(st.m[TICK_KEY]);
  assert.deepEqual(stored.o, { c: [0] });
  assert.deepEqual(stored.s, [['c', 0, 'off']]);
  const again = makeTickSync(st, async () => ({ ok: true, status: 200, json: { ok: true, unticked: true, steps_done: [1] } }));
  assert.deepEqual([...again.queuedOff('c')], [0], 'a restarted app still has it');
  assert.deepEqual(cleanTickState({ v: 1, q: {}, un: {}, o: { c: [0] }, s: [['c', 0, 'off'], ['c', 9, 'off'], ['c', 0, 'bad']] }).s, [['c', 0, 'off']], 'only real waiting unticks are kept on read');
});

test('U1: the Done sheet counts an unticked step as not ticked', async () => {
  const id = 'u1h';
  const item = { id, steps: STEPS };
  await saveTick(id, 0, [0]); await saveTick(id, 1, [0, 1]); await saveTick(id, 2, [0, 1, 2]);
  assert.equal(desk.doneNote(item), 'All steps are ticked. Done finishes the card.');
  reply = () => okJson({ ...UNTICKED, steps_done: [0, 2], xp_paid: false, line: 'Unticked.' });
  boxOf(draw(id), 1).fire('click'); await wait(60);
  assert.equal(desk.doneNote(item), '1 step is not ticked. Done will mark it for you.');
});

test('U1: the old "Already saved" line is gone, and nothing the phone writes after an untick is built with innerHTML', () => {
  const src = read('js/cas-desk.js');
  assert.doesNotMatch(src, /Already saved/);
  assert.doesNotMatch(read('js/cas-ticks.js'), /innerHTML/);
  const seg = src.slice(src.indexOf('function tickOff'), src.indexOf('const _sync = makeTickSync'));
  assert.doesNotMatch(seg, /innerHTML|insertAdjacentHTML|paidAdd|xp \+=|\.xp\b/, 'an untick never moves an XP number on the phone');
  assert.match(src, /el\('small', line\.cls, line\.text\)/);
  assert.doesNotMatch(src.slice(src.indexOf('function tickBox'), src.indexOf('function stepsList')), /confirmThen|slideSheet/, 'no slide on a tick');
});

// ---- U2: undo lines

test('U2: the line after an undo is the server line when it sends one, else the old plain words', async () => {
  assert.equal(logic.undoResultLine({ line: 'Undone. Back on your list.', xp_paid: false }), 'Undone. Back on your list.');
  assert.equal(logic.undoResultLine({ line: 'Undone. Back on your list. The XP it paid stays; answering again pays nothing extra.', xp_paid: true }), 'Undone. Back on your list. The XP it paid stays; answering again pays nothing extra.');
  for (const none of [{}, null, { line: '' }, { line: 5 }, { line: '   ' }]) assert.equal(logic.undoResultLine(none), 'Undone. Back on your list.');
  const row = { title: 'Pick', project: 'p', id: 'card-u2', undoable: true, answerWords: 'Yes', undoneAt: null, xpEarned: true };
  for (const [json, want] of [[{ ok: true, xp_paid: false, line: 'Undone. Back on your list.' }, 'Undone. Back on your list.'], [{ ok: true, xp_paid: true, line: 'Undone. Back on your list. The XP it paid stays; answering again pays nothing extra.' }, 'Undone. Back on your list. The XP it paid stays; answering again pays nothing extra.'], [{ ok: true }, 'Undone. Back on your list.']]) {
    freshDocument();
    reply = (u, o) => (o && o.method === 'POST' ? okJson(json) : new Promise(r => setTimeout(() => r(okJson({})), 60)));   // the reload is slow, so the undo line can be read
    find(desk.doneRow(row), 'dk-undo').fire('click');
    slideFully(document.body.children[0]);
    const seen = new Set();
    for (let k = 0; k < 40; k++) { seen.add(desk.lastToast()); await wait(3); }   // the card then opens and may say its own line, so every toast is collected
    assert.ok(seen.has(want), JSON.stringify([...seen]));
    assert.ok(![...seen].some(t => /^Undone/.test(t) && t !== want), 'only the one undo line');
  }
});

test('U2: the Undo sheet says the XP sentence only when the row shows XP was earned', () => {
  const doneList = desk.doneList({ done_log: [
    { title: 'Paid', card_id: 'a', undoable: true, answer_event: { kind: 'done' }, xp_earned: 20 },
    { title: 'Nothing', card_id: 'b', undoable: true, answer_event: { kind: 'done' }, xp_earned: 0 },
    { title: 'Unknown', card_id: 'c', undoable: true, answer_event: { kind: 'choice', choice: 'Yes' } },
    { title: 'Bad', card_id: 'd', undoable: true, answer_event: { kind: 'done' }, xp_earned: -3 },
  ] });
  assert.deepEqual(doneList.map(d => d.xpEarned), [true, false, false, false]);
  const sheetNote = d => { freshDocument(); find(desk.doneRow(d), 'dk-undo').fire('click'); return find(document.body.children[0], 'dk-sheetnote').textContent; };
  assert.equal(sheetNote(doneList[0]), 'The card goes back on your list as not done. The XP it paid stays; answering again pays nothing extra.');
  assert.equal(sheetNote(doneList[1]), 'The card goes back on your list as not done.');
  assert.equal(sheetNote(doneList[2]), 'The card goes back on your list with no answer.');
  assert.equal(sheetNote(doneList[3]), 'The card goes back on your list as not done.');
});

test('U2: the "Undone at" line on a log row and on the old card says the XP words only for a row that earned XP', () => {
  const at = 1_800_000_000;
  assert.match(logic.undoneLine(at, 'Done', true), /^Undone at .*\. The XP it paid stays; answering again pays nothing extra\.$/);
  assert.match(logic.undoneLine(at, 'Yes', true), /answering again pays nothing extra\.$/);
  for (const paid of [false, undefined, null]) assert.match(logic.undoneLine(at, 'Done', paid), /^Undone at \d{1,2}:\d{2}\s?[AP]M\.$/);
  freshDocument();
  const row = d => walk(desk.doneRow({ title: 't', project: '', note: '', answerWords: 'Done', undoable: false, undoneAt: at, ...d })).map(n => n.textContent).find(t => /^Undone /.test(t));
  assert.match(row({ xpEarned: true }), /The XP it paid stays/);
  assert.doesNotMatch(row({ xpEarned: false }), /XP/);
  assert.match(read('js/cas-desk.js'), /undoneLine\(d\.undoneAt, d\.answerWords, d\.xpEarned\)/);
  assert.equal((read('js/cas-desk.js').match(/undoneLine\(d\.undoneAt, d\.answerWords, d\.xpEarned\)/g) || []).length, 2, 'the log row and the old card');
});

// ---- U3: two slide labels

test('U3: "I want to work on this" opens "Slide to work on this"; Stuck keeps the live wording "Slide to send to Cas"; every other label is still "Slide to " plus the button word', () => {
  assert.equal(slide.slideLabel('want'), 'Slide to work on this');
  assert.equal(slide.SLIDE_WORDS.want, 'I want to work on this', 'the button keeps its words');
  assert.equal(slide.slideLabel('stuck'), 'Slide to send to Cas');
  assert.equal(slide.SLIDE_WORDS.stuck, 'Stuck', 'the button keeps its word');
  for (const k of Object.keys(slide.SLIDE_WORDS).filter(k => !['want', 'stuck'].includes(k))) assert.equal(slide.slideLabel(k), 'Slide to ' + slide.SLIDE_WORDS[k]);
  assert.equal(slide.slideLabel('sendToCas'), 'Slide to Send to Cas');
  freshDocument();
  assert.equal(find(desk.stuckSheet('why', () => {}, () => {}), 'dk-slidelabel').textContent, 'Slide to send to Cas');
  assert.match(read('js/cas-desk.js'), /slideLabel\('want'\)/);
});

test('U1: every settled untick starts the next one with fresh tries, so many tick and untick rounds never leave an untick that cannot be sent', async () => {
  let down = false; const sent = [];
  const s = makeTickSync(memStorage(), async b => { sent.push(b); if (down) return { ok: false, status: 0, json: {} }; return b.state === 'off' ? { ok: true, status: 200, json: { ok: true, unticked: true, steps_done: [], line: 'Unticked.' } } : { ok: true, status: 200, json: { ok: true, steps_done: [b.index], xp_gained: 0 } }; });
  for (let n = 0; n < 5; n++) { await s.tick('c', 0); await s.untick('c', 0).done; }
  assert.equal(sent.filter(b => b.state === 'off').length, 5);
  await s.tick('c', 0);
  down = true; await s.untick('c', 0).done;
  down = false; sent.length = 0;
  await s.retryAll();
  assert.deepEqual(sent, [{ id: 'c', index: 0, state: 'off' }]);
  assert.equal(s.queuedOff('c').size, 0);
});
