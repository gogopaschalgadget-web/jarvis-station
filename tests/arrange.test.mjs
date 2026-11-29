import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ORDER_KEY, SAVED_CAP, readOrder, writeOrder, clearOrder, applyOrder, moveTile, mergeOrder, makeArranger, appearanceCardHtml } from '../js/cas-arrange.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const store = (init = {}) => {
  const m = { ...init };
  return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
};

const fakeDoc = () => {
  const doc = { focused: null };
  const mk = tag => {
    const n = { tag, className: '', textContent: '', children: [], attrs: {}, listeners: {}, disabled: false, type: '',
      append(...k) { n.children.push(...k); },
      setAttribute(k, v) { n.attrs[k] = v; },
      addEventListener(t, fn, cap) { (n.listeners[t] = n.listeners[t] || []).push({ fn, cap: !!cap }); },
      focus(o) { doc.focused = n; n.focusOpts = o; },
      click() { const ev = { preventDefault() { ev.prevented = true; }, stopPropagation() { ev.stopped = true; } }; (n.listeners.click || []).forEach(l => l.fn(ev)); return ev; } };
    return n;
  };
  doc.createElement = mk;
  doc.body = mk('body');
  return doc;
};
const all = (n, out = []) => { out.push(n); (n.children || []).forEach(c => all(c, out)); return out; };
const byClass = (root, cls) => all(root).filter(n => (n.className || '').split(' ').includes(cls));

const groupsOf = (doc, ids) => ids.map(id => {
  const node = doc.createElement('div'); node.className = 'tile-' + id; node.opened = 0;
  node.addEventListener('click', () => { node.opened++; });
  return { id, label: id[0].toUpperCase() + id.slice(1), nodes: [node] };
});

const USUAL = ['creature', 'rank', 'numbers', 'report:Money'];

test('order apply: a saved order is followed, with no saved order today\'s order stays', () => {
  assert.deepEqual(applyOrder(USUAL, ['rank', 'creature', 'numbers', 'report:Money']), ['rank', 'creature', 'numbers', 'report:Money']);
  assert.deepEqual(applyOrder(USUAL, null), USUAL);
  assert.deepEqual(applyOrder(USUAL, []), USUAL);
});

test('unknown ids in the saved order are ignored; new tiles go to the end in their usual place', () => {
  assert.deepEqual(applyOrder(USUAL, ['gone', 'numbers', 'rank', 'gone2']), ['numbers', 'rank', 'creature', 'report:Money']);
  assert.deepEqual(applyOrder(['a', 'b', 'c'], ['c', 'c', 'a']), ['c', 'a', 'b']);
});

test('a broken, blocked or other-version saved value falls back to the usual order without an error', () => {
  for (const bad of ['{nope', 'null', '"x"', '{"v":1}', '{"v":1,"order":"rank"}', '{"v":2,"order":["rank"]}', '{"v":1,"order":[1,2]}', '']) {
    assert.equal(readOrder(store({ [ORDER_KEY]: bad })), null, bad);
  }
  assert.equal(readOrder({ getItem() { throw new Error('blocked'); } }), null);
  assert.equal(readOrder(null), null);
  assert.equal(writeOrder({ setItem() { throw new Error('full'); } }, ['a']), false);
  assert.doesNotThrow(() => clearOrder({ removeItem() { throw new Error('blocked'); } }));
  const s = store();
  writeOrder(s, ['rank', 'creature']);
  assert.deepEqual(JSON.parse(s.m[ORDER_KEY]), { v: 1, order: ['rank', 'creature'] });
  assert.deepEqual(readOrder(s), ['rank', 'creature']);
});

