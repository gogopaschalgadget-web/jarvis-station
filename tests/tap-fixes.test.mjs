import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
let reply = () => ({ ok: true, status: 200, json: async () => ({ line: 'Saved.' }) });
globalThis.fetch = async (url, o) => { calls.push({ url, method: o && o.method, body: o && o.body ? JSON.parse(o.body) : null }); const r = reply(url, o); if (r instanceof Error) throw r; return r; };

const desk = await import('../js/cas-desk.js');
const slide = await import('../js/cas-slide.js');

const walk = (node, out = []) => { out.push(node); (node.children || []).forEach(c => walk(c, out)); return out; };
const find = (root, cls) => walk(root).find(n => n.className === cls || (n.className || '').split(' ').includes(cls));
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const slideFully = sheet => { const knob = find(sheet, 'dk-knob'); knob.clientWidth = 46; knob.fire('pointerdown', { clientX: 0, pointerId: 1 }); knob.fire('pointerup', { clientX: 400 }); };
const LINE = { title: 'Pick a colour', project: 'shop', note: '2026-11-29 · Yes', seen: 5, earned: '', tap: '', id: 'card-a', undoable: true, undoneAt: null, answerWords: 'Yes', answerWhy: '', fromOrchestrator: false };
const css = read('css/cas-desk.css');
const rule = sel => { const at = css.indexOf(sel + ' {'); assert.ok(at >= 0, sel + ' has a rule'); return css.slice(at, css.indexOf('}', at)); };

// ---- T3 and T4: the old card sheet reads, the log Undo is a real button, the row says it opens

