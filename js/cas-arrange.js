// Arrange mode for the Bulletin Board: tiles move up or down, the order is kept on this phone only.
// Pure order rules first (no page needed), then a small maker that draws the bar and the arrows.

export const ORDER_KEY = 'cas-bulletin-order';   // one key; the saved value is {"v":1,"order":[ids]}
export const ORDER_VERSION = 1;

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

const same = (a, b) => (a || []).join('|') === (b || []).join('|');

// groups: [{ id, label, nodes: [node, ...] }] in the usual order. fixed: nodes that never move (they stay at the end).
export function makeArranger({ storage, doc, onChange }) {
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
    start() { on = true; undo = []; say = ''; changed(); },
    leave() { on = false; undo = []; say = ''; },   // quietly, when he goes to another sub-tab
    finish() { on = false; undo = []; say = ''; changed(); },
    move(id, dir) {
      const next = moveTile(effective(), id, dir);
      if (!next) return false;
      commit(next, 'Moved ' + (labels[id] || 'the tile') + (dir < 0 ? ' up.' : ' down.'));
      changed();
      return true;
    },
    undo() {
      if (!undo.length) return false;
      const prev = undo.pop();
      if (prev) writeOrder(storage, prev); else clearOrder(storage);
      say = 'Undid the last move.';
      changed();
      return true;
    },
    reset() {
      if (readOrder(storage)) commit(null, 'Back to the usual order.');
      changed();
    },
    bar() {
      const bar = make('div', 'ar-bar');
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Arranging the Bulletin Board');
      bar.append(make('p', 'ar-title', 'Arranging the Bulletin Board. Tap the arrows to move a tile.'));
      const row = make('div', 'ar-row');
      row.append(btn('ar-btn ar-done', 'Done', () => api.finish()));
      const u = btn('ar-btn ar-undo', 'Undo', () => api.undo());
      u.disabled = !undo.length;
      row.append(u);
      bar.append(row);
      bar.append(btn('ar-reset', 'Reset to usual order', () => api.reset()));
      const live = make('p', 'ar-say', say);
      live.setAttribute('role', 'status');
      bar.append(live);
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
        box.append(body, ctrl);
        out.push(box);
      });
      return out.concat(fixed || []);
    },
  };
  return api;
}

export function settingsRowHtml() {   // one row inside the Station Settings card, in its own style
  return '<div class="stat-row" id="arrange-btn" role="button" tabindex="0" style="cursor:pointer;min-height:44px;align-items:center">'
    + '<span><span class="stat-label" style="display:block;color:var(--accent-gold)">Arrange tiles</span>'
    + '<span class="stat-label" style="display:block;font-size:12px">Change the order of the tiles on the Bulletin Board.</span></span>'
    + '<span class="stat-value" aria-hidden="true">Open</span></div>';
}
