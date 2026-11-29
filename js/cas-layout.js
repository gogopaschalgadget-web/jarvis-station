// The layout model for Arrange mode: which tab each Bulletin tile lives on, the order inside each tab, and the tabs he made himself.
// Pure rules and a small store. Nothing here touches a page. Saved on this phone only, under one key.
//
// Saved value: {"v":1,"tabs":[{"id":"t1","name":"Money"}],"place":{"rank":"t1"},"order":{"bulletin":["numbers"],"t1":["rank"]}}
//  - tabs: only the tabs he made. Their ids are made by this code (t1, t2, ...), never typed.
//  - place: only tiles that are NOT at their usual home (the Bulletin Board).
//  - order: per tab, the tile ids in the order he wants. Ids of tiles that are absent today are kept (they may come back) and ignored when drawing.

export const LAYOUT_KEY = 'cas-layout';
export const OLD_ORDER_KEY = 'cas-bulletin-order';   // the Part A key: read once as a fallback, never written
export const LAYOUT_VERSION = 1;
export const HOME = 'bulletin';                       // every tile's usual tab
export const BUILTIN_TABS = ['bulletin', 'desk', 'orders', 'dashboard'];   // cannot be removed or renamed
export const NAME_MAX = 24;                           // characters in a made tab's name
export const TABS_MAX = 8;                            // made tabs
export const ORDER_CAP = 50;                          // ids per tab
export const PLACE_CAP = 100;                         // placed tiles
export const ID_MAX = 80;                             // characters in a tile id
export const UNDO_CAP = 50;

const TAB_ID = /^t[1-9]\d{0,2}$/;
const isId = x => typeof x === 'string' && x.length > 0 && x.length <= ID_MAX && x !== '__proto__';
const dict = () => Object.create(null);

export const emptyLayout = () => ({ tabs: [], place: dict(), order: dict() });

// A name as plain text: control and invisible characters out, spaces collapsed, trimmed, at most NAME_MAX characters. '' means refused.
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const t = raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, NAME_MAX).join('').trim();
}
const nameKey = n => n.toLowerCase();
const BUILTIN_NAMES = { bulletin: 'bulletin board', desk: 'work desk', orders: 'orders', dashboard: 'dashboard' };

export const tabIds = layout => BUILTIN_TABS.concat(layout.tabs.map(t => t.id));
const knownTab = (layout, id) => typeof id === 'string' && (BUILTIN_TABS.includes(id) || layout.tabs.some(t => t.id === id));

// Any saved value into a safe layout. Hostile, stale, over-long or wrong-shaped parts are dropped; the rest is kept.
export function sanitize(raw) {
  const out = emptyLayout();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== LAYOUT_VERSION) return out;
  const seenName = new Set(Object.values(BUILTIN_NAMES));
  if (Array.isArray(raw.tabs)) {
    for (const t of raw.tabs) {
      if (out.tabs.length >= TABS_MAX) break;
      if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !TAB_ID.test(t.id) || out.tabs.some(x => x.id === t.id)) continue;
      const name = cleanName(t.name);
      if (!name || seenName.has(nameKey(name))) continue;
      seenName.add(nameKey(name));
      out.tabs.push({ id: t.id, name });
    }
  }
  if (raw.place && typeof raw.place === 'object' && !Array.isArray(raw.place)) {
    for (const id of Object.keys(raw.place)) {
      if (Object.keys(out.place).length >= PLACE_CAP) break;
      const tab = raw.place[id];
      if (isId(id) && knownTab(out, tab) && tab !== HOME) out.place[id] = tab;
    }
  }
  if (raw.order && typeof raw.order === 'object' && !Array.isArray(raw.order)) {
    for (const tab of Object.keys(raw.order)) {
      if (!knownTab(out, tab) || !Array.isArray(raw.order[tab])) continue;
      const seen = new Set();
      const ids = [];
      for (const id of raw.order[tab]) if (isId(id) && !seen.has(id) && ids.length < ORDER_CAP) { seen.add(id); ids.push(id); }
      if (ids.length) out.order[tab] = ids;
    }
  }
  return out;
}