test('move up and down; the top cannot go up and the bottom cannot go down', () => {
  assert.deepEqual(moveTile(USUAL, 'rank', -1), ['rank', 'creature', 'numbers', 'report:Money']);
  assert.deepEqual(moveTile(USUAL, 'rank', 1), ['creature', 'numbers', 'rank', 'report:Money']);
  assert.equal(moveTile(USUAL, 'creature', -1), null);
  assert.equal(moveTile(USUAL, 'report:Money', 1), null);
  assert.equal(moveTile(USUAL, 'nope', 1), null);
});

test('undo reverses the last move, one level at a time; reset removes the saved order', () => {
  const doc = fakeDoc(); const s = store();
  const a = makeArranger({ storage: s, doc });
  a.arrange(groupsOf(doc, USUAL)); a.start();
  assert.equal(a.canUndo(), false);
  a.move('rank', -1); a.move('numbers', -1);
  assert.deepEqual(readOrder(s), ['rank', 'numbers', 'creature', 'report:Money']);
  a.undo();
  assert.deepEqual(readOrder(s), ['rank', 'creature', 'numbers', 'report:Money']);
  a.undo();
  assert.equal(readOrder(s), null, 'undoing the first move returns to no saved order');
  assert.equal(a.undo(), false);
  a.move('rank', -1);
  a.reset();
  assert.equal(s.getItem(ORDER_KEY), null);
  a.undo();
  assert.deepEqual(readOrder(s), ['rank', 'creature', 'numbers', 'report:Money'], 'even a reset can be undone');
});

test('with no saved order and Arrange off the tiles are returned bare, in today\'s order', () => {
  const doc = fakeDoc();
  const a = makeArranger({ storage: store(), doc });
  const g = groupsOf(doc, USUAL);
  const out = a.arrange(g, []);
  assert.deepEqual(out, g.map(x => x.nodes[0]));
  assert.equal(byClass({ children: out }, 'ar-step').length, 0);
});

test('a saved order applies on every load even when Arrange is off, with no arrows', () => {
  const doc = fakeDoc();
  const a = makeArranger({ storage: store({ [ORDER_KEY]: JSON.stringify({ v: 1, order: ['numbers', 'creature'] }) }), doc });
  const g = groupsOf(doc, USUAL);
  const out = a.arrange(g, []);
  assert.deepEqual(out.map(n => n.className), ['tile-numbers', 'tile-creature', 'tile-rank', 'tile-report:Money']);
});

test('in Arrange mode every tile has labelled Up and Down buttons; the ends are disabled', () => {
  const doc = fakeDoc();
  const a = makeArranger({ storage: store(), doc }); a.start();
  const out = a.arrange(groupsOf(doc, USUAL), []);
  const root = { children: out };
  assert.equal(byClass(root, 'ar-tile').length, 4);
  const ups = byClass(root, 'ar-up'); const downs = byClass(root, 'ar-down');
  assert.equal(ups.length, 4);
  assert.equal(ups[0].attrs['aria-label'], 'Move Creature up');
  assert.equal(downs[1].attrs['aria-label'], 'Move Rank down');
  assert.equal(ups[0].disabled, true);
  assert.equal(downs[3].disabled, true);
  assert.equal(ups[1].disabled, false);
  assert.equal(downs[0].disabled, false);
  assert.equal(ups[0].tag, 'button');
});

test('taps do not open tiles while arranging: the tile body is inert and its taps are stopped', () => {
  const doc = fakeDoc();
  const a = makeArranger({ storage: store(), doc }); a.start();
  const g = groupsOf(doc, USUAL);
  const out = a.arrange(g, []);
  const body = byClass({ children: out }, 'ar-body')[0];
  assert.equal('inert' in body.attrs, true);
  const cap = body.listeners.click.find(l => l.cap);
  assert.ok(cap, 'a capturing click stopper sits on the body');
  const ev = { preventDefault() { ev.p = true; }, stopPropagation() { ev.s = true; } };
  cap.fn(ev);
  assert.ok(ev.p && ev.s);
  assert.match(read('css/cas-desk.css'), /\.ar-body \{[^}]*pointer-events: none/);
});

