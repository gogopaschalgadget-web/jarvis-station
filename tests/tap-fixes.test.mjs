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