export const serialize = layout => JSON.stringify({ v: LAYOUT_VERSION, tabs: layout.tabs, place: layout.place, order: layout.order });
export const same = (a, b) => serialize(a) === serialize(b);
export const isEmpty = layout => !layout.tabs.length && !Object.keys(layout.place).length && !Object.keys(layout.order).length;
const copy = layout => sanitize(JSON.parse(serialize(layout)));

// The layout on this phone. The new key wins. With no new key, the Part A order (cas-bulletin-order) becomes the Bulletin Board order,
// and the result is saved under the new key so the old key is read only this once. Anything broken or blocked is the usual layout.
export function readLayout(storage) {
  let raw = null;
  try { raw = storage && storage.getItem(LAYOUT_KEY); } catch { return emptyLayout(); }
  if (raw) { try { return sanitize(JSON.parse(raw)); } catch { return emptyLayout(); } }
  let old = null;
  try {
    const o = storage && storage.getItem(OLD_ORDER_KEY);
    const v = o && JSON.parse(o);
    if (v && v.v === 1 && Array.isArray(v.order)) old = v.order;
  } catch { old = null; }
  if (!old) return emptyLayout();
  const layout = sanitize({ v: LAYOUT_VERSION, tabs: [], place: {}, order: { [HOME]: old } });
  writeLayout(storage, layout);
  return layout;
}

// Always writes a value, even for the usual layout: an empty saved layout keeps the old key from being read again.
export function writeLayout(storage, layout) {
  try { if (storage) storage.setItem(LAYOUT_KEY, serialize(layout)); return !!storage; } catch { return false; }
}

// Where every tile is now: {tabId: [tile ids]} for every tab (built-in and made). Each tile in `tiles` appears exactly once.
// Tiles not named in `tiles` (stale ids) are ignored; a tile whose saved tab is gone shows at home; tiles missing from a saved order follow in usual order.
export function resolve(layout, tiles) {
  const out = dict();
  for (const t of tabIds(layout)) out[t] = [];
  const here = dict();
  const list = [];
  for (const id of tiles) if (isId(id) && !(id in here)) { here[id] = knownTab(layout, layout.place[id]) ? layout.place[id] : HOME; list.push(id); }
  for (const tab of tabIds(layout)) {
    const mine = list.filter(id => here[id] === tab);
    const mineSet = new Set(mine);
    const seen = new Set();
    for (const id of layout.order[tab] || []) if (mineSet.has(id) && !seen.has(id)) { seen.add(id); out[tab].push(id); }
    for (const id of mine) if (!seen.has(id)) out[tab].push(id);
  }
  return out;
}

// After a change: the new arrangement of the tiles that are here, written into a copy of the layout. Saved ids of absent tiles stay
// (placed tiles keep their tab, order lists keep them after the present ones); caps trim absent ids first.
function withArrangement(layout, tiles, arrangement) {
  const next = copy(layout);
  const present = new Set(tiles);
  const place = dict();
  for (const id of Object.keys(next.place)) if (!present.has(id) && Object.keys(place).length < PLACE_CAP) place[id] = next.place[id];
  const order = dict();
  for (const tab of tabIds(next)) {
    const ids = arrangement[tab] || [];
    for (const id of ids) if (tab !== HOME && Object.keys(place).length < PLACE_CAP) place[id] = tab;
    const keep = ids.concat((next.order[tab] || []).filter(id => !present.has(id)));
    const cut = ids.length >= ORDER_CAP ? ids.slice(0, ORDER_CAP) : keep.slice(0, ORDER_CAP);
    if (cut.length) order[tab] = cut;
  }
  // a placed tile whose place entry was lost to the cap is drawn at home: its order entry there is harmless, resolve() never double counts
  next.place = place;
  next.order = order;
  return sanitize(JSON.parse(serialize(next)));
}

const where = (res, id) => Object.keys(res).find(t => res[t].includes(id)) || null;

// One step up (-1) or down (1) inside its tab. null at an end or for an unknown tile.
export function moveStep(layout, tiles, id, dir) {
  const res = resolve(layout, tiles);
  const tab = where(res, id);
  if (!tab || (dir !== -1 && dir !== 1)) return null;
  const list = res[tab];
  const i = list.indexOf(id), j = i + dir;
  if (j < 0 || j >= list.length) return null;
  list[i] = list[j]; list[j] = id;
  return withArrangement(layout, tiles, res);
}

