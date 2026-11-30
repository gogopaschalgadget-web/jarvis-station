import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const fakeNode = tag => {
  const node = { tag, className: '', textContent: '', children: [], type: '', attrs: {}, style: {}, listeners: {}, tabIndex: -1, clientWidth: 300,
    addEventListener(name, fn) { (node.listeners[name] = node.listeners[name] || []).push(fn); },
    setAttribute(k, v) { node.attrs[k] = v; },
    append(...kids) { kids.forEach(k => node.children.push(k)); },
    remove() { node.removed = true; const b = globalThis.document && globalThis.document.body; if (b) b.children = b.children.filter(c => c !== node); },
    fire(name, event = {}) { (node.listeners[name] || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {}, ...event })); } };
  return node;
};
const freshDocument = () => { globalThis.document = { body: fakeNode('body'), documentElement: { dataset: {} }, createElement: fakeNode }; };
freshDocument();
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const calls = [];
let reply = () => ({ ok: true, status: 200, json: async () => ({ line: 'Undone.' }) });
globalThis.fetch = async (url, o) => { calls.push({ url, method: o && o.method, body: o && o.body ? JSON.parse(o.body) : null }); const r = reply(url, o); if (r instanceof Error) throw r; return r; };

const desk = await import('../js/cas-desk.js');
const slide = await import('../js/cas-slide.js');
const logic = await import('../js/cas-desk-logic.js');

const walk = (node, out = []) => { out.push(node); (node.children || []).forEach(c => walk(c, out)); return out; };
const find = (root, cls) => walk(root).find(n => n.className === cls || (n.className || '').split(' ').includes(cls));
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const slideFully = sheet => { const knob = find(sheet, 'dk-knob'); knob.clientWidth = 46; knob.fire('pointerdown', { clientX: 0, pointerId: 1 }); knob.fire('pointerup', { clientX: 400 }); };

const LINE = { title: 'Pick a colour', project: 'shop', note: '2026-11-29 · Yes', seen: 5, earned: '', tap: '', id: 'card-a', undoable: true, undoneAt: null, answerWords: 'Yes', answerWhy: '', fromOrchestrator: false };

