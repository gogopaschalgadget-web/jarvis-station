// Arrange mode for the Bulletin Board: tiles move up or down, the order is kept on this phone only.
// Pure order rules first (no page needed), then a small maker that draws the bar and the arrows.

export const ORDER_KEY = 'cas-bulletin-order';   // one key; the saved value is {"v":1,"order":[ids]}
export const ORDER_VERSION = 1;
export const SAVED_CAP = 50;   // the saved list never holds more ids than this

// The order saved on this phone, or null. A missing, broken, blocked or other-version value is null: the usual order.
export function readOrder(storage) {
  try {
    const raw = storage && storage.getItem(ORDER_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || v.v !== ORDER_VERSION || !Array.isArray(v.order)) return null;
    const ids = v.order.filter(x => typeof x === 'string' && x);
    return ids.length ? ids : null;
  } catch { return null; }
}

export function writeOrder(storage, order) {
  try { if (storage) storage.setItem(ORDER_KEY, JSON.stringify({ v: ORDER_VERSION, order })); return true; } catch { return false; }
}

export function clearOrder(storage) {
  try { if (storage) storage.removeItem(ORDER_KEY); } catch { /* nothing to clear */ }
}

// The usual ids with the saved order applied: unknown saved ids are ignored, tiles missing from the saved order go to the end in their usual order.
export function applyOrder(usual, saved) {
  if (!Array.isArray(saved) || !saved.length) return usual.slice();
  const known = new Set(usual);
  const seen = new Set();
  const out = [];
  for (const id of saved) if (known.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of usual) if (!seen.has(id)) out.push(id);
  return out;
}

// One step up (-1) or down (1). Returns the new order, or null at an end or for an unknown id.
export function moveTile(order, id, dir) {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return null;
  const next = order.slice();
  next[i] = order[j]; next[j] = id;
  return next;
}

// The saved list after one move. `saved` is what is stored now (it may hold tiles that are absent today), `present` and `next` are the
// tiles on the board before and after the move. Absent tiles keep their saved place; the present ones fill their own slots in the new order.
// Past the cap, absent ids that no tile has ever used go first, then other absent ids, from the end.
export function mergeOrder(saved, present, next, known = [], cap = SAVED_CAP) {
  const here = new Set(present);
  const base = [];
  const seen = new Set();
  for (const id of Array.isArray(saved) ? saved : []) if (typeof id === 'string' && id && !seen.has(id)) { seen.add(id); base.push(id); }
  for (const id of present) if (!seen.has(id)) { seen.add(id); base.push(id); }
  const fill = next.filter(id => here.has(id));
  let k = 0;
  const out = base.map(id => (here.has(id) ? fill[k++] : id));
  const keep = new Set(known);
  const drop = pred => { for (let i = out.length - 1; i >= 0; i--) if (!here.has(out[i]) && pred(out[i])) { out.splice(i, 1); return true; } return false; };
  while (out.length > cap) if (!drop(id => !keep.has(id)) && !drop(() => true)) break;
  return out;
}

const same = (a, b) => (a || []).join('|') === (b || []).join('|');