// Send a tile to another tab (it goes to the end there). null for an unknown tile or tab, or when it is already there.
export function moveToTab(layout, tiles, id, tab) {
  if (!knownTab(layout, tab)) return null;
  const res = resolve(layout, tiles);
  const from = where(res, id);
  if (!from || from === tab) return null;
  res[from] = res[from].filter(x => x !== id);
  res[tab].push(id);
  return withArrangement(layout, tiles, res);
}

// A new tab. {ok:true, layout, id} or {ok:false, reason: 'blank' | 'duplicate' | 'full'}. The name is stored as clean plain text.
export function makeTab(layout, rawName) {
  const name = cleanName(rawName);
  if (!name) return { ok: false, reason: 'blank' };
  if (layout.tabs.length >= TABS_MAX) return { ok: false, reason: 'full' };
  if (Object.values(BUILTIN_NAMES).includes(nameKey(name)) || layout.tabs.some(t => nameKey(t.name) === nameKey(name))) return { ok: false, reason: 'duplicate' };
  let n = 1;
  while (layout.tabs.some(t => t.id === 't' + n)) n++;
  const next = copy(layout);
  next.tabs.push({ id: 't' + n, name });
  return { ok: true, layout: next, id: 't' + n };
}

export function renameTab(layout, id, rawName) {
  if (!layout.tabs.some(t => t.id === id)) return { ok: false, reason: 'unknown' };
  const name = cleanName(rawName);
  if (!name) return { ok: false, reason: 'blank' };
  if (Object.values(BUILTIN_NAMES).includes(nameKey(name)) || layout.tabs.some(t => t.id !== id && nameKey(t.name) === nameKey(name))) return { ok: false, reason: 'duplicate' };
  const next = copy(layout);
  next.tabs.find(t => t.id === id).name = name;
  return { ok: true, layout: next };
}

// Remove a tab he made: its tiles go back to their usual home. A built-in tab cannot be removed (null).
export function removeTab(layout, tiles, id) {
  if (!layout.tabs.some(t => t.id === id)) return null;
  const res = resolve(layout, tiles);
  const moved = res[id];
  delete res[id];
  res[HOME] = res[HOME].concat(moved);
  const next = copy(layout);
  next.tabs = next.tabs.filter(t => t.id !== id);
  for (const k of Object.keys(next.place)) if (next.place[k] === id) delete next.place[k];
  delete next.order[id];
  return withArrangement(next, tiles, res);
}

// Reset to the usual order: every tile home in its usual order. The tabs he made stay (empty).
export function resetLayout(layout) {
  const next = emptyLayout();
  next.tabs = layout.tabs.map(t => ({ id: t.id, name: t.name }));
  return next;
}

// The store: the current layout, saved on every change, with an undo stack of earlier layouts (a move, a new tab, a rename, a remove,
// a reset are each one step). Nothing is saved or stacked for a change that changes nothing.
export function makeLayoutStore(storage) {
  let cur = readLayout(storage);
  let undo = [];
  const commit = next => {
    if (!next || same(cur, next)) return false;
    undo.push(cur);
    if (undo.length > UNDO_CAP) undo.shift();
    cur = next;
    writeLayout(storage, cur);
    return true;
  };
  return {
    get: () => cur,
    resolve: tiles => resolve(cur, tiles),
    canUndo: () => undo.length > 0,
    clearUndo() { undo = []; },
    moveStep: (tiles, id, dir) => commit(moveStep(cur, tiles, id, dir)),
    moveToTab: (tiles, id, tab) => commit(moveToTab(cur, tiles, id, tab)),
    makeTab(name) { const r = makeTab(cur, name); if (!r.ok) return r; commit(r.layout); return { ok: true, id: r.id }; },
    renameTab(id, name) { const r = renameTab(cur, id, name); if (!r.ok) return r; commit(r.layout); return { ok: true }; },
    removeTab: (tiles, id) => commit(removeTab(cur, tiles, id)),
    reset: () => commit(resetLayout(cur)),
    undo() {
      if (!undo.length) return false;
      cur = undo.pop();
      writeLayout(storage, cur);
      return true;
    },
  };
}
