import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ORDER_KEY, readOrder, writeOrder, clearOrder, applyOrder, moveTile, makeArranger, settingsRowHtml } from '../js/cas-arrange.js';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const store = (init = {}) => {
  const m = { ...init };
  return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
};

const fakeDoc = () => ({
  createElement(tag) {
    const n = { tag, className: '', textContent: '', children: [], attrs: {}, listeners: {}, disabled: false, type: '',
      append(...k) { n.children.push(...k); },
      setAttribute(k, v) { n.attrs[k] = v; },
      addEventListener(t, fn, cap) { (n.listeners[t] = n.listeners[t] || []).push({ fn, cap: !!cap }); },
      click() { const ev = { preventDefault() { ev.prevented = true; }, stopPropagation() { ev.stopped = true; } }; (n.listeners.click || []).forEach(l => l.fn(ev)); return ev; } };
    return n;
  },
});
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

test('the Settings row starts Arrange mode and the Bulletin Board tab has no start button', () => {
  const row = settingsRowHtml();
  assert.match(row, /id="arrange-btn"/);
  assert.match(row, />Arrange tiles</);
  assert.match(read('js/app.js'), /id="build-value"[\s\S]{0,80}\$\{settingsRowHtml\(\)\}\s*<\/div>/, 'the row sits inside the Station Settings card');
  assert.match(row, /Change the order of the tiles on the Bulletin Board\./);
  const app = read('js/app.js');
  assert.match(app, /\$\{settingsRowHtml\(\)\}/);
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
  assert.match(read('sw.js'), /const VERSION = 'jarvis-cas-v126'/);
  assert.match(read('js/cas-desk.js'), /cas-arrange\.js\?v=cas126/);
  assert.match(read('js/app.js'), /cas-arrange\.js\?v=cas126/);
  assert.match(read('index.html'), /cas-desk\.css\?v=34/);
});