// groups: [{ id, label, nodes: [node, ...] }] in the usual order. fixed: nodes that never move (they stay at the end).
export function makeArranger({ storage, doc, onChange, known = [] }) {
  const d = { createElement: tag => (doc || document).createElement(tag) };
  const make = (tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (cls, text, fn) => {
    const b = make('button', cls, text); b.type = 'button';
    b.addEventListener('click', e => { if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); fn(); });
    return b;
  };
  let on = false;
  let undo = [];      // earlier saved values: an order, or null for "no saved order"
  let say = '';
  let usual = [];
  let labels = {};
  let refs = { steps: {} };   // the buttons of the latest draw, so focus can go back to the one he used
  let want = null;            // what to focus after the next draw
  let liveNode = null;
  let flip = false;
  const host = () => { try { return (doc || document).body || null; } catch { return null; } };
  const announce = text => {   // a polite line for screen readers; it lives outside the board, so a redraw does not lose it
    const b = host();
    if (!b) return;
    if (!liveNode) {
      liveNode = make('div', 'ar-live', '');
      liveNode.setAttribute('aria-live', 'polite');
      liveNode.setAttribute('role', 'status');
      b.append(liveNode);
    }
    flip = !flip;
    liveNode.textContent = text + (flip ? '' : '\u00a0');
  };
  const changed = () => { try { if (onChange) onChange(); } catch { /* the page redraws next time */ } };
  const effective = () => applyOrder(usual, readOrder(storage));
  const commit = (value, line) => {
    const before = readOrder(storage);
    if (same(before, value)) return;
    undo.push(before);
    if (value) writeOrder(storage, value); else clearOrder(storage);
    say = line;
  };

  const api = {
    isOn: () => on,
    canUndo: () => undo.length > 0,
    start() { on = true; undo = []; say = ''; want = null; announce(''); changed(); },
    leave() { on = false; undo = []; say = ''; want = null; },   // quietly, when he goes to another sub-tab
    finish() { on = false; undo = []; say = ''; want = null; changed(); },
    move(id, dir) {
      const present = effective();
      const next = moveTile(present, id, dir);
      if (!next) return false;
      const name = labels[id] || 'The tile';
      commit(mergeOrder(readOrder(storage), present, next, known), 'Moved ' + name + (dir < 0 ? ' up.' : ' down.'));
      announce(name + ' moved ' + (dir < 0 ? 'up' : 'down') + ', now ' + (next.indexOf(id) + 1) + ' of ' + next.length);
      want = { kind: 'step', id, dir };
      changed();
      return true;
    },
    undo() {
      if (!undo.length) return false;
      const prev = undo.pop();
      if (prev) writeOrder(storage, prev); else clearOrder(storage);
      say = 'Undid the last move.';
      announce(say);
      want = { kind: 'undo' };
      changed();
      return true;
    },
    reset() {
      if (readOrder(storage)) { commit(null, 'Back to the usual order.'); announce('Back to the usual order.'); }
      want = { kind: 'reset' };
      changed();
    },
    // After a redraw: put focus back on the button he used (or its partner when that one is now switched off).
    restoreFocus() {
      const w = want; want = null;
      if (!w) return false;
      let target = null;
      if (w.kind === 'step') {
        const pair = refs.steps[w.id];
        if (pair) { const first = w.dir < 0 ? pair.up : pair.down; const other = w.dir < 0 ? pair.down : pair.up; target = first && !first.disabled ? first : other; }
      } else if (w.kind === 'undo') target = refs.undo && !refs.undo.disabled ? refs.undo : refs.done;
      else if (w.kind === 'reset') target = refs.reset;
      if (!target || typeof target.focus !== 'function') return false;
      try { target.focus({ preventScroll: true }); return true; } catch { return false; }
    },
    bar() {
      const bar = make('div', 'ar-bar');
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Arranging the Bulletin Board');
      const title = make('p', 'ar-title');   // one short block: after a move the hint gives way to what moved
      title.append(make('b', 'ar-lead', 'Arranging the Bulletin Board.'), make('span', 'ar-hint', ' ' + (say || 'Tap the arrows to move a tile.')));
      bar.append(title);
      const row = make('div', 'ar-row');
      const done = btn('ar-btn ar-done', 'Done', () => api.finish());
      const u = btn('ar-btn ar-undo', 'Undo', () => api.undo());
      u.disabled = !undo.length;
      const reset = btn('ar-btn ar-reset', 'Reset to usual order', () => api.reset());
      row.append(done, u, reset);
      bar.append(row);
      refs.done = done; refs.undo = u; refs.reset = reset;
      return bar;
    },
    // The nodes to put on the board, in order. Outside Arrange mode the tiles are returned as they are, only in the saved order.
    arrange(groups, fixed) {
      usual = groups.map(g => g.id);
      labels = {};
      groups.forEach(g => { labels[g.id] = g.label; });
      const byId = new Map(groups.map(g => [g.id, g]));
      const order = effective();
      const out = [];
      refs = { steps: {}, done: refs.done, undo: refs.undo, reset: refs.reset };
      order.forEach((id, i) => {
        const g = byId.get(id);
        if (!on) { out.push(...g.nodes); return; }
        const box = make('div', 'ar-tile');
        const body = make('div', 'ar-body');
        body.setAttribute('inert', '');
        body.setAttribute('aria-hidden', 'true');
        body.addEventListener('click', e => { if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); }, true);
        body.append(...g.nodes);
        const ctrl = make('div', 'ar-ctrl');
        const up = btn('ar-step ar-up', '▲', () => api.move(id, -1));
        const down = btn('ar-step ar-down', '▼', () => api.move(id, 1));
        up.setAttribute('aria-label', 'Move ' + g.label + ' up');
        down.setAttribute('aria-label', 'Move ' + g.label + ' down');
        up.disabled = i === 0;
        down.disabled = i === order.length - 1;
        ctrl.append(up, down);
        refs.steps[id] = { up, down };
        box.append(body, ctrl);
        out.push(box);
      });
      return out.concat(fixed || []);
    },
  };
  return api;
}

export function appearanceCardHtml() {   // its own Settings card; the button starts Arrange mode, in the look of Force Refresh and Reset Map View
  return '<div class="panel-card" id="appearance-card">'
    + '<div class="panel-card-title">Station Appearance</div>'
    + '<p class="stat-label" style="margin:0 0 10px;font-size:13px">Move the tiles on your Station to where you want them.</p>'
    + '<button type="button" class="panel-card" id="arrange-btn" style="display:block;width:100%;min-height:44px;margin:0;cursor:pointer;font:inherit;color:inherit">'
    + '<span class="panel-card-title" style="display:block;margin:0;color:var(--accent-cyan);text-align:center">Arrange Tiles Mode</span></button></div>';
}