test('the bar has Done, Undo and Reset to usual order; Done leaves Arrange mode', () => {
  const doc = fakeDoc(); let redraws = 0;
  const a = makeArranger({ storage: store(), doc, onChange: () => { redraws++; } }); a.start();
  const bar = a.bar();
  const labels = all(bar).filter(n => n.tag === 'button').map(n => n.textContent);
  assert.deepEqual(labels, ['Done', 'Undo', 'Reset to usual order']);
  assert.equal(byClass(bar, 'ar-undo')[0].disabled, true, 'nothing to undo yet');
  byClass(bar, 'ar-done')[0].click();
  assert.equal(a.isOn(), false);
  assert.ok(redraws >= 2);
});

test('Settings has a Station Appearance card with the Arrange Tiles Mode button, and the old row is gone', () => {
  const card = appearanceCardHtml();
  assert.match(card, /class="panel-card"[^>]*id="appearance-card"|id="appearance-card"/);
  assert.match(card, /<div class="panel-card-title">Station Appearance<\/div>/);
  assert.equal((card.match(/Arrange Tiles Mode/g) || []).length, 1, 'one button, titled exactly so');
  assert.match(card, /<button type="button" class="panel-card" id="arrange-btn"[^>]*min-height:44px/, 'a real button, in the Force Refresh card look, at least 44 px');
  assert.ok(card.indexOf('Move the tiles on your Station to where you want them.') > 0 && card.indexOf('Move the tiles on your Station') < card.indexOf('<button'), 'the help line is above the button');
  assert.doesNotMatch(card, /role="button"|tabindex/, 'a native button needs neither');
  assert.doesNotMatch(card, /Arrange tiles|>Open</, 'the old wording is gone');
  const app = read('js/app.js');
  assert.match(app, /\$\{appearanceCardHtml\(\)\}/);
  assert.doesNotMatch(app, /settingsRowHtml/);
  assert.doesNotMatch(read('js/cas-arrange.js'), /settingsRowHtml|Arrange tiles/);
  const st = app.indexOf('<div class="panel-card-title">Station Settings</div>');
  const card0 = app.indexOf('${appearanceCardHtml()}');
  assert.ok(st > 0 && card0 > st, 'the new card follows the Station Settings card');
  assert.doesNotMatch(app.slice(st, card0), /arrange/i, 'nothing about arranging inside the Station Settings card');
  assert.match(app, /goArrange = \(\) => \{ startArrange\(\); switchTab\('desk'\); \}/);
  assert.match(app, /getElementById\('arrange-btn'\)[\s\S]{0,80}addEventListener\('click', goArrange\)/);
  const desk = read('js/cas-desk.js');
  assert.doesNotMatch(desk, /Arrange this tab/);
  assert.doesNotMatch(desk, /button\([^)]*[Aa]rrange/, 'no button on the tab starts it');
  assert.equal((desk.match(/_arr\.start\(\)/g) || []).length, 1, 'only startArrange starts it');
  assert.match(desk, /export function startArrange\(\)/);
});

test('the arrows are at least 44 px tall and the bar stays in view', () => {
  const css = read('css/cas-desk.css');
  assert.match(css, /\.ar-step \{[^}]*height: 44px[^}]*min-height: 44px/);
  assert.match(css, /\.ar-bar \{[^}]*position: sticky; top: 0/);
});

test('the module is in the service worker cache list and every tag is consistent', () => {
  assert.match(read('sw.js'), /'js\/cas-arrange\.js'/);
  assert.match(read('sw.js'), /const VERSION = 'jarvis-cas-v129'/);
  assert.match(read('js/cas-desk.js'), /cas-arrange\.js\?v=cas128/);
  assert.match(read('js/app.js'), /cas-arrange\.js\?v=cas128/);
  assert.match(read('index.html'), /cas-desk\.css\?v=36/);
});

