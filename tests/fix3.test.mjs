import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const fakeNode = tag => {
  const node = { tag, dataset: {}, className: '', textContent: '', children: [], type: '', attrs: {}, style: {}, listeners: {}, tabIndex: -1, clientWidth: 300, value: '',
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
const okJson = body => ({ ok: true, status: 200, json: async () => body });
const errJson = (status, body = {}) => ({ ok: false, status, json: async () => body });
let reply = () => okJson({ ok: true });
globalThis.fetch = async (url, o) => { calls.push({ url: String(url), method: o && o.method, body: o && o.body ? JSON.parse(o.body) : null }); const r = reply(String(url), o); if (r instanceof Error) throw r; return r; };

const desk = await import('../js/cas-desk.js');
const slide = await import('../js/cas-slide.js');
const walk = (node, out = []) => { out.push(node); (node.children || []).forEach(c => walk(c, out)); return out; };
const find = (root, cls) => walk(root).find(n => n.className === cls || (n.className || '').split(' ').includes(cls));
const wait = (ms = 15) => new Promise(r => setTimeout(r, ms));
const slideFully = sheet => { const knob = find(sheet, 'dk-knob'); knob.clientWidth = 46; knob.fire('pointerdown', { clientX: 0, pointerId: 1 }); knob.fire('pointerup', { clientX: 400 }); };
const btn = (root, text) => walk(root).find(n => n.tag === 'button' && n.textContent === text);
desk.setSendOptions({ apiBase: 'https://api.test', getToken: () => 'tok' });

const STEPS = ['first', 'second', 'third'];
const draw = id => desk.stepsList(STEPS, null, new Set(), id);
const boxOf = (ol, i) => walk(ol.children[i]).find(n => n.className === 'dk-tick');
const lineOf = (ol, i) => { const l = walk(ol.children[i]).find(n => (n.className || '').startsWith('dk-tickline')); return l ? l.textContent : null; };

// ---- a fake Desk read and a fake step route (made-up numbers, never the real server)

let serverXp = 100, serverToday = 40, serverPv = 50, serverSteps = [];
const deskBody = (opts = {}) => ({ now: 1_800_000_000, feed: { items: [{ id: 'rc', title: 'Made up card', project: 'p', status: 'open', steps: STEPS, ...(opts.choices ? { choices: [{ label: 'A' }, { label: 'B' }] } : {}) }] },
  progress: { xp: serverXp, rank: { index: 2, name: 'Amateur', at: 50, next_at: 5000, next_name: 'Beginner' }, today: { xp: serverToday, cards: 1 }, xp_rule: 'old' },
  xp_preview: { rc: { xp: serverPv, up_to: false, rule: 'old', picture: 'common', answered_by_choice: !!opts.choices } }, steps_done: { rc: serverSteps } });
let stepReply = () => okJson({ ok: true });
let deskDelay = 0;   // a slow Desk read: lets a test look at the screen between the answer and the next read
const slowly = body => (deskDelay ? new Promise(r => setTimeout(() => r(okJson(body)), deskDelay)) : okJson(body));
let deskOpts = {};
reply = url => (url.endsWith('/api/station/desk') ? slowly(deskBody(deskOpts)) : url.endsWith('/desk/step') ? stepReply() : okJson({ ok: true }));
desk.preloadDesk();
await wait(80);
const xpNow = () => desk.deskProgress().xp;
const todayNow = () => desk.deskProgress().today.xp;
const TICKED = { ok: true, steps_done: [0], xp_gained: 10, rank_up: null };
const UNT = (back, line) => ({ ok: true, steps_done: [], xp_gained: 0, rank_up: null, unticked: true, xp_paid: false, ...(back === undefined ? {} : { xp_refunded: back }), line });
const tapStep = async (i, answer) => { stepReply = typeof answer === 'function' ? answer : () => okJson(answer); boxOf(draw('rc'), i).fire('click'); await wait(70); };

// ---- item 1: untick with refund

test('R1: an untick that took XP back lowers the header, today and the card tag at once, shows the server line, and a re-tick adds it back once', async () => {
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc')], [100, 40, { xp: 50, paid: 0 }]);
  await tapStep(0, TICKED);
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc')], [110, 50, { xp: 40, paid: 10 }], 'the tick paid 10');
  await tapStep(0, UNT(10, 'Unticked. 10 XP taken back.'));
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc')], [100, 40, { xp: 50, paid: 0 }], 'header, today and the tag are back where they were');
  assert.equal(lineOf(draw('rc'), 0), 'Unticked. 10 XP taken back.', 'the server words, not the phone own');
  await tapStep(0, TICKED);
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc')], [110, 50, { xp: 40, paid: 10 }], 'the re-tick adds xp_gained once');
  await tapStep(0, UNT(10, 'Unticked. 10 XP taken back.'));
  serverXp = 100; serverToday = 40; serverPv = 50;
});

test('R1: an older server answer (no xp_refunded) moves no number and shows its own line', async () => {
  await tapStep(1, { ok: true, steps_done: [1], xp_gained: 10, rank_up: null });
  const before = [xpNow(), todayNow(), desk.xpLeftOf('rc')];
  await tapStep(1, { ...UNT(undefined, 'Unticked. The XP it paid stays.'), xp_paid: true });
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc')], before);
  assert.equal(lineOf(draw('rc'), 1), 'Unticked. The XP it paid stays.');
});

test('R1: a refund of 0 moves nothing, and no number goes below zero', async () => {
  await tapStep(2, { ok: true, steps_done: [2], xp_gained: 10, rank_up: null });
  const before = [xpNow(), todayNow()];
  await tapStep(2, UNT(0, 'Unticked.'));
  assert.deepEqual([xpNow(), todayNow()], before);
  await tapStep(2, { ok: true, steps_done: [2], xp_gained: 10, rank_up: null });
  serverXp = 3; serverToday = 2;   // the phone holds a small figure; a refund of 10 must stop at zero
  await desk.reloadDesk(); await wait(70);
  await tapStep(2, UNT(10, 'Unticked. 10 XP taken back.'));
  assert.deepEqual([xpNow(), todayNow()], [0, 0]);
  serverXp = 100; serverToday = 40; serverPv = 50;
  await desk.reloadDesk(); await wait(70);
});

test('R1 (L6): a Desk read that lands while an untick answer is on its way already holds the refund: nothing is lowered twice, and the screen asks again', async () => {
  await tapStep(0, TICKED);
  let release;
  stepReply = () => new Promise(r => { release = () => r(okJson(UNT(10, 'Unticked. 10 XP taken back.'))); });
  boxOf(draw('rc'), 0).fire('click');
  await wait(30);
  serverXp = 100; serverToday = 40; serverPv = 50;   // the server has refunded: this read holds it
  await desk.reloadDesk(); await wait(70);
  assert.equal(xpNow(), 100);
  deskDelay = 150;
  release(); await wait(50);
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc').xp], [100, 40, 50], 'not 90, not 60, even before the screen asks again');
  await wait(250); deskDelay = 0;
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc').xp], [100, 40, 50]);
});

test('R1 (L6): a tick answer that lands after a Desk read that already holds the payment does not lower the tag or raise the header a second time', async () => {
  let release;
  stepReply = () => new Promise(r => { release = () => r(okJson(TICKED)); });
  boxOf(draw('rc'), 0).fire('click');
  await wait(30);
  serverXp = 110; serverToday = 50; serverPv = 40; serverSteps = [0];   // the server has paid: this read holds it
  await desk.reloadDesk(); await wait(70);
  deskDelay = 150;
  release(); await wait(50);
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc').xp], [110, 50, 40], 'not 120, not 30, even before the screen asks again');
  await wait(250); deskDelay = 0;
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc').xp], [110, 50, 40]);
  serverXp = 100; serverToday = 40; serverPv = 50; serverSteps = [];
  await desk.reloadDesk(); await wait(70);
});

test('R1: on a choice card the tag number does not move with a tick or its refund (the server counts the ticked steps in it), the header does', async () => {
  deskOpts = { choices: true }; serverXp = 100; serverToday = 40; serverPv = 50; serverSteps = [];
  await desk.reloadDesk(); await wait(70);
  await tapStep(2, { ok: true, steps_done: [2], xp_gained: 10, rank_up: null });
  assert.deepEqual([xpNow(), desk.xpLeftOf('rc')], [110, { xp: 50, paid: 0 }]);
  await tapStep(2, UNT(10, 'Unticked. 10 XP taken back.'));
  assert.deepEqual([xpNow(), desk.xpLeftOf('rc')], [100, { xp: 50, paid: 0 }], 'the choice card tag stays at the server number');
  deskOpts = {};
  await desk.reloadDesk(); await wait(70);
});

test('R1: the refund moves the tag only on a card that is not a choice card, and the untick answer value is checked as a whole number', () => {
  const eff = read('js/cas-effort.js');
  assert.match(eff, /export function raisePreview\(pv, choiceCard, back\)/);
  const src = read('js/cas-desk.js');
  assert.match(src, /Number\.isInteger\(out\.json\.xp_refunded\) && out\.json\.xp_refunded > 0 && out\.json\.xp_refunded <= 1000/);
});

// ---- item 2: wording

test('W: the Station holds no line that says the XP stays after an untick, and one wording for the same thing after an undo', () => {
  const files = readdirSync(new URL('../js/', import.meta.url)).filter(f => f.endsWith('.js'));
  const all = files.map(f => [f, read('js/' + f)]);
  for (const [f, src] of all) {
    assert.doesNotMatch(src, /doing it again/, f + ': one wording ("answering again") for the same thing');
    if (f !== 'cas-desk-logic.js') assert.doesNotMatch(src, /XP it paid stays/, f + ': only the undo sentence holds this text');
  }
  const logic = read('js/cas-desk-logic.js');
  assert.match(logic, /The XP it paid stays; answering again pays nothing extra\./);
  const desk = read('js/cas-desk.js');
  const off = desk.slice(desk.indexOf('function tickOff'), desk.indexOf('const _sync'));
  assert.doesNotMatch(off, /stays/, 'the untick answer shows the server line, with no claim of its own about XP');
});

// ---- item 3: no second celebration when nothing is paid

const ITEM = { id: 'dn', title: 'A card', steps: ['one'] };
const doneWith = async body => {
  freshDocument();
  reply = url => (url.endsWith('/answer') ? okJson(body) : url.endsWith('/api/station/desk') ? okJson(deskBody()) : okJson({ ok: true }));
  btn(desk.actions(ITEM, null), 'Done').fire('click');
  slideFully(document.body.children[0]);
  await wait(80);
  return desk.lastToast();
};
test('C: a Done that paid XP keeps its line; a Done that paid nothing says it is saved and that nothing more was paid', async () => {
  assert.equal(await doneWith({ ok: true, line: 'Marked done.', xp_gained: 25, rank_up: null }), 'Marked done. +25 XP');
  assert.equal(await doneWith({ ok: true, line: 'Marked done. Opens: Next card.', xp_gained: 0, rank_up: null }), 'Marked done. Opens: Next card.', 'the server line is kept, and the word paid is not said on a card with no sign of payment');
  assert.equal(await doneWith({ ok: true, xp_gained: 0, rank_up: null }), 'Saved.', 'no server line and nothing gained: a plain Saved.');
  assert.equal(await doneWith({ ok: true, line: 'Marked done.' }), 'Marked done.', 'no xp_gained at all is also nothing gained');
});

test('C: after an undo that said the card had paid, a second Done says why nothing more was paid; the first Done never celebrates a payment that did not happen', async () => {
  freshDocument();
  const withDn = () => { const b = deskBody(); b.feed.items.push({ id: 'dn', title: 'A card', project: 'p', status: 'open', steps: ['one'] }); return b; };
  reply = url => (url.endsWith('/answer') ? okJson({ ok: true, xp_paid: true, line: 'Undone. Back on your list. The XP it paid stays; answering again pays nothing extra.' }) : url.endsWith('/api/station/desk') ? okJson(withDn()) : okJson({ ok: true }));
  const row = desk.doneRow({ title: 'A card', project: 'p', note: '', seen: 1, earned: '', tap: '', id: 'dn', undoable: true, undoneAt: null, answerWords: 'Done', answerWhy: '', fromOrchestrator: false, xpEarned: true });
  find(row, 'dk-undo').fire('click');
  slideFully(document.body.children[0]);
  await wait(80);
  reply = url => (url.endsWith('/answer') ? okJson({ ok: true, line: 'Marked done. Opens: Next card.', xp_gained: 0, rank_up: null }) : url.endsWith('/api/station/desk') ? okJson(withDn()) : okJson({ ok: true }));
  freshDocument();
  btn(desk.actions(ITEM, null), 'Done').fire('click');
  slideFully(document.body.children[0]);
  await wait(80);
  assert.equal(desk.lastToast(), 'Marked done. Opens: Next card. Nothing more was paid, this card already paid.');
  assert.equal(desk.nothingPaidLine(true, undefined), 'Saved. Nothing more was paid, this card already paid.', 'evidence and no server line');
  assert.equal(desk.nothingPaidLine(false, 'Marked done.'), 'Marked done.');
});

test('C2 (L5): what the phone knows about a card that paid is forgotten on sign-out and when a Desk read no longer lists the card as open', async () => {
  const undoPaid = async () => {
    freshDocument();
    reply = url => (url.endsWith('/answer') ? okJson({ ok: true, xp_paid: true, line: 'Undone.' }) : url.endsWith('/api/station/desk') ? okJson(deskBody()) : okJson({ ok: true }));
    const row = desk.doneRow({ title: 'A card', project: 'p', note: '', seen: 1, earned: '', tap: '', id: 'dn', undoable: true, undoneAt: null, answerWords: 'Done', answerWhy: '', fromOrchestrator: false, xpEarned: true });
    find(row, 'dk-undo').fire('click');
    slideFully(document.body.children[0]);
    await wait(80);   // the Desk read after it does not list "dn" as open
  };
  await undoPaid();
  assert.equal(await doneWith({ ok: true, line: 'Marked done.', xp_gained: 0 }), 'Marked done.', 'a Desk read without the card open cleared it');
  await undoPaid();
  desk.forgetPlace();
  assert.equal(await doneWith({ ok: true, line: 'Marked done.', xp_gained: 0 }), 'Marked done.', 'sign-out cleared it');
});

test('C3 (L3): behaviour of the celebration: the creature cheers on a Done that gained XP and stays still on one that gained none', async () => {
  const cre = await import('../js/cas-creature.js?v=cas123');
  const REW = { xs: { xp: 20, step: 'common' }, s: { xp: 40, step: 'common' }, m: { xp: 60, step: 'common' }, l: { xp: 100, step: 'uncommon' }, xl: { xp: 160, step: 'rare', animated: true } };
  const body = { creature: { number: 1, phase: 'creature', xp_in: 480, xp_to_next: 170, next_label: 'Level 3', level: 2, stage: 'hatchling', species: 'lava', rarity: 'common', name: null, suggested_name: 'Ember', traits: [], mood: 'awake', next_reward: REW, art: { still: null, loop: null } }, stable: [], epoch: 'x', professional_mode_hidden: false, files: [] };
  cre.initCreature({ apiBase: 'https://api.test', getToken: () => 'tok', fetch: async () => okJson(body) });
  assert.ok(await cre.loadCreature(true), 'the creature is shown, so a cheer would show');
  assert.equal(cre.lastEmote(), '');
  await doneWith({ ok: true, line: 'Marked done.', xp_gained: 0, rank_up: null });
  assert.equal(cre.lastEmote(), '', 'no XP gained: no celebration');
  await doneWith({ ok: true, line: 'Marked done.' });
  assert.equal(cre.lastEmote(), '', 'no xp_gained key: no celebration');
  assert.equal(await doneWith({ ok: true, line: 'Marked done.', xp_gained: 25, rank_up: null }), 'Marked done. +25 XP');
  assert.notEqual(cre.lastEmote(), '', 'XP gained: it cheers');
  cre.forgetCreature();
});

test('C: the celebration plays only when xp_gained is a whole number above 0', () => {
  const src = read('js/cas-desk.js');
  assert.match(src, /const paidNow = Number\.isInteger\(res\.json\.xp_gained\) && res\.json\.xp_gained > 0;/);
  assert.match(src, /\(kind === 'done' \|\| kind === 'choice'\) && paidNow\) \{ try \{ cheer\(res\.json\.xp_gained\)/);
});

// ---- item 4 and 5: Stuck and Send to Cas keep the sheet on a failed send; the retry slide reads "Slide to try again"

test('S: Stuck with a failed send keeps the sheet open with what he typed and the retry slide; the next slide sends again and the sheet goes', async () => {
  freshDocument();
  calls.length = 0;
  reply = url => (url.endsWith('/answer') ? errJson(500) : okJson({ ok: true }));
  const box = desk.actions({ id: 'sk', title: 'A card', steps: ['one'] }, null);
  const typed = find(box, 'dk-whyin');
  typed.value = 'I am stuck on the form';
  typed.fire('input');
  btn(box, 'Stuck').fire('click');
  const sheet = document.body.children[0];
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to send to Cas');
  slideFully(sheet);
  await wait(60);
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(find(sheet, 'dk-sheetfail').hidden, false);
  assert.equal(find(sheet, 'dk-sheetfail').textContent, 'Not saved. Try again.');
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to try again');
  assert.equal(find(desk.whyInput('sk', 'x'), 'dk-whyin').value, 'I am stuck on the form', 'what he typed is still there');
  reply = url => (url.endsWith('/answer') ? okJson({ ok: true, line: 'Cas is working on it.' }) : okJson({ ok: true }));
  slideFully(sheet);
  await wait(80);
  assert.equal(calls.filter(c => c.url.endsWith('/answer')).length, 2);
  assert.equal(document.body.children.length, 0, 'the sheet closed once the server took it');
});

test('S: Send to Cas with a failed send keeps the sheet open on the retry slide and sends again from there', async () => {
  freshDocument();
  calls.length = 0;
  let fail = true;
  const sent = [];
  desk.setSendOptions({ send: async m => { sent.push(m); if (fail) throw new Error('offline'); } });
  reply = url => (url.endsWith('/answer') ? okJson({ ok: true, line: 'Marked done.', xp_gained: 0 }) : okJson({ ok: true }));
  const kid = desk.kidCard({ id: 'kid1', title: 'Fix it', cas_prompt: 'Please fix the form', status: 'open' }, false, null, { id: 'par', title: 'Parent' }, 'why', '');
  btn(kid, 'Send to Cas').fire('click');
  const sheet = document.body.children[0];
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to Send to Cas');
  slideFully(sheet);
  await wait(60);
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(find(sheet, 'dk-sheetfail').textContent, 'Not sent. Try again.');
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to try again');
  assert.equal(calls.filter(c => c.url.endsWith('/answer')).length, 0, 'nothing was marked done');
  fail = false;
  slideFully(sheet);
  await wait(80);
  assert.equal(sent.length, 2);
  assert.equal(document.body.children.length, 0);
  assert.equal(desk.lastToast(), 'Sent to Cas.');
  desk.setSendOptions({ send: null });
});

test('M2b: Send to Cas where the message goes and the answer call fails once: the retry sends the answer again, never the message, and the sheet closes once', async () => {
  freshDocument();
  calls.length = 0;
  let failAnswer = true;
  const sent = [];
  desk.setSendOptions({ send: async m => { sent.push(m); } });
  reply = url => (url.endsWith('/answer') ? (failAnswer ? errJson(500) : okJson({ ok: true, line: 'Marked done.', xp_gained: 0 })) : okJson({ ok: true }));
  const kid = desk.kidCard({ id: 'kid2', title: 'Fix it too', cas_prompt: 'Please fix the page', status: 'open' }, false, null, { id: 'par', title: 'Parent' }, 'why', '');
  btn(kid, 'Send to Cas').fire('click');
  const sheet = document.body.children[0];
  slideFully(sheet);
  await wait(60);
  assert.equal(sent.length, 1, 'the message went');
  assert.equal(calls.filter(c => c.url.endsWith('/answer')).length, 1, 'marking it done failed');
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(find(sheet, 'dk-slidelabel').textContent, 'Slide to try again');
  failAnswer = false;
  slideFully(sheet);
  await wait(80);
  assert.equal(sent.length, 1, 'the message was not sent a second time');
  assert.equal(calls.filter(c => c.url.endsWith('/answer')).length, 2, 'the answer was sent again');
  assert.equal(document.body.children.length, 0, 'the sheet closed once');
  assert.equal(desk.lastToast(), 'Sent to Cas.');
  desk.setSendOptions({ send: null });
});

test('R1 (L1): an untick answer that lands while a Desk read is still on its way moves no number; the read after it brings the refund once', async () => {
  deskOpts = {};
  reply = url => (url.endsWith('/api/station/desk') ? slowly(deskBody(deskOpts)) : url.endsWith('/desk/step') ? stepReply() : okJson({ ok: true }));
  freshDocument();
  serverXp = 100; serverToday = 40; serverPv = 50; serverSteps = [];
  await desk.reloadDesk(); await wait(70);
  serverXp = 110; serverToday = 50; serverPv = 40; serverSteps = [0];   // the server holds the payment
  await tapStep(0, TICKED);
  assert.deepEqual([xpNow(), desk.xpLeftOf('rc').xp], [110, 40]);
  serverXp = 110; serverToday = 50; serverPv = 40; serverSteps = [0];   // what a read that started before the server took the untick holds
  deskDelay = 120;
  const inFlight = desk.reloadDesk();
  serverXp = 100; serverToday = 40; serverPv = 50; serverSteps = [];     // what the next read holds
  stepReply = () => okJson(UNT(10, 'Unticked. 10 XP taken back.'));
  boxOf(draw('rc'), 0).fire('click');
  await wait(40);
  assert.equal(xpNow(), 110, 'the answer moved nothing while the older read was still out');
  await inFlight; await wait(450); deskDelay = 0;
  assert.deepEqual([xpNow(), todayNow(), desk.xpLeftOf('rc').xp], [100, 40, 50], 'the second read holds the refund, once');
});

test('S: the retry label is "Slide to try again" in lower case, and no other slide word is changed', () => {
  assert.equal(slide.SLIDE_RETRY, 'Slide to try again');
  assert.doesNotMatch(read('js/cas-slide.js') + read('js/cas-desk.js') + read('js/cas-orders.js'), /Slide to Try again/);
  const s = slide.slideSheet({ title: 't', label: 'Slide to X', retryLabel: slide.SLIDE_RETRY }, () => {}, () => {});
  assert.equal(find(s, 'dk-slidelabel').textContent, 'Slide to X');
  s.fail('no');
  assert.equal(find(s, 'dk-slidelabel').textContent, 'Slide to try again');
  const plain = slide.slideSheet({ title: 't', label: 'Slide to X' }, () => {}, () => {});
  plain.fail('no');
  assert.equal(find(plain, 'dk-slidelabel').textContent, 'Slide to X', 'a sheet that asks for no retry label keeps its own');
  assert.equal(slide.slideLabel('addToOrders'), 'Slide to Add to Orders');
});

// ---- orders rig (as the earlier rounds)

const ordersJson = { rows: [{ key: 'k1', kind: 'card', id: 'listed', title: 'Listed', minutes: 10, why: 'x', done: false, one_tap: true }], day: '2026-11-27', kind: 'weekday', budget: 30, budgets: [30, 60], sittings: [], streak: 1,
  questions: [{ key: 'q1', title: 'Old thing', carried: 6 }] };
const dashJson = { loops: [{ name: 'Loop A', status: 'running', needs: [], proof: { state: 'not_proven', test_item_id: 'test-1' } }], numbers: [] };
async function ordersRig() {
  freshDocument();
  calls.length = 0;
  reply = url => (url.endsWith('/orders') ? okJson(ordersJson) : url.endsWith('/dashboard') ? okJson(dashJson) : okJson(ordersJson));
  const m = await import('../js/cas-orders.js?t=fix3');
  m.initOrders({ apiBase: 'https://api.test', getToken: () => 'tok', redraw: () => {}, showOrders() {}, openCard() {}, unavailable() {} });
  await m.loadOrders(true);
  await m.loadDashboard(true);
  const render = fn => { const wrap = fakeNode('div'); fn(wrap); return wrap; };
  return { m, render };
}
const posts = () => calls.filter(c => c.method === 'POST');

test('S: the Add to Orders button after a failed add reads Try again and its slide reads "Slide to try again"; before a failure it is "Slide to Add to Orders"', async () => {
  const { m } = await ordersRig();
  const item = { id: 'ad1', title: 'Card to add', status: 'open', steps: ['x'] };
  btn(m.addRow(item), 'Add to Orders').fire('click');
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to Add to Orders');
  freshDocument();
  reply = url => (url.endsWith('/orders/add') ? new Error('offline') : okJson(ordersJson));
  const sheetOpen = btn(m.addRow(item), 'Add to Orders');
  sheetOpen.fire('click');
  slideFully(document.body.children[0]);
  await wait(60);
  freshDocument();
  const retry = btn(m.addRow(item), 'Try again');
  assert.ok(retry, 'the button reads Try again');
  retry.fire('click');
  assert.equal(find(document.body.children[0], 'dk-slidelabel').textContent, 'Slide to try again');
});

// ---- item 7: the missing tests

test('M2: a failed send in Orders keeps the sheet open on "Not saved. Try again." and the next full slide sends again (change())', async () => {
  const { m, render } = await ordersRig();
  const wrap = render(m.renderOrders);
  calls.length = 0;
  reply = url => (url.endsWith('/orders/resolve') ? errJson(422, { detail: 'nothing to split' }) : okJson(ordersJson));
  btn(wrap, 'Split it smaller').fire('click');
  const sheet = document.body.children[0];
  slideFully(sheet);
  await wait(60);
  assert.equal(posts().length, 1);
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(find(sheet, 'dk-sheetfail').hidden, false);
  assert.equal(find(sheet, 'dk-sheetfail').textContent, 'Nothing to split.', 'the server words, not a default');
  reply = url => (url.endsWith('/orders/resolve') ? okJson(ordersJson) : okJson(ordersJson));
  slideFully(sheet);
  await wait(60);
  assert.equal(posts().length, 2, 'sent again');
  assert.equal(document.body.children.length, 0, 'the sheet went once it worked');
});

test('M2: a failed Add to Orders on the dashboard keeps the sheet open and says so; the next slide sends again', async () => {
  const { m, render } = await ordersRig();
  const dash = render(m.renderDashboard);
  calls.length = 0;
  reply = url => (url.endsWith('/orders/add') ? errJson(429) : okJson(ordersJson));
  btn(dash, 'Add to Orders').fire('click');
  const sheet = document.body.children[0];
  slideFully(sheet);
  await wait(60);
  assert.equal(posts().length, 1);
  assert.equal(document.body.children.length, 1, 'the sheet is still open');
  assert.equal(find(sheet, 'dk-sheetfail').textContent, 'Too many changes in a minute. Wait a moment.', 'the server reason, not a default');
  reply = url => okJson(ordersJson);
  slideFully(sheet);
  await wait(60);
  assert.equal(posts().length, 2);
  assert.equal(document.body.children.length, 0);
});

test('M2: signing out clears what the ticked steps paid (desk-tick-paid), his place and his waiting ticks', () => {
  store['desk-tick-paid'] = JSON.stringify({ rc: 10 });
  store['desk-card-place'] = JSON.stringify({ v: 1, tab: 'desk', open: 'rc', scroll: 0, rel: null, at: Date.now(), ticks: { rc: [0] } });
  store['desk-tick-queue'] = JSON.stringify({ v: 1, q: { rc: [1] }, un: {}, o: {}, s: [['rc', 1]] });
  desk.forgetPlace();
  assert.equal(store['desk-tick-paid'], undefined);
  assert.equal(store['desk-tick-queue'], undefined);
  assert.doesNotMatch(store['desk-card-place'] || '', /"rc"/);
});

test('M2: after a plain refusal of an untick the phone puts the tick back in its own memory (the stored place), not only on the screen', async () => {
  serverSteps = []; serverXp = 100; serverToday = 40; serverPv = 50;
  reply = url => (url.endsWith('/api/station/desk') ? okJson(deskBody()) : url.endsWith('/desk/step') ? stepReply() : okJson({ ok: true }));
  await desk.reloadDesk(); await wait(70);
  const ticksOf = () => (JSON.parse(store['desk-card-place'] || '{"ticks":{}}').ticks.rc || []);
  await tapStep(1, { ok: true, steps_done: [1], xp_gained: 0, rank_up: null });
  assert.ok(ticksOf().includes(1), 'ticked and saved');
  await tapStep(1, () => errJson(422, { detail: 'that card is held or waiting on another card' }));
  assert.equal(lineOf(draw('rc'), 1), 'That card is held or waiting on another card.');
  assert.ok(ticksOf().includes(1), 'the refusal put the tick back in the stored place');
});

// ---- item 8: version

test('V: the build is v130, and every changed module and its importers carry cas130, with no older tag left on them', () => {
  assert.match(read('sw.js'), /const VERSION = 'jarvis-cas-v130'/);
  const changed = ['cas-desk.js', 'cas-slide.js', 'cas-effort.js', 'cas-orders.js', 'cas-desk-logic.js'];
  const everywhere = ['index.html', ...readdirSync(new URL('../js/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => 'js/' + f)].map(read).join('\n');
  for (const f of changed) {
    const tags = [...everywhere.matchAll(new RegExp(f.replace('.', '\\.') + '\\?v=(\\w+)', 'g'))].map(x => x[1]);
    assert.ok(tags.length > 0, f + ' is imported');
    assert.deepEqual([...new Set(tags)], ['cas130'], f + ' carries only cas130');
  }
  assert.match(read('index.html'), /app\.js\?v=cas130/);
  assert.doesNotMatch(read('index.html'), /app\.js\?v=cas129/);
});