test('the generic sheet takes its words from the spec as plain text, sends nothing on a short drag or Cancel, and confirms exactly once on a full slide', () => {
  freshDocument();
  const done = [];
  const sheet = slide.slideSheet({ title: 'Send this answer?', quote: '<img src=x onerror=alert(1)>', note: 'a note', label: 'Slide to send' }, () => done.push('confirm'), () => done.push('cancel'));
  assert.equal(find(sheet, 'dk-sheeth').textContent, 'Send this answer?');
  assert.equal(find(sheet, 'dk-sheetq').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(find(sheet, 'dk-sheetq').children.length, 0);
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to send');
  const knob = find(sheet, 'dk-knob');
  knob.clientWidth = 46;
  knob.fire('pointerdown', { clientX: 0, pointerId: 1 });
  knob.fire('pointerup', { clientX: 100 });
  assert.deepEqual(done, []);
  find(sheet, 'dk-sheetcancel').fire('click');
  assert.deepEqual(done, ['cancel']);
  slideFully(sheet);
  slideFully(sheet);
  find(sheet, 'dk-slide').fire('keydown', { key: 'Enter' });
  assert.deepEqual(done, ['cancel', 'confirm']);
});

test('confirmThen puts the sheet on the page and runs the action only after the slide; Cancel removes the sheet and runs nothing', () => {
  freshDocument();
  const ran = [];
  const a = slide.confirmThen({ title: 't' }, () => ran.push('a'));
  assert.equal(document.body.children.length, 1);
  assert.deepEqual(ran, []);
  find(a, 'dk-sheetcancel').fire('click');
  assert.equal(document.body.children.length, 0);
  const b = slide.confirmThen({ title: 't' }, () => ran.push('b'));
  slideFully(b);
  assert.deepEqual(ran, ['b']);
  assert.equal(document.body.children.length, 0);
});

test('every sending button opens the slide first: its handler calls confirmThen before it calls the sender (source check per button)', () => {
  const src = read('js/cas-desk.js') + '\n' + read('js/cas-orders.js');
  const lines = src.split('\n');
  const need = [
    ['SLIDE_WORDS.unstuck, () =>', 'answer(item.id'], ['SLIDE_WORDS.notToday, () =>', 'answer(item.id'], ['SLIDE_WORDS.bringBack, () =>', 'answer(item.id'], ['SLIDE_WORDS.undoAnswer, () =>', 'answer(', 'undoWithSlide('],
    ['SLIDE_WORDS.release, () =>', 'release(item.id)'], ['SLIDE_WORDS.unhold, () =>', 'unhold(h.id)'], ['SLIDE_WORDS.backTomorrow, () =>', 'holdCard(', 'holdConfirm('], ['SLIDE_WORDS.thisWeekend, () =>', 'holdCard(', 'holdConfirm('],
    ['SLIDE_WORDS.sendToCas, () =>', 'sendToCas('], ["'dk-act done', SLIDE_WORDS.done", 'answer(item.id'], ["button('dk-choice'", 'answer(item.id'], ["'dk-act bp-want'", '_wanter.tap'], ["button('dk-add'", 'addToOrders(item.id)'],
    ["'dk-link dk-undo', SLIDE_WORDS.undo", 'answer(', 'undoWithSlide('],
  ];
  for (const [mark, sender, gate = 'confirmThen('] of need) {
    const hits = lines.filter(l => l.includes(mark));
    assert.ok(hits.length, mark + ' exists');
    for (const l of hits) {
      const at = l.indexOf(gate);
      assert.ok(at >= 0, mark + ' goes through ' + gate);
      const bare = l.indexOf(sender);
      assert.ok(bare === -1 || bare > at, mark + ' does not call ' + sender + ' before the slide');
    }
  }
  assert.match(src, /async \(\) => \{ if \(await answer\(id, 'undo'\)\) openCard\(id\); \}/);
  const hc = src.slice(src.indexOf('function holdConfirm'), src.indexOf('async function holdCard'));
  assert.ok(hc.indexOf('confirmThen(') > 0 && hc.indexOf('confirmThen(') < hc.lastIndexOf('holdCard(id, until)'), 'the hold is sent only inside the slide');
  const uw = src.slice(src.indexOf('function undoWithSlide'), src.indexOf('const _holdWhy'));
  assert.ok(uw.indexOf('confirmThen(') > 0 && uw.indexOf('confirmThen(') < uw.indexOf("answer(id, 'undo')"), 'the undo is sent only inside the slide');
  const holdPick = lines.find(l => l.includes('SLIDE_WORDS.backOnDay'));
  assert.match(holdPick, /holdConfirm\(id, u,/);
  assert.doesNotMatch(holdPick, /holdCard\(/);
});

test('what stays one tap: the 8 second toast Undo, the reorder arrows, and the tick box (nothing there opens a slide)', () => {
  const src = read('js/cas-desk.js');
  const line = k => src.split('\n').find(l => l.includes(k));
  assert.doesNotMatch(line("button('dk-link', 'Undo', () => { const fn = _toast.undo;"), /confirmThen/);
  assert.doesNotMatch(line("button('dk-step', '▲'"), /confirmThen/);
  assert.doesNotMatch(line("button('dk-step', '▼'"), /confirmThen/);
  const tick = src.slice(src.indexOf('function tickBox'), src.indexOf('function stepsList'));
  assert.doesNotMatch(tick, /confirmThen/);
});

test('a Done log line the server says is undoable has an Undo button; tapping it sends nothing until the slide is done; then one POST to /answer with kind undo', async () => {
  freshDocument();
  calls.length = 0;
  const row = desk.doneRow(LINE);
  const undo = find(row, 'dk-undo');
  assert.ok(undo, 'the Undo button is there');
  undo.fire('click');
  await tick();
  assert.equal(calls.length, 0);
  assert.equal(document.body.children.length, 1);
  const sheet = document.body.children[0];
  assert.match(find(sheet, 'dk-sheetq').textContent, /Pick a colour: Yes/);
  find(sheet, 'dk-sheetcancel').fire('click');
  await tick();
  assert.equal(calls.length, 0);
  undo.fire('click');
  slideFully(document.body.children[0]);
  await tick(40);
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1);
  assert.ok(posts[0].url.endsWith('/api/station/desk/answer'));
  assert.deepEqual(posts[0].body, { id: 'card-a', kind: 'undo' });
});

test('a line that is not undoable has no Undo button; a line recorded by the orchestrator carries the plain note and no button', () => {
  freshDocument();
  assert.equal(find(desk.doneRow({ ...LINE, undoable: false }), 'dk-undo'), undefined);
  const orch = desk.doneRow({ ...LINE, id: null, undoable: false, fromOrchestrator: true });
  assert.equal(find(orch, 'dk-undo'), undefined);
  assert.ok(walk(orch).some(n => n.textContent === 'Closed for you by the orchestrator from what you typed. No Undo here: ask the orchestrator.'));
});

test('after an undo the line shows the first answer AND the undo time, with the XP words', () => {
  freshDocument();
  const row = desk.doneRow({ ...LINE, note: '2026-11-29', undoable: false, undoneAt: 1_800_000_000, xpEarned: true });
  const texts = walk(row).map(n => n.textContent);
  assert.ok(texts.includes('Pick a colour'));
  assert.ok(texts.includes('Your answer: Yes'), 'the first answer is still on the line');
  const u = texts.find(t => /^Undone /.test(t));
  assert.match(u, /^Undone at \d{1,2}:\d{2}\s?[AP]M\. The XP it paid stays; answering again pays nothing extra\.$/);
  assert.match(logic.undoneLine(NaN, '', true), /^Undone\. The XP it paid stays/);
  assert.match(logic.undoneLine(1_800_000_000, 'Done', true), /^Undone at .*\. The XP it paid stays; answering again pays nothing extra\.$/);
});

test('doneList keeps what the server says about the card, and a line without a card id is never undoable', () => {
  const data = { done_log: [
    { key: 'item:a:done', title: 'A', project: 'p', date: '2026-11-29', answer: null, first_seen: 1, card_id: 'a', undoable: true, answer_event: { id: 3, kind: 'choice', choice: 'Yes', why: 'ok', at: 5 }, undone: { at: 1_800_000_000, event_id: 9 } },
    { key: 'item:b', title: 'B', project: 'p', first_seen: 1, card_id: 'b', source: 'orchestrator' },
    { key: 'done:x', title: 'X', project: 'p', first_seen: 1, undoable: true },
    { key: 'item:c', title: 'C', project: 'p', first_seen: 1, card_id: 'c', undoable: 'yes' },
  ] };
  const [a, b, x, c] = desk.doneList(data);
  assert.deepEqual([a.id, a.undoable, a.answerWords, a.answerWhy, a.undoneAt], ['a', true, 'Yes', 'ok', 1_800_000_000]);
  assert.deepEqual([b.fromOrchestrator, b.undoable], [true, false]);
  assert.equal(x.undoable, false);
  assert.equal(c.undoable, false);
});

test('the old card opens read only: the chosen answer, the undone time, the card steps as plain text, and the same Undo; a Close button', () => {
  freshDocument();
  desk.oldCard({ ...LINE, title: '<b>Title</b>', undoneAt: null });
  const wrap = document.body.children[0];
  const texts = walk(wrap).map(n => n.textContent);
  assert.ok(texts.includes('<b>Title</b>'));
  assert.ok(texts.includes('Your answer: Yes'));
  assert.ok(find(wrap, 'dk-undo'));
  find(wrap, 'dk-sheetcancel').fire('click');
  assert.equal(document.body.children.length, 0);
});

test('the server cannot be reached: a plain message, no optimistic change; a refusal shows the server\'s own reason', async () => {
  freshDocument();
  reply = () => new Error('offline');
  const row = desk.doneRow(LINE);
  find(row, 'dk-undo').fire('click');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.equal(desk.lastToast(), 'Could not reach the server. Nothing was changed.');
  reply = () => ({ ok: false, status: 422, json: async () => ({ detail: 'that card is not open' }) });
  freshDocument();
  find(desk.doneRow(LINE), 'dk-undo').fire('click');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.equal(desk.lastToast(), 'That card is not open.');
  reply = () => ({ ok: true, status: 200, json: async () => ({ line: 'Undone.' }) });
});

test('the build is v130 everywhere: the worker, the cache strings, and the new module is in the shell list', () => {
  assert.match(read('sw.js'), /const VERSION = 'jarvis-cas-v130'/);
  assert.match(read('sw.js'), /'js\/cas-slide\.js'/);
  assert.match(read('js/cas-desk.js'), /cas-slide\.js\?v=cas130/);
  assert.match(read('js/cas-orders.js'), /cas-slide\.js\?v=cas130/);
  assert.match(read('index.html'), /app\.js\?v=cas130/);
  assert.match(read('index.html'), /cas-desk\.css\?v=36/);
});

test('stuckSheet is the same sheet as before, now built by the generic one with its own words', () => {
  freshDocument();
  const s = desk.stuckSheet('why', () => {}, () => {});
  assert.equal(find(s, 'dk-sheeth').textContent, 'Send this to Cas?');
  assert.equal(find(s, 'dk-slidelabel').textContent, 'Slide to send to Cas');
  assert.equal(find(s, 'dk-sheetq').textContent, '“why”');
});

test('mixed versions: rows from the old server (no card id, no undo fields) give a line with no Undo and no new text, and the choice POST body keeps its old shape', () => {
  freshDocument();
  const old = { key: 'item:z', title: 'Old row', project: 'p', date: '2026-11-20', answer: 'Yes', first_seen: 1, links: [] };
  const [line] = desk.doneList({ done_log: [old] });
  assert.deepEqual([line.id, line.undoable, line.undoneAt, line.answerWords, line.fromOrchestrator], [null, false, null, '', false]);
  const row = desk.doneRow(line);
  assert.equal(find(row, 'dk-undo'), undefined);
  assert.equal(walk(row).some(n => /Undone|Recorded by the orchestrator|Your answer/.test(n.textContent)), false);
  assert.match(read('js/cas-desk.js'), /answer\(item\.id, 'choice', \{ choice: i, why \}\)/);
  assert.match(read('js/cas-desk.js'), /answer\(item\.id, 'done', \{ why \}\)/);
});