// ---- round 2: fixes after the review of 318f488 ----

// A small board that redraws itself the way the Desk does: every change rebuilds the nodes, then focus goes back.
const board = (ids, storage, opts = {}) => {
  const doc = fakeDoc();
  const st = { out: [], doc };
  const draw = () => { if (st.a.isOn()) st.bar = st.a.bar(); st.out = st.a.arrange(groupsOf(doc, ids.filter(i => !(opts.absent || []).includes(i))), opts.fixed ? opts.fixed(doc) : []); st.a.restoreFocus(); };
  st.a = makeArranger({ storage, doc, onChange: draw, known: opts.known || USUAL });
  st.draw = draw;
  st.step = (id, dir) => byClass({ children: st.out }, dir < 0 ? 'ar-up' : 'ar-down').find(b => b.attrs['aria-label'] === 'Move ' + id[0].toUpperCase() + id.slice(1) + (dir < 0 ? ' up' : ' down'));
  return st;
};
const barText = a => all(a.bar()).map(n => n.textContent).join(' ');

test('focus: after a move the same arrow of the same tile is focused again, and the move is announced politely', () => {
  const st = board(USUAL, store()); st.a.start();
  st.step('rank', 1).click();                       // rank is now 3rd of 4
  assert.equal(st.doc.focused, st.step('rank', 1), 'the Down arrow of the tile that moved');
  assert.deepEqual(st.doc.focused.focusOpts, { preventScroll: true });
  const live = st.doc.body.children.find(n => n.className === 'ar-live');
  assert.ok(live, 'a live line sits outside the board');
  assert.equal(live.attrs['aria-live'], 'polite');
  assert.match(live.textContent, /^Rank moved down, now 3 of 4/);
  st.step('rank', 1).click();                       // now last: its Down is switched off
  assert.equal(st.step('rank', 1).disabled, true);
  assert.equal(st.doc.focused, st.step('rank', -1), 'the other arrow of that tile when the tapped one became disabled');
  assert.match(live.textContent, /^Rank moved down, now 4 of 4/);
  st.step('rank', -1).click();
  assert.match(live.textContent, /^Rank moved up, now 3 of 4/);
  assert.equal(st.doc.focused, st.step('rank', -1));
});

test('focus: Undo and Reset keep focus on their own button, or on Done when Undo has nothing left', () => {
  const st = board(USUAL, store()); st.a.start();
  st.step('rank', -1).click(); st.step('numbers', -1).click();
  st.a.undo();
  assert.equal(st.doc.focused.className, 'ar-btn ar-undo', 'one move still to undo');
  st.a.undo();
  assert.equal(st.doc.focused.className, 'ar-btn ar-done', 'Undo is now disabled, so focus goes to Done');
  st.step('rank', -1).click();
  st.a.reset();
  assert.equal(st.doc.focused.className, 'ar-btn ar-reset');
});

test('focus: the Desk puts focus back right after it adds the arranged tiles', () => {
  const desk = read('js/cas-desk.js');
  assert.match(desk, /wrap\.append\(\.\.\._arr\.arrange\(groups, fixed\)\);\s*_arr\.restoreFocus\(\);/);
});

test('saving a move keeps the saved place of a tile that is absent now (merge, not overwrite)', () => {
  const s = store(); const ALL = ['creature', 'rank', 'numbers', 'report:Production'];
  let st = board(ALL, s, { known: ALL }); st.a.start();
  for (let i = 0; i < 3; i++) st.step('report:Production', -1).click();   // Production to the top
  assert.deepEqual(readOrder(s), ['report:Production', 'creature', 'rank', 'numbers']);
  st = board(ALL, s, { known: ALL, absent: ['report:Production'] }); st.a.start();   // a day with no Reports data
  st.step('rank', -1).click();
  assert.deepEqual(readOrder(s), ['report:Production', 'rank', 'creature', 'numbers'], 'the absent tile keeps its place');
  st = board(ALL, s, { known: ALL }); st.a.start();                        // the data is back
  assert.deepEqual(byClass({ children: st.out }, 'ar-body').map(b => b.children[0].className), ['tile-report:Production', 'tile-rank', 'tile-creature', 'tile-numbers']);
});

