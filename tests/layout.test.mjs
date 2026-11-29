import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LAYOUT_KEY, OLD_ORDER_KEY, BUILTIN_TABS, NAME_MAX, TABS_MAX, ORDER_CAP, PLACE_CAP, UNDO_CAP, HOME,
  cleanName, sanitize, serialize, emptyLayout, isEmpty, readLayout, writeLayout, resolve, moveStep, moveToTab, makeTab, renameTab, removeTab, resetLayout, makeLayoutStore,
} from '../js/cas-layout.js';

const TILES = ['creature', 'rank', 'numbers', 'report:Production', 'report:Operation'];
const mem = (init = {}) => { const m = { ...init }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const flat = r => Object.values(r).flat();

test('with nothing saved every tile is at home in the usual order and the built-in tabs are all there', () => {
  const r = resolve(emptyLayout(), TILES);
  assert.deepEqual(r.bulletin, TILES);
  assert.deepEqual(Object.keys(r), BUILTIN_TABS);
  assert.ok(BUILTIN_TABS.every(t => t === 'bulletin' || r[t].length === 0), 'an empty built-in tab is still listed');
  assert.ok(isEmpty(emptyLayout()));
});

test('names: plain text, trimmed, spaces collapsed, control characters out, 24 characters at most, markup kept as text', () => {
  assert.equal(cleanName('  My   money \n tab '), 'My money tab');
  assert.equal(cleanName('a\u0000b​c'), 'a b c');
  assert.equal(cleanName('x'.repeat(40)).length, NAME_MAX);
  assert.equal(Array.from(cleanName('\u{1F600}'.repeat(40))).length, NAME_MAX, 'counted in characters, not bytes');
  assert.equal(cleanName('<b>x</b>'), '<b>x</b>', 'stored as text; the page uses textContent');
  assert.equal(cleanName(''), ''); assert.equal(cleanName('   '), ''); assert.equal(cleanName(null), ''); assert.equal(cleanName(5), '');
});

test('making tabs: ids are made by the code, blank and duplicate names and a ninth tab are refused', () => {
  let l = emptyLayout();
  const a = makeTab(l, 'Money'); assert.ok(a.ok); assert.equal(a.id, 't1'); l = a.layout;
  assert.equal(makeTab(l, ' money ').reason, 'duplicate');
  assert.equal(makeTab(l, 'Bulletin Board').reason, 'duplicate', 'not the name of a built-in tab');
  assert.equal(makeTab(l, '   ').reason, 'blank');
  for (let i = 2; i <= TABS_MAX; i++) { const r = makeTab(l, 'Tab ' + i); assert.ok(r.ok); l = r.layout; }
  assert.equal(l.tabs.length, TABS_MAX);
  assert.equal(makeTab(l, 'One more').reason, 'full');
  assert.equal(l.tabs[0].name, 'Money', 'the layout was not changed by the refused tries');
  const gone = removeTab(l, TILES, 't2');
  assert.equal(makeTab(gone, 'Again').id, 't2', 'a freed id is used again');
});

test('moving a tile to a tab and back; a step stays inside its tab', () => {
  let l = makeTab(emptyLayout(), 'Money').layout;
  l = moveToTab(l, TILES, 'rank', 't1');
  let r = resolve(l, TILES);
  assert.deepEqual(r.t1, ['rank']);
  assert.deepEqual(r.bulletin, ['creature', 'numbers', 'report:Production', 'report:Operation']);
  assert.equal(moveToTab(l, TILES, 'rank', 't1'), null, 'already there');
  assert.equal(moveToTab(l, TILES, 'nope', 't1'), null);
  assert.equal(moveToTab(l, TILES, 'creature', 't9'), null, 'an unknown tab');
  l = moveToTab(l, TILES, 'creature', 't1');
  assert.deepEqual(resolve(l, TILES).t1, ['rank', 'creature'], 'a moved tile goes to the end');
  assert.equal(moveStep(l, TILES, 'rank', -1), null, 'top of its tab');
  l = moveStep(l, TILES, 'creature', -1);
  assert.deepEqual(resolve(l, TILES).t1, ['creature', 'rank']);
  l = moveToTab(l, TILES, 'creature', HOME);
  r = resolve(l, TILES);
  assert.ok(!('creature' in l.place), 'back home leaves no place entry');
  assert.equal(flat(r).length, TILES.length);
  l = moveToTab(l, TILES, 'numbers', 'orders');
  assert.deepEqual(resolve(l, TILES).orders, ['numbers'], 'a built-in tab can hold tiles too');
});

test('removing a made tab sends its tiles home; built-in tabs cannot be removed', () => {
  let l = makeTab(emptyLayout(), 'Money').layout;
  l = moveToTab(moveToTab(l, TILES, 'rank', 't1'), TILES, 'numbers', 't1');
  const r = removeTab(l, TILES, 't1');
  assert.deepEqual(r.tabs, []);
  assert.deepEqual(Object.keys(r.place), []);
  assert.equal(flat(resolve(r, TILES)).length, TILES.length);
  assert.ok(resolve(r, TILES).bulletin.includes('rank') && resolve(r, TILES).bulletin.includes('numbers'));
  for (const b of BUILTIN_TABS) assert.equal(removeTab(l, TILES, b), null);
  assert.equal(removeTab(l, TILES, 't7'), null);
});

test('rename: keeps the id and the tiles; refuses blank, duplicate and built-in names', () => {
  let l = makeTab(makeTab(emptyLayout(), 'Money').layout, 'Ideas').layout;
  l = moveToTab(l, TILES, 'rank', 't1');
  assert.equal(renameTab(l, 't1', '').reason, 'blank');
  assert.equal(renameTab(l, 't1', 'ideas').reason, 'duplicate');
  assert.equal(renameTab(l, 't1', 'Orders').reason, 'duplicate');
  assert.equal(renameTab(l, 'desk', 'X').reason, 'unknown', 'built-in tabs are not renamed');
  const r = renameTab(l, 't1', 'Cash');
  assert.ok(r.ok); assert.equal(r.layout.tabs[0].name, 'Cash'); assert.deepEqual(resolve(r.layout, TILES).t1, ['rank']);
  assert.ok(renameTab(l, 't1', 'money').ok, 'the same name in another case is allowed for the tab itself');
});

test('reset sends every tile home in the usual order and keeps the tabs he made, empty', () => {
  let l = makeTab(emptyLayout(), 'Money').layout;
  l = moveStep(moveToTab(l, TILES, 'rank', 't1'), TILES, 'numbers', -1);
  const r = resetLayout(l);
  assert.deepEqual(r.tabs, l.tabs);
  assert.deepEqual(resolve(r, TILES).bulletin, TILES);
  assert.deepEqual(resolve(r, TILES).t1, []);
  assert.deepEqual(Object.keys(r.place).concat(Object.keys(r.order)), []);
});

test('stale values: tiles and tabs that no longer exist are ignored when drawing and kept for later', () => {
  const saved = { v: 1, tabs: [{ id: 't1', name: 'Money' }], place: { rank: 't1', ghost: 't1', creature: 't4' }, order: { bulletin: ['ghost2', 'numbers', 'creature'], t1: ['ghost', 'rank'], t4: ['x'] } };
  const l = sanitize(saved);
  assert.ok(!('creature' in l.place), 'a tile placed on a tab that is gone is back home');
  assert.ok(!('t4' in l.order));
  const r = resolve(l, TILES);
  assert.deepEqual(r.t1, ['rank']);
  assert.deepEqual(r.bulletin, ['numbers', 'creature', 'report:Production', 'report:Operation']);
  assert.equal(flat(r).length, TILES.length);
  const l2 = moveToTab(l, TILES, 'numbers', 't1');
  assert.equal(l2.place.ghost, 't1', 'an absent tile keeps its place through a move');
  assert.deepEqual(resolve(l2, TILES).t1, ['rank', 'numbers']);
  const only = resolve(l, ['rank']);
  assert.deepEqual(only.t1, ['rank']); assert.deepEqual(only.bulletin, []);
});

test('hostile saved values are ignored safely', () => {
  const evil = [
    null, 5, 'x', [], { v: 2 }, { v: 1, tabs: 'no', place: [], order: 7 },
    { v: 1, tabs: [{ id: '__proto__', name: 'x' }, { id: 't1', name: '' }, { id: 't1', name: 5 }, { id: 'T1', name: 'a' }, { id: 't1000', name: 'a' }, null, 4] },
    { v: 1, place: { constructor: 'desk', ['x'.repeat(500)]: 'desk', a: { b: 1 }, b: 'bulletin', c: 'nowhere' } },
    { v: 1, order: { bulletin: [1, null, {}, '', 'a', 'a', '__proto__'], desk: 'no', zzz: ['q'] } },
  ];
  for (const e of evil) {
    const l = sanitize(e);
    assert.ok(Array.isArray(l.tabs));
    assert.equal(Object.getPrototypeOf(l.place), null);
    assert.equal(({}).polluted, undefined);
    assert.equal(flat(resolve(l, TILES)).length, TILES.length);
  }
  assert.deepEqual(sanitize(evil[8]).order.bulletin, ['a']);
  assert.deepEqual(Object.keys(sanitize(evil[7]).place), ['constructor'], 'a tile id that looks like an object word is only a key in a prototype-free map');
  const proto = sanitize(JSON.parse('{"v":1,"place":{"__proto__":"desk"},"order":{"__proto__":["z"]}}'));
  assert.deepEqual(Object.keys(proto.place), []);
  assert.deepEqual(Object.keys(proto.order), []);
  assert.equal(Object.prototype.desk, undefined);
});

test('caps hold on read: 8 tabs, 24 characters, 50 ids a tab, 100 placed tiles, names unique', () => {
  const tabs = Array.from({ length: 20 }, (_, i) => ({ id: 't' + (i + 1), name: 'Tab ' + 'z'.repeat(40) + i }));
  const place = {}; for (let i = 0; i < 300; i++) place['p' + i] = 'desk';
  const order = { bulletin: Array.from({ length: 300 }, (_, i) => 'o' + i) };
  const l = sanitize({ v: 1, tabs, place, order });
  assert.equal(l.tabs.length, 1, 'the cut names collide, so only the first stays');
  assert.ok(l.tabs[0].name.length <= NAME_MAX);
  assert.equal(Object.keys(l.place).length, PLACE_CAP);
  assert.equal(l.order.bulletin.length, ORDER_CAP);
  const many = sanitize({ v: 1, tabs: Array.from({ length: 20 }, (_, i) => ({ id: 't' + (i + 1), name: 'N' + i })) });
  assert.equal(many.tabs.length, TABS_MAX);
  assert.equal(sanitize({ v: 1, tabs: [{ id: 't1', name: 'Money' }, { id: 't2', name: 'money' }, { id: 't3', name: 'Desk' }, { id: 't4', name: 'Work Desk' }] }).tabs.length, 2, 'Desk is allowed (the built-in is Work Desk); duplicates and built-in names are not');
});

test('storage: the new key wins; the old key is read once and saved under the new key; the old key is never written', () => {
  const oldVal = JSON.stringify({ v: 1, order: ['rank', 'creature', 'rank', 5] });
  const s = mem({ [OLD_ORDER_KEY]: oldVal });
  const first = readLayout(s);
  assert.deepEqual(resolve(first, TILES).bulletin, ['rank', 'creature', 'numbers', 'report:Production', 'report:Operation']);
  assert.ok(s.m[LAYOUT_KEY], 'saved under the new key');
  assert.equal(s.m[OLD_ORDER_KEY], oldVal, 'the old key is left as it was');
  s.m[OLD_ORDER_KEY] = JSON.stringify({ v: 1, order: ['numbers'] });
  assert.equal(resolve(readLayout(s), TILES).bulletin[0], 'rank', 'the old key is not read again');
  const b = mem({ [OLD_ORDER_KEY]: '{broken' }); assert.ok(isEmpty(readLayout(b))); assert.equal(b.m[LAYOUT_KEY], undefined, 'nothing saved when nothing was read');
  const v2 = mem({ [OLD_ORDER_KEY]: JSON.stringify({ v: 2, order: ['x'] }) }); assert.ok(isEmpty(readLayout(v2)));
  assert.ok(isEmpty(readLayout(null)));
  assert.ok(isEmpty(readLayout({ getItem() { throw new Error('blocked'); } })));
  assert.equal(writeLayout({ setItem() { throw new Error('full'); } }, emptyLayout()), false);
  assert.ok(isEmpty(readLayout(mem({ [LAYOUT_KEY]: '{broken', [OLD_ORDER_KEY]: oldVal }))), 'a broken new key is the usual layout and the old key is not consulted');
});

test('an empty layout is saved as a value, so a reset is not undone by the old key', () => {
  const s = mem({ [OLD_ORDER_KEY]: JSON.stringify({ v: 1, order: ['rank'] }) });
  const st = makeLayoutStore(s);
  assert.equal(st.resolve(TILES).bulletin[0], 'rank');
  assert.equal(st.reset(), true);
  assert.ok(isEmpty(readLayout(s)));
  assert.deepEqual(resolve(readLayout(s), TILES).bulletin, TILES);
});

test('the store: each change is one undo step; no change, no step; undo goes back across tab moves and made tabs', () => {
  const s = mem();
  const st = makeLayoutStore(s);
  assert.equal(st.canUndo(), false);
  assert.equal(st.undo(), false);
  assert.equal(st.moveStep(TILES, 'creature', -1), false, 'top already');
  assert.equal(st.canUndo(), false);
  assert.equal(st.makeTab('Money').id, 't1');
  assert.equal(st.makeTab('money').ok, false);
  assert.equal(st.moveToTab(TILES, 'rank', 't1'), true);
  assert.equal(st.moveStep(TILES, 'numbers', -1), true);
  assert.equal(st.renameTab('t1', 'Cash').ok, true);
  assert.equal(st.removeTab(TILES, 't1'), true);
  assert.deepEqual(st.get().tabs, []);
  assert.equal(st.undo(), true);
  assert.deepEqual(st.get().tabs, [{ id: 't1', name: 'Cash' }]);
  assert.deepEqual(st.resolve(TILES).t1, ['rank'], 'undoing a remove brings the tab and its tile back');
  assert.equal(serialize(readLayout(s)), serialize(st.get()), 'what is saved matches');
  st.undo(); st.undo(); st.undo();
  assert.deepEqual(st.resolve(TILES).t1, [], 'before the move the tab is empty');
  assert.equal(st.reset(), false, 'nothing to reset');
  st.undo();
  assert.equal(st.canUndo(), false);
  assert.ok(isEmpty(st.get()));
  st.moveToTab(TILES, 'rank', 'orders'); st.makeTab('Q'); assert.equal(st.reset(), true);
  assert.deepEqual(st.get().tabs.map(t => t.name), ['Q'], 'reset keeps the tab he made');
  assert.deepEqual(st.resolve(TILES).bulletin, TILES);
  st.undo(); assert.deepEqual(st.resolve(TILES).orders, ['rank']);
  const blocked = makeLayoutStore({ getItem: () => null, setItem() { throw new Error('full'); } });
  assert.equal(blocked.moveToTab(TILES, 'rank', 'desk'), true, 'a blocked write does not stop the session');
});

test('the undo stack is capped', () => {
  const st = makeLayoutStore(mem());
  for (let i = 0; i < UNDO_CAP + 20; i++) st.moveToTab(TILES, 'rank', i % 2 ? 'desk' : 'orders');
  let n = 0; while (st.undo()) n++;
  assert.equal(n, UNDO_CAP);
});

// A small seeded generator so a failure can be replayed.
const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

test('fuzz: random moves, new tabs, renames, removes, resets and undos never lose or double a tile, and the caps hold', () => {
  const POOL = ['creature', 'rank', 'numbers', 'report:Production', 'report:Operation', 'report:Analytics', 'report:Learning', 'extra1', 'extra2'];
  const NAMES = ['Money', 'money', 'Ideas', 'A', '<i>x</i>', '   ', 'x'.repeat(60), 'Orders', 'Today', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', '\u{1F600} fun'];
  const count = { runs: 0, ops: 0, applied: 0, refused: 0, undos: 0, tabsMade: 0, removed: 0, renamed: 0, resets: 0, checks: 0 };
  for (let run = 0; run < 400; run++) {
    const R = rng(run + 1);
    const pick = a => a[Math.floor(R() * a.length)];
    const s = mem();
    const st = makeLayoutStore(s);
    let tiles = POOL.slice(0, 5);
    count.runs++;
    for (let step = 0; step < 150; step++) {
      if (R() < 0.15) tiles = POOL.filter(() => R() < 0.7);   // tiles come and go between draws
      const tabs = ['bulletin', 'desk', 'orders', 'dashboard', ...st.get().tabs.map(t => t.id), 't9', 'zz'];
      const before = serialize(st.get());
      const op = Math.floor(R() * 8);
      let did;
      if (op === 0) did = st.moveStep(tiles, pick(POOL), R() < 0.5 ? -1 : 1);
      else if (op === 1) did = st.moveToTab(tiles, pick(POOL), pick(tabs));
      else if (op === 2) { const r = st.makeTab(pick(NAMES)); did = r.ok; if (r.ok) count.tabsMade++; }
      else if (op === 3) { did = st.removeTab(tiles, pick(tabs)); if (did) count.removed++; }
      else if (op === 4) { const r = st.renameTab(pick(tabs), pick(NAMES)); did = r.ok; if (r.ok) count.renamed++; }
      else if (op === 5) { did = st.reset(); if (did) count.resets++; }
      else { did = st.undo(); if (did) { count.undos++; assert.notEqual(serialize(st.get()), before, 'an undo changes the layout'); } }
      count.ops++; did ? count.applied++ : count.refused++;
      if (!did) assert.equal(serialize(st.get()), before, 'a refused change changes nothing');
      const l = st.get();
      const r = st.resolve(tiles);
      count.checks++;
      assert.deepEqual(Object.keys(r), BUILTIN_TABS.concat(l.tabs.map(t => t.id)), 'every tab is listed, built-ins first');
      const all = flat(r);
      assert.equal(all.length, tiles.length, 'no tile lost or doubled');
      assert.deepEqual([...all].sort(), [...tiles].sort());
      assert.ok(l.tabs.length <= TABS_MAX);
      const names = l.tabs.map(t => t.name.toLowerCase());
      assert.equal(new Set(names).size, names.length, 'names unique');
      assert.ok(l.tabs.every(t => t.name === cleanName(t.name) && Array.from(t.name).length <= NAME_MAX && t.name.length));
      assert.ok(Object.keys(l.place).length <= PLACE_CAP);
      assert.ok(Object.values(l.order).every(o => o.length <= ORDER_CAP));
      assert.ok(Object.values(l.place).every(t => t !== HOME && (BUILTIN_TABS.includes(t) || l.tabs.some(x => x.id === t))), 'a place always names a real tab');
      assert.equal(serialize(sanitize(JSON.parse(serialize(l)))), serialize(l), 'what is held survives the round trip unchanged');
      assert.equal(serialize(readLayout(s)), serialize(l), 'what is saved is what is held');
    }
  }
  assert.ok(count.applied > 10000 && count.refused > 1000 && count.undos > 500 && count.tabsMade > 300 && count.removed > 100 && count.renamed > 100 && count.resets > 100, JSON.stringify(count));
  console.log('FUZZ COUNTS ' + JSON.stringify(count));
});

test('the module is not wired into any page yet and has no page or network access', () => {
  const src = readFileSync(new URL('../js/cas-layout.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /document|window|fetch|innerHTML|localStorage|^import /m);
  for (const f of ['app.js', 'cas-desk.js', 'cas-arrange.js']) assert.doesNotMatch(readFileSync(new URL('../js/' + f, import.meta.url), 'utf8'), /cas-layout/);
  assert.doesNotMatch(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /cas-layout/, 'not in the offline list until a page uses it');
});