test('T3: the slide sheet and the old card sheet sit on the page body, so their buttons name plain colours and no --dk- variable', () => {
  const r = rule('.dk-sheet .dk-act');
  assert.doesNotMatch(r, /var\(--dk-/);
  assert.match(r, /color: #ffe4a1/);
  assert.match(r, /min-height: 46px/);
  assert.match(r, /background: linear-gradient\(#3d2e13, #1a130a\)/);
  assert.match(rule('.dk-sheetcancel'), /min-height: 44px/);
  assert.match(rule('.dk-sheetcancel'), /min-width: 88px/);
});

test('T4: the log Undo is a button at least 44 tall with its own look, and every log row says it opens', () => {
  const r = rule('.dk-done .dk-donerow .dk-undo');
  assert.match(r, /min-height: 44px/);
  assert.match(r, /border: 2px ridge/);
  const row = desk.doneRow(LINE);
  assert.ok(walk(row).some(n => n.className === 'dk-taphint' && n.textContent === 'Tap to open'));
  const undo = find(row, 'dk-undo');
  assert.equal(undo.tag, 'button');
  assert.equal(undo.textContent, 'Undo');
  assert.equal(find(desk.doneRow({ ...LINE, undoable: false }), 'dk-taphint').textContent, 'Tap to open');
  let opened = 0;
  document.body.append = (...k) => { opened += k.length; };
  row.fire('click');
  assert.equal(opened, 1, 'tapping the row opens the old card');
});

// ---- T6: one table of slide words; every slid button's label is "Slide to " plus its own word

const SRC = ['js/cas-desk.js', 'js/cas-orders.js', 'js/app.js'].map(read).join('\n');

test('T6: the table gives "Slide to " plus the button word for every key, and no file writes a slide label by hand', async () => {
  const keys = Object.keys(slide.SLIDE_WORDS);
  assert.ok(keys.length === 19);
  for (const k of keys) {
    assert.equal(slide.slideLabel(k), slide.SLIDE_LABELS[k] || 'Slide to ' + slide.SLIDE_WORDS[k]);
    const hold = ['backTomorrow', 'thisWeekend', 'backOnDay'].includes(k);   // the hold buttons pass their key to holdConfirm, which builds the label
    assert.ok(hold ? SRC.includes(`'${k}')`) : SRC.includes(`slideLabel('${k}')`), k + ' is used for a slide label');
    assert.ok(['addToOrders', 'want'].includes(k) || SRC.includes('SLIDE_WORDS.' + k), k + ' is the text of its button');
  }
  assert.match(SRC, /slideTo\(c\.label\)/, 'a choice slides with its own words');
  assert.match(SRC, /v\.label === ADD_LABEL \? slideLabel\('addToOrders'\) : SLIDE_RETRY/, 'Add to Orders on a card slides with the button words, and "Slide to try again" after a failed add');
  const withSlide = ['js/cas-desk.js', 'js/cas-orders.js', 'js/app.js'].filter(f => /Slide to /.test(read(f)));
  assert.deepEqual(withSlide, [], 'no hand written "Slide to" label outside the table');
  assert.equal(slide.slideTo('Done'), 'Slide to Done');
  const orders = read('js/cas-orders-logic.js');
  assert.match(orders, /ADD_LABEL = 'Add to Orders'/);
  assert.equal(slide.SLIDE_WORDS.addToOrders, 'Add to Orders');
  const { makeWanter } = await import('../js/cas-blueprints.js');
  assert.equal(makeWanter(() => {}, () => {}).label({ id: 'x' }), slide.SLIDE_WORDS.want);
  assert.deepEqual(slide.SLIDE_LABELS, { stuck: 'Slide to send to Cas', want: 'Slide to work on this' }, 'the only two labels that are not "Slide to" plus the button word');
});

test('T6: a real card shows the slide with the word of the button he tapped: Done opens "Slide to Done", a choice "Slide to <its words>"', async () => {
  freshDocument();
  const done = desk.actions({ id: 'c-1', title: 'Card one', steps: ['one', 'two', 'three'] }, null);
  const doneBtn = walk(done).find(n => n.tag === 'button' && n.textContent === 'Done');
  calls.length = 0;
  doneBtn.fire('click');
  assert.equal(calls.length, 0, 'a plain tap sends nothing');
  const sheet = document.body.children[0];
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to Done');
  find(sheet, 'dk-sheetcancel').fire('click');
  freshDocument();
  const choice = desk.actions({ id: 'c-2', title: 'Card two', choices: [{ label: 'Option A' }, { label: 'Option B' }] }, null);
  const b = walk(choice).find(n => n.tag === 'button' && n.textContent === 'Option B');
  b.fire('click');
  assert.equal(calls.length, 0);
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to Option B');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
  assert.deepEqual(calls[0].body, { id: 'c-2', kind: 'choice', choice: 1, why: '' });
});

// ---- L8: a failed send keeps the sheet open

test('L8: after a failed send the slide sheet stays open and says "Not saved. Try again."; the next full slide sends again and then the sheet goes', async () => {
  freshDocument();
  calls.length = 0;
  reply = () => ({ ok: false, status: 500, json: async () => ({}) });
  const row = desk.doneRow(LINE);
  find(row, 'dk-undo').fire('click');
  const sheet = document.body.children[0];
  const line = find(sheet, 'dk-sheetfail');
  assert.equal(line.hidden, true);
  slideFully(sheet);
  await tick(40);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(line.hidden, false);
  assert.equal(line.textContent, 'Not saved. Try again.');
  assert.equal(line.attrs.role, 'alert');
  reply = () => ({ ok: true, status: 200, json: async () => ({ line: 'Undone.' }) });
  slideFully(sheet);
  await tick(60);
  assert.equal(calls.filter(c => c.method === 'POST' && c.url.endsWith('/answer')).length, 2, 'one more send');
  assert.equal(document.body.children.length, 0, 'the sheet closed after the send worked');
});

test('L8: a sender that answers false, or throws, leaves the sheet open; one that answers true or nothing closes it', async () => {
  for (const [result, stays] of [[() => Promise.resolve(false), true], [() => Promise.reject(new Error('x')), true], [() => false, true], [() => Promise.resolve(true), false], [() => undefined, false], [() => Promise.resolve(), false]]) {
    freshDocument();
    const s = slide.confirmThen({ title: 't', label: 'Slide to X' }, result);
    slideFully(s);
    await tick();
    assert.equal(document.body.children.length, stays ? 1 : 0);
    if (stays) assert.equal(find(s, 'dk-sheetfail').hidden, false);
  }
});

// ---- M2: the Orders screen and the dashboard use the slide for what they send; the tick box and the time chips stay one tap

const ordersJson = { rows: [{ key: 'k1', kind: 'card', id: 'listed', title: 'Listed', minutes: 10, why: 'x', done: false, one_tap: true }], day: '2026-11-27', kind: 'weekday', budget: 30, budgets: [30, 60], sittings: [], streak: 1,
  questions: [{ key: 'q1', title: 'Old thing', carried: 6 }] };
const dashJson = { loops: [{ name: 'Loop A', status: 'running', needs: [], proof: { state: 'not_proven', test_item_id: 'test-1' } }, { name: 'Loop B', status: 'running', needs: [], proof: { state: 'proven', test_item_id: 'test-2' } }], numbers: [] };
const okJson = b => ({ ok: true, status: 200, json: async () => b });

async function ordersRig() {
  freshDocument();
  calls.length = 0;
  reply = url => (String(url).endsWith('/orders') ? okJson(ordersJson) : String(url).endsWith('/dashboard') ? okJson(dashJson) : okJson(ordersJson));
  const m = await import('../js/cas-orders.js?t=tapfix');
  m.initOrders({ apiBase: 'https://api.test', getToken: () => 'tok', redraw: () => {}, showOrders() {}, openCard() {}, unavailable() {} });
  await m.loadOrders(true);
  await m.loadDashboard(true);
  const render = fn => { const wrap = fakeNode('div'); fn(wrap); return wrap; };
  return { m, render };
}
const posts = () => calls.filter(c => c.method === 'POST');
const btn = (root, text) => walk(root).find(n => n.tag === 'button' && n.textContent === text);

test('M2: Split it smaller opens the slide and sends only after it', async () => {
  const { m, render } = await ordersRig();
  const wrap = render(m.renderOrders);
  calls.length = 0;
  btn(wrap, 'Split it smaller').fire('click');
  assert.equal(posts().length, 0, 'a plain tap sends nothing');
  const sheet = document.body.children[0];
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to Split it smaller');
  slideFully(sheet);
  await tick(40);
  assert.equal(posts().length, 1);
  assert.ok(posts()[0].url.endsWith('/orders/resolve'));
  assert.deepEqual(posts()[0].body, { key: 'q1', choice: 'split' });
});

test('M2: Schedule and Drop it send only after the slide', async () => {
  const { m, render } = await ordersRig();
  let wrap = render(m.renderOrders);
  calls.length = 0;
  btn(wrap, 'Schedule it').fire('click');   // choosing the way opens the date box, it sends nothing
  wrap = render(m.renderOrders);
  const input = walk(wrap).find(n => n.tag === 'input');
  input.value = '2026-12-05';
  input.fire('input');
  btn(wrap, 'Schedule').fire('click');
  assert.equal(posts().length, 0);
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to Schedule');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.deepEqual(posts().map(p => p.body), [{ key: 'q1', choice: 'schedule', until: '2026-12-05' }]);

  freshDocument();
  calls.length = 0;
  btn(wrap, 'Drop it').fire('click');   // the way button
  wrap = render(m.renderOrders);
  const go = walk(wrap).filter(n => n.tag === 'button' && n.textContent === 'Drop it').pop();
  go.fire('click');
  assert.equal(document.body.children.length, 0, 'a reason is asked for first: no sheet yet');
  const why = walk(wrap).find(n => n.tag === 'input');
  why.value = 'not needed';
  why.fire('input');
  go.fire('click');
  assert.equal(posts().length, 0);
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to Drop it');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.equal(posts().length, 1);
  assert.equal(posts()[0].body.choice, 'drop');
});

test('M2: the dashboard Add to Orders slides; Run test and the Orders tick box and time chips stay one tap', async () => {
  const { m, render } = await ordersRig();
  const dash = render(m.renderDashboard);
  calls.length = 0;
  const adds = walk(dash).filter(n => n.tag === 'button' && n.textContent === 'Add to Orders');
  assert.equal(adds.length, 1);
  adds[0].fire('click');
  assert.equal(posts().length, 0);
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to Add to Orders');
  slideFully(document.body.children[0]);
  await tick(40);
  assert.equal(posts().length, 1);
  assert.deepEqual(posts()[0].body, { key: 'test-1' });
  freshDocument();
  btn(dash, 'Run test').fire('click');
  assert.equal(document.body.children.length, 0, 'Run test opens no sheet');
  const orders = render(m.renderOrders);
  calls.length = 0;
  walk(orders).find(n => n.className === 'or-tick').fire('click');
  assert.equal(document.body.children.length, 0, 'a tick box is a tick: one tap, no sheet');
  const chip = walk(orders).find(n => (n.className || '').startsWith('or-chip') && !n.className.includes(' on'));
  chip.fire('click');
  assert.equal(document.body.children.length, 0, 'a time chip is a setting: one tap, no sheet');
});

// ---- M3 and M4: Approve slides, Cancel and the toast Undo stay one tap

test('M3: on a Cas action card Approve goes through the slide and Cancel does not', () => {
  const src = read('js/app.js');
  const at = src.indexOf("button.addEventListener('click', () => (decision === 'approve'");
  assert.ok(at > 0);
  const seg = src.slice(at, src.indexOf('buttons.append(button)', at));
  assert.match(seg, /decision === 'approve'\s*\? confirmThen\(\{[^}]*slideLabel\('approve'\)[^}]*\}, \(\) => answer\(decision\)\)\s*: answer\(decision\)/);
  assert.match(src, /\[SLIDE_WORDS\.approve, 'approve', 'cas-crimson-btn'\], \['Cancel', 'decline'/);
  assert.match(src, /return false;   \/\/ the slide sheet stays open/);
});

test('M4: the toast Undo never opens a slide, and the other one tap buttons stay one tap', () => {
  const desk = read('js/cas-desk.js');
  const toast = desk.slice(desk.indexOf('function toastNode'), desk.indexOf('function typingInName'));
  assert.match(toast, /button\('dk-link', 'Undo', \(\) => \{ const fn = _toast\.undo; _toast = null; fn\(\); \}\)/);
  assert.doesNotMatch(toast, /confirmThen|undoWithSlide|slide/i);
  const say = desk.slice(desk.indexOf("say(kind === 'undo'"), desk.indexOf('await load(true);', desk.indexOf("say(kind === 'undo'")));
  assert.match(say, /undoable \? \(\) => answer\(id, 'undo'\) : null/);
  assert.doesNotMatch(say, /confirmThen|undoWithSlide/);
  const tickBox = desk.slice(desk.indexOf('function tickBox'), desk.indexOf('function stepsList'));
  assert.doesNotMatch(tickBox, /confirmThen/);
  const orders = read('js/cas-orders.js');
  assert.doesNotMatch(orders.split('\n').find(l => l.includes("button('or-tick'")), /confirmThen/);
  assert.doesNotMatch(orders.split('\n').find(l => l.includes("button('or-chip'")), /confirmThen/);
});

// ---- T2, T10, T11: the words of the Done sheet, the undo sheet and the log lines

const logic = await import('../js/cas-desk-logic.js');
const effort = await import('../js/cas-effort.js');

test('T2: the Done sheet says how many steps are not ticked and that Done will mark them, with the right form for none, one, several and no steps', () => {
  assert.equal(logic.doneNoteText(4, 2), '2 steps are not ticked. Done will mark them for you.');
  assert.equal(logic.doneNoteText(4, 4), '4 steps are not ticked. Done will mark them for you.');
  assert.equal(logic.doneNoteText(4, 1), '1 step is not ticked. Done will mark it for you.');
  assert.equal(logic.doneNoteText(4, 0), 'All steps are ticked. Done finishes the card.');
  assert.equal(logic.doneNoteText(0, 0), 'Done finishes the card.');
  assert.equal(logic.doneNoteText(undefined, undefined), 'Done finishes the card.');
});

test('T2: the Done button on a card with three untouched steps opens a sheet that says so', () => {
  freshDocument();
  const box = desk.actions({ id: 'c-steps', title: 'Three steps', steps: ['a', 'b', 'c'] }, null);
  walk(box).find(n => n.tag === 'button' && n.textContent === 'Done').fire('click');
  const sheet = document.body.children[0];
  assert.equal(find(sheet, 'dk-sheetnote').textContent, '3 steps are not ticked. Done will mark them for you.');
  assert.equal(desk.doneNote({ id: 'c-none', steps: [] }), 'Done finishes the card.');
});

test('T2: the log line says what he ticked and what Done marked, and the phone takes the step count from the feed card while it is there', () => {
  const data = { feed: { items: [{ id: 'card-a', status: 'done', title: 'T', steps: ['1', '2', '3', '4'] }] }, done_log: [
    { title: 'T', project: 'p', date: '2026-11-29', card_id: 'card-a', steps_done_by_tap: 3 },
    { title: 'Gone', project: 'p', date: '2026-11-29', card_id: 'card-gone', steps_done_by_tap: 2 },
    { title: 'Plain', project: 'p', date: '2026-11-29', card_id: 'card-a' }] };
  const lines = desk.doneList(data).map(d => d.tap);
  assert.deepEqual(lines, ['You ticked 1 step. Done marked the other 3.', 'Done marked 2 steps for you.', '']);
});

test('T10: the undo sheet says "as not done" for a Done answer and "with no answer" for a choice; the line after an undo agrees', () => {
  assert.equal(desk.undoNote('Done', true), 'The card goes back on your list as not done. The XP it paid stays; answering again pays nothing extra.');
  assert.equal(desk.undoNote('Yes', true), 'The card goes back on your list with no answer. The XP it paid stays; answering again pays nothing extra.');
  assert.equal(desk.undoNote('', true), 'The card goes back on your list with no answer. The XP it paid stays; answering again pays nothing extra.');
  assert.equal(desk.undoNote('Done'), 'The card goes back on your list as not done.', 'no XP sentence when nothing is known to have paid');
  assert.doesNotMatch(read('js/cas-desk.js'), /with nothing chosen/);
  freshDocument();
  find(desk.doneRow({ ...LINE, answerWords: 'Done' }), 'dk-undo').fire('click');
  assert.equal(find(document.body.children[0], 'dk-sheetnote').textContent, desk.undoNote('Done'));
  assert.match(logic.undoneLine(1_800_000_000, 'Done', true), /^Undone at \d{1,2}:\d{2}\s?[AP]M\. The XP it paid stays; answering again pays nothing extra\.$/);
  assert.match(logic.undoneLine(1_800_000_000, 'Yes', true), /answering again pays nothing extra\.$/);
});

test('T11: a Done line does not repeat "Your answer: Done"; a choice keeps its answer; the orchestrator note is plain', () => {
  freshDocument();
  const said = row => walk(row).map(n => n.textContent).filter(t => /^Your answer/.test(t));
  assert.deepEqual(said(desk.doneRow({ ...LINE, note: '2026-11-29', answerWords: 'Done' })), []);
  assert.deepEqual(said(desk.doneRow({ ...LINE, note: '2026-11-29', answerWords: 'Done', answerWhy: 'it was quick' })), ['Your answer: Done (it was quick)']);
  assert.deepEqual(said(desk.doneRow({ ...LINE, note: '2026-11-29', answerWords: 'Yes' })), ['Your answer: Yes']);
  assert.equal(logic.ORCHESTRATOR_NOTE, 'Closed for you by the orchestrator from what you typed. No Undo here: ask the orchestrator.');
  assert.equal(effort.doneTapLine({ steps_done_by_tap: 2 }, 2), 'You ticked no steps. Done marked all 2 steps.');
});

// ---- T7 and T8: the XP tag after a tick, and the choice card line

test('T7: before any tick the tag is as it was; once ticked steps have paid it reads "140 XP left" and the tap line says why', () => {
  const p = { xp: 150, upTo: false, rule: 'old', picture: 'common' };
  assert.equal(effort.promiseTag(null, p, 'old'), '150 XP');
  const after = { ...p, xp: 140, paid: 10 };
  assert.equal(effort.promiseTag(null, after, 'old'), '140 XP left');
  assert.equal(effort.promiseTag(null, { ...after, upTo: true }, 'old'), 'up to 140 XP left');
  assert.equal(effort.whyLine(null, after), '10 XP already paid for ticked steps. 140 XP is what is left on this card. Tapping Done pays the rest, whether or not every step is ticked.');
  assert.match(effort.whyLine(null, { ...after, upTo: true }), /^10 XP already paid for ticked steps\. 140 XP is the most that is left on this card\./);
  assert.equal(effort.whyLine(null, p), 'Tapping Done pays all of it, whether or not every step is ticked.');
  for (const bad of [0, -3, 2.5, '10', null, undefined, 5000]) assert.equal(effort.promiseTag(null, { ...p, paid: bad }, 'old'), '150 XP', 'paid ' + bad);
  const sized = effort.promiseTag({ label: 'L', reason: 'r' }, { xp: 100, upTo: false, rule: 'effort', picture: 'common' }, 'effort');
  assert.equal(sized, 'L · 100 XP');
});

test('T7: a step that paid lowers the number once; a choice card, whose number does not move on the server, is left alone and never reads "left"', () => {
  const pv = { xp: 150, up_to: false, rule: 'old' };
  assert.equal(effort.lowerPreview(pv, false, 10), true);
  assert.equal(pv.xp, 140);
  assert.equal(effort.lowerPreview({ xp: 5 }, false, 10), true);
  const choice = { xp: 25, answered_by_choice: true };
  assert.equal(effort.lowerPreview(choice, false, 10), false);
  assert.equal(choice.xp, 25);
  const plain = { xp: 25 };
  assert.equal(effort.lowerPreview(plain, true, 10), false, 'a card that has choices');
  assert.equal(plain.xp, 25);
  assert.equal(effort.lowerPreview(null, false, 10), false);
  assert.equal(effort.lowerPreview({ xp: 50 }, false, 0), false);
  assert.match(read('js/cas-desk.js'), /if \(lowerPreview\(pv, choiceCard, gained\)\) paidAdd\(id, gained\);/);
});

test('T8: a choice card says each step pays its own XP (the step route pays any open card under the old rule); the other lines are unchanged', () => {
  const yes = { xp: 25, upTo: false, rule: 'old', picture: 'common', byChoice: true };
  assert.equal(effort.whyLine(null, yes, true), 'This is what tapping a choice pays. Each step you tick pays its own XP.');
  assert.doesNotMatch(read('js/cas-effort.js'), /not paid by a choice/);
  assert.equal(effort.promiseTag(null, yes, 'old', true), '25 XP');
  assert.equal(effort.promiseTag(null, { ...yes, byChoice: undefined }, 'old', true), 'Decision bonus only');
  assert.match(effort.whyLine(null, { ...yes, byChoice: undefined }, true), /does not pay the steps/);
});

// ---- T9: a tick that is waiting says so and keeps saying so; a saved tick keeps its Saved line

test('T9: a tick that could not be sent shows "Not sent yet" and keeps it until it is saved; a saved tick keeps "Saved." after the short notes are gone', async () => {
  freshDocument();
  calls.length = 0;
  const lineOf = (ol, i) => { const li = ol.children[i]; const l = walk(li).find(n => (n.className || '').startsWith('dk-tickline')); return l ? { text: l.textContent, cls: l.className } : null; };
  const tickBox = (ol, i) => walk(ol.children[i]).find(n => n.className === 'dk-tick');
  desk.setSendOptions({ apiBase: 'https://api.test', getToken: () => 'tok' });
  reply = () => new Error('offline');
  let ol = desk.stepsList(['first', 'second'], null, new Set(), 'card-t9');
  assert.equal(lineOf(ol, 0), null, 'nothing to say before a tick');
  tickBox(ol, 0).fire('click');
  await tick(60);
  ol = desk.stepsList(['first', 'second'], null, new Set(), 'card-t9');
  assert.deepEqual(lineOf(ol, 0), { text: 'Not sent yet', cls: 'dk-tickline unsent' });
  assert.equal(lineOf(ol, 1), null);
  assert.equal(tickBox(ol, 0).attrs['aria-checked'], 'true', 'the box still shows ticked');
  tickBox(ol, 0).fire('click');   // tapping a waiting tick explains itself for a moment
  ol = desk.stepsList(['first', 'second'], null, new Set(), 'card-t9');
  assert.equal(lineOf(ol, 0).text, 'Not sent yet. It sends when the signal is back.');
  reply = () => okJson({ ok: true, steps_done: [0, 1], xp_gained: 10 });
  tickBox(ol, 1).fire('click');
  await tick(80);
  ol = desk.stepsList(['first', 'second'], null, new Set(), 'card-t9');
  assert.equal(lineOf(ol, 1).text, 'Saved. +10 XP.');
  assert.equal(lineOf(ol, 0).text.startsWith('Not sent yet'), false, 'once saved the waiting line is gone');
  assert.match(lineOf(ol, 0).text, /^Saved\./);
  await tick(6300);
  ol = desk.stepsList(['first', 'second'], null, new Set(), 'card-t9');
  assert.equal(lineOf(ol, 1).text, 'Saved. +10 XP.', 'it does not vanish after the 6 second note time');
  assert.match(lineOf(ol, 0).text, /^Saved\./);
  assert.equal(lineOf(ol, 1).cls, 'dk-tickline');
});

test('T9: the waiting line is its own colour and the Saved words are fixed text set with textContent', () => {
  assert.match(css, /\.dk-steps li \.dk-tickline\.unsent \{[^}]*color: #7e231d/);
  const src = read('js/cas-desk.js');
  assert.match(src, /const UNSENT = 'Not sent yet';/);
  assert.doesNotMatch(src.slice(src.indexOf('function tickLine'), src.indexOf('function tickNote')), /innerHTML/);
});

// ---- versions: the phones fetch the new files

test('v130: the service worker, the page, the stylesheet and every importer of a changed module carry the new number', () => {
  assert.match(read('sw.js'), /const VERSION = 'jarvis-cas-v130'/);
  assert.match(read('index.html'), /js\/app\.js\?v=cas130/);
  assert.match(read('index.html'), /css\/cas-desk\.css\?v=36/);
  const files = ['js/app.js', 'js/cas-desk.js', 'js/cas-orders.js'].map(read).join('\n');
  for (const m of ['cas-desk', 'cas-slide', 'cas-orders', 'cas-effort', 'cas-ticks', 'cas-desk-logic']) {
    const tags = [...files.matchAll(new RegExp('\\./' + m + '\\.js\\?v=(cas\\d+)', 'g'))].map(x => x[1]);
    if (m !== 'cas-desk' || tags.length) assert.ok(tags.length, m + ' is imported');
    assert.ok(tags.every(t => t === (m === 'cas-ticks' ? 'cas129' : 'cas130')), m + ' carries its number everywhere: ' + tags);
  }
  assert.ok(read('sw.js').includes("'js/cas-slide.js'"), 'the slide module is in the offline list');
});