test('merge: present tiles fill their own slots, new tiles join the end, unknown absent ids are capped at 50 and known ones are kept last', () => {
  assert.deepEqual(mergeOrder(['x', 'a', 'b', 'c'], ['a', 'b', 'c'], ['c', 'a', 'b']), ['x', 'c', 'a', 'b']);
  assert.deepEqual(mergeOrder(null, ['a', 'b'], ['b', 'a']), ['b', 'a']);
  assert.deepEqual(mergeOrder(['a'], ['a', 'b'], ['b', 'a']), ['b', 'a'], 'a present tile that was never saved is added');
  const many = Array.from({ length: 80 }, (_, i) => 'old' + i);
  const out = mergeOrder([...many, 'report:Learning', 'a', 'b'], ['a', 'b'], ['b', 'a'], ['report:Learning']);
  assert.equal(out.length, SAVED_CAP);
  assert.ok(out.includes('report:Learning'), 'a known absent tile outlives unknown ones');
  assert.deepEqual(out.filter(i => i === 'a' || i === 'b'), ['b', 'a']);
  assert.deepEqual(mergeOrder(['a', 'a', 7, '', 'b'], ['a', 'b'], ['b', 'a']), ['b', 'a'], 'duplicates and junk in the saved list are dropped');
});

test('no tile shows text that is untrue while arranging: tap hints are hidden under the inert body and return on Done', () => {
  const css = read('css/cas-desk.css');
  assert.match(css, /\.ar-body \.cr-tile::after \{[^}]*content: none/, 'the "Tap to open the Den" line');
  assert.match(css, /\.ar-body \.cr-namehint \{[^}]*display: none/, 'the "Tap to give it a name" line');
  for (const m of css.matchAll(/([^{}]+)::(?:after|before) \{[^}]*content: '[^']*[Tt]ap[^']*'/g)) {   // any other tap line drawn by CSS
    const sel = m[1].trim().split(/\s+/).pop();
    assert.match(css, new RegExp('\\.ar-body ' + sel.replace(/\./g, '\\.') + '::(after|before) \\{[^}]*content: none'), sel + ' needs a switch-off while arranging');
  }
  for (const m of read('js/cas-creature.js').matchAll(/el\('span', '([\w-]+)', '[^']*[Tt]ap[^']*'\)/g)) {   // any tap line the creature tile writes
    assert.match(css, new RegExp('\\.ar-body \\.' + m[1] + ' \\{[^}]*display: none'), m[1]);
  }
  assert.doesNotMatch(css, /\.ar-tile[^{]*\{[^}]*(content: none|display: none)/, 'nothing is hidden on the tile box itself, so Done brings every line back');
});

test('the bar is compact: one row of three buttons, each at least 44 px tall, and every word is kept', () => {
  const doc = fakeDoc(); const a = makeArranger({ storage: store(), doc }); a.start();
  const bar = a.bar();
  const row = byClass(bar, 'ar-row')[0];
  assert.deepEqual(row.children.map(b => b.textContent), ['Done', 'Undo', 'Reset to usual order']);
  assert.equal(all(bar).filter(n => n.tag === 'button').length, 3, 'no button outside that row');
  assert.match(byClass(bar, 'ar-title')[0].children.map(c => c.textContent).join(''), /Arranging the Bulletin Board\. Tap the arrows to move a tile\./);
  const css = read('css/cas-desk.css');
  assert.match(css, /\.ar-btn \{[^}]*min-height: 44px/);
  assert.match(css, /\.ar-bar \{[^}]*padding: 6px 8px/);
  assert.match(css, /\.ar-title \{[^}]*font: 600 12\.5px/);
});

test('after a move the hint line in the bar says what moved', () => {
  const st = board(USUAL, store()); st.a.start();
  assert.match(barText(st.a), /Tap the arrows to move a tile\./);
  st.step('rank', -1).click();
  assert.match(barText(st.a), /Moved Rank up\./);
});

test('the Loading and "no reports" notes stay at the end, in Arrange mode and out of it, whatever the saved order', () => {
  const note = doc => { const n = doc.createElement('p'); n.className = 'dk-note'; return [n]; };
  for (const on of [false, true]) {
    const s = store({ [ORDER_KEY]: JSON.stringify({ v: 1, order: ['numbers', 'creature'] }) });
    const st = board(USUAL, s, { fixed: note }); if (on) st.a.start(); else st.draw();
    assert.equal(st.out[st.out.length - 1].className, 'dk-note', 'arranging: ' + on);
    assert.equal(st.out.filter(n => n.className === 'dk-note').length, 1);
    assert.equal(byClass({ children: st.out }, 'ar-step').length, on ? 8 : 0, 'the note has no arrows');
  }
});

test('leaving Arrange mode: the Desk sub-tab buttons end it, and it clears the undo list and the line', () => {
  assert.match(read('js/cas-desk.js'), /button\('or-tab'[^\n]*\(\) => \{ _arr\.leave\(\); _sub = key;/);
  const st = board(USUAL, store()); st.a.start();
  st.step('rank', -1).click();
  assert.equal(st.a.canUndo(), true);
  st.a.leave();
  assert.equal(st.a.isOn(), false);
  assert.equal(st.a.canUndo(), false);
  st.a.start();
  assert.equal(st.a.canUndo(), false);
  assert.doesNotMatch(barText(st.a), /Moved/);
});

test('starting Arrange mode clears the undo list', () => {
  const st = board(USUAL, store()); st.a.start();
  st.step('rank', -1).click(); st.step('numbers', -1).click();
  assert.equal(st.a.canUndo(), true);
  st.a.start();                       // started again from Settings while still on
  assert.equal(st.a.canUndo(), false);
  assert.equal(st.a.undo(), false);
  assert.equal(byClass(st.a.bar(), 'ar-undo')[0].disabled, true);
});

test('the bar is drawn once on every redraw, before the loading checks, and only on the Bulletin Board', () => {
  const desk = read('js/cas-desk.js');
  const draw = desk.slice(desk.indexOf('function draw() {'));
  assert.equal((draw.slice(0, draw.indexOf('\n}\n')).match(/_arr\.bar\(\)/g) || []).length, 1, 'exactly one bar per draw');
  assert.match(draw, /if \(_sub === 'bulletin' && _arr\.isOn\(\)\) wrap\.append\(_arr\.bar\(\)\);\s*if \(_state === 'idle'/);
  const st = board(USUAL, store()); st.a.start();
  st.draw(); st.draw();
  assert.equal(byClass({ children: st.out }, 'ar-bar').length, 0, 'the bar is not part of the tiles, so a redraw cannot double it');
});

test('the capturing click stopper stays: a tap on a tile inside the inert body is stopped before the tile sees it', () => {
  const doc = fakeDoc();
  const a = makeArranger({ storage: store(), doc }); a.start();
  const body = byClass({ children: a.arrange(groupsOf(doc, USUAL), []) }, 'ar-body')[1];
  const caps = (body.listeners.click || []).filter(l => l.cap);
  assert.equal(caps.length, 1, 'one capturing listener on every body');
  const ev = { preventDefault() { ev.p = true; }, stopPropagation() { ev.s = true; } };
  caps[0].fn(ev);
  assert.ok(ev.p && ev.s);
  assert.match(read('js/cas-arrange.js'), /body\.addEventListener\('click', [^\n]*\}, true\);/, 'registered for the capture phase');
});
