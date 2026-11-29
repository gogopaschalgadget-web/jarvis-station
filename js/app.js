import { initCasAnimation, setCasActivity } from './cas-animation.js';
import { prepareScreenshot } from './cas-images.js';
import { initWorkControls, workMessage, observeWork } from './station-work-view.js';
import { initCasProjects } from './cas-projects.js';
import { initMissions, showMissions, missionLogStatus, missionLogRecent, mayPublish, gateBox } from './cas-missions.js?v=cas77';
import { enterMap3d, leaveMap3d, feedMap3d, setMap3dReviewOpener } from './map3d.js';
import { initCasCard, nearBottom } from './cas-card.js';
import { confirmThen, slideLabel, SLIDE_WORDS } from './cas-slide.js?v=cas128';
import { appearanceCardHtml } from './cas-arrange.js?v=cas128';
import { initScenes, renderScenesSettings } from './cas-scenes.js?v=cas111';
import { initDesk, showDesk, deskMissions, preloadDesk, deskProgress, forgetRank, deskPlaceWanted, rememberTab, forgetPlace, startArrange } from './cas-desk.js?v=cas128';
import { renderThemeSettingsSafe, applyLook, bootLook } from './cas-themes.js?v=cas111';
import { startTrim, applyTrim } from './cas-trim.js?v=cas104';
import { stopGallery, galleryEntryNode } from './cas-gallery.js?v=cas117';
import { forgetCreature } from './cas-creature.js?v=cas123';
applyLook(bootLook());
try { startTrim(); } catch { /* the plain bar stays */ }
import { initScreenReport, sendScreenReport, initShortFix } from './cas-screen.js?v=cas75';
import {
  initThreads, routeFor, currentKey, currentMode, setMode, touch, toast, modelLabel, branchOff, setMainUnread, reading, draftNote, typing,
  showThread, inBrainstorm,
} from './cas-threads.js?v=cas75'; // versioned with app.js, so a phone never mixes an old file with a new one
// app.js - Station orchestrator. ES Module. No em-dashes. No hardcoded credentials.
// Phase 4: Cas-first layout with live chat adapter. Preserves all existing panels.

import { currentBuild, CHECKING, UNKNOWN } from './cas-build.js?v=cas121';
import { ROOMS, ROOM_COLORS, OP_STATUSES, PROGRESSION_STATES, TIER_COLORS } from './rooms.js';
import { initRenderer, setDrawCallback, setRoomTapHandler, setApiData, requestRedraw, resetView } from './fortress.js';
import { drawRooms, hexToRgba } from './room-views.js';
import {
  initChat, sendMessage, loadHistory, sendSigned, offerDeviceKey, createThread,
  resumePendingPolling, stopAllPolling,
  saveDraft, loadDraft, clearDraft, pendingAttachments,
} from './cas-chat.js';

const API_BASE = 'https://web-production-eb2a6.up.railway.app';
const REFRESH_INTERVAL_MS = 60_000;

// --- Navigation: 4-item simplified nav ---
const CAS_NAV = [
  { id: 'cas', label: 'Cas', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H9l-5 4V4Z"/><path d="M8 8h8M8 12h5"/></svg>' },
  { id: 'station', label: 'Station', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V8l4-3 4 3v13M13 21V8l4-3 4 3v13M3 12h18M7 21v-4h10v4"/></svg>' },
  { id: 'desk', label: 'Desk', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h18v3H3zM5 12v8M19 12v8M8 5h8v4H8z"/><path d="M10 15h4"/></svg>' },
  { id: 'missions', label: 'Missions', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10l2 2 4-4M9 17h6"/></svg>' },
  { id: 'more', label: 'More', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/></svg>' },
  { id: 'settings', label: 'Settings', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/></svg>' },
  { id: 'content-review', label: 'Content Engine', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h11l5 5v13H4V3ZM14 3v6h6M8 13h8M8 17h6"/></svg>', desktop: true },
  { id: 'agents', label: 'Agent Bay', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="14" rx="3"/><path d="M12 2v4M8 11h1M15 11h1M8 16h8"/></svg>', desktop: true },
  { id: 'log', label: 'Mission Log', icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h14v17H6V4ZM3 7h3M3 12h3M3 17h3M10 8h6M10 12h6M10 16h4"/></svg>', desktop: true },
];
// Sub-tabs shown inside the "More" panel
const MORE_SUB_TABS = ['content-review', 'agents', 'log'];

// --- Cas appearance: IndexedDB (same database as cas-identity.js) ---
const _DB_NAME = 'cas-appearance-v1';
const _DB_STORE = 'appearance';
const _DB_KEY = 'current';

function _casDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(_DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(_DB_STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function _casPortraitGet() {
  const db = await _casDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(_DB_STORE, 'readonly');
    const req = tx.objectStore(_DB_STORE).get(_DB_KEY);
    req.onsuccess = () => res(req.result);
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
}
async function _casPortraitSave(blob) {
  const db = await _casDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(_DB_STORE, 'readwrite');
    tx.objectStore(_DB_STORE).put(blob, _DB_KEY);
    tx.oncomplete = () => { db.close(); res(); };
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
}
async function _casPortraitDelete() {
  const db = await _casDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(_DB_STORE, 'readwrite');
    tx.objectStore(_DB_STORE).delete(_DB_KEY);
    tx.oncomplete = () => { db.close(); res(); };
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
}

// --- App state ---
let currentTab = 'cas';       // Cas is the default
let apiData = null;
let refreshInterval = null;
let rendererReady = false;    // canvas init deferred until first Station visit
let casSceneReady = false;    // Cas scene init deferred until first Cas visit
let casPortraitURL = null;    // current blob URL for the portrait

// ---------------------------------------------------------------------------
// AUTH HELPERS
// ---------------------------------------------------------------------------
function getDeviceToken() { return localStorage.getItem('station_device_token') || ''; }
function getDeviceId()    { return localStorage.getItem('station_device_id') || ''; }
function isAuthenticated() { return !!getDeviceToken(); }

const SIGNED_OUT_MESSAGE = 'This device is signed out. Get a new 6-digit code from the Cassian dashboard to sign back in.';

function clearAuth({ userRequested = false } = {}) {
  const rejectedToken = getDeviceToken();
  // Several requests can fail together. Keep the screen and any code being typed.
  if (!rejectedToken && document.getElementById('pair-btn')) return;
  if (refreshInterval) { clearInterval(refreshInterval); refreshInterval = null; }
  stopAllPolling();
  localStorage.removeItem('station_device_token');
  localStorage.removeItem('station_device_id');
  try { stopGallery(); } catch { /* nothing to forget */ }
  try { forgetCreature(); } catch { /* nothing to forget */ }
  try { forgetRank(); } catch { /* the next account starts from a baseline */ }
  try { forgetPlace(); } catch { /* the next account starts with no open card */ }
  try { localStorage.removeItem('station-look-unlocked'); } catch { /* the mark only ever vouches for the account that earned it */ }
  showPairingUI(userRequested ? '' : SIGNED_OUT_MESSAGE);
  if (rejectedToken && !userRequested) explainSignOut(rejectedToken);
}

// Any request can trigger the sign-out, but only the status route says why.
async function explainSignOut(token) {
  try {
    const res = await fetch(`${API_BASE}/api/station/status`, {
      headers: { 'Authorization': 'Bearer ' + token },
    });
    if (res.status !== 401) return;
    const { message } = await res.json();
    const reasonEl = document.getElementById('pair-reason');
    if (reasonEl && message) reasonEl.textContent = message;
  } catch { /* the general message is already on screen */ }
}

async function pairDevice(code, name) {
  const errEl = document.getElementById('pair-error');
  const btn = document.getElementById('pair-btn');
  if (errEl) errEl.textContent = '';
  if (btn) btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairing_code: code, device_name: name }),
    });
    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem('station_device_token', data.token);
      localStorage.setItem('station_device_id', data.device_id);
      location.reload();
    } else {
      if (errEl) errEl.textContent = data.error || 'Pairing failed';
    }
  } catch {
    if (errEl) errEl.textContent = 'Network error. Check connection.';
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// INIT
// ---------------------------------------------------------------------------
let resumeDesk = false;
document.addEventListener('DOMContentLoaded', () => {
  if (!isAuthenticated()) { showPairingUI(); return; }

  setupNav();
  resumeDesk = deskPlaceWanted();   // he left the Desk with a card open (the phone may have closed the app while he read another site): once the Desk is set up, go back to it
  switchTab('cas');        // start on Cas
  fetchStatus();
  refreshInterval = setInterval(fetchStatus, REFRESH_INTERVAL_MS);

  // Keyboard layout: push composer up when iOS keyboard appears
  if (window.visualViewport) {
    const onVpChange = () => {
      if (currentTab !== 'cas') return;
      const composerArea = document.getElementById('cas-composer-area');
      if (!composerArea) return;
      const vp = window.visualViewport;
      const keyboardHeight = Math.max(0, window.innerHeight - vp.height - vp.offsetTop);
      // The keyboard also covers the bottom bar, so lift the card only by the part of the keyboard above that bar.
      const nav = document.getElementById('station-nav');
      const below = nav && nav.offsetHeight ? Math.max(0, window.innerHeight - nav.getBoundingClientRect().top) : 0;
      const lift = keyboardHeight > 10 ? Math.max(0, keyboardHeight - below) : 0;
      composerArea.style.marginBottom = lift ? lift + 'px' : '';
      growComposer();
    };
    window.visualViewport.addEventListener('resize', onVpChange);
    window.visualViewport.addEventListener('scroll', onVpChange);
  }
});

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
async function fetchStatus() {
  try {
    const requestToken = getDeviceToken();
    const res = await fetch(`${API_BASE}/api/station/status`, {
      headers: { 'Authorization': 'Bearer ' + requestToken },
    });
    // A response for a replaced/logged-out pairing cannot invalidate the current one.
    if (getDeviceToken() !== requestToken) return;
    if (res.status === 401) { clearAuth(); return; }
    if (!res.ok) { console.error('[Station] API', res.status); return; }
    const statusData = await res.json();
    if (getDeviceToken() !== requestToken) return;
    apiData = statusData;
    setApiData(apiData);
    feedMap3d(apiData);
    updateHeader(apiData);
    updateTabContent();
  } catch (err) {
    console.error('[Station] fetch failed:', err);
  }
}

// ---------------------------------------------------------------------------
// PAIRING UI
// ---------------------------------------------------------------------------
function showPairingUI(reason = '') {
  document.documentElement.classList.add('station-pairing');
  document.body.classList.add('station-pairing');
  document.body.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;
      min-height:0;background:#0a0e14;color:#c8d0dc;font-family:sans-serif;padding:1.5rem;">
      <div style="background:#141922;border-radius:12px;padding:2rem;max-width:360px;width:100%;
        border:1px solid #1e2530;">
        <h2 style="text-align:center;color:#22d3ee;margin-top:0;font-size:1.3rem;">Station Pairing</h2>
        <p id="pair-reason" role="status" hidden style="text-align:center;font-size:0.9rem;color:#fbbf24;margin:0 0 1rem;"></p>
        <p style="text-align:center;font-size:0.85rem;color:#6b7a8d;margin-bottom:1.5rem;">
          Enter the 6-digit code from the Cassian dashboard.
        </p>
        <input id="pair-code" type="text" inputmode="numeric" maxlength="6" placeholder="000000"
          style="width:100%;box-sizing:border-box;padding:0.75rem;font-size:1.5rem;text-align:center;
            letter-spacing:0.5rem;background:#0a0e14;border:1px solid #2a3344;border-radius:8px;
            color:#c8d0dc;font-family:monospace;margin-bottom:1rem;" />
        <input id="pair-name" type="text" placeholder="Device name (e.g. Chris iPhone)"
          style="width:100%;box-sizing:border-box;padding:0.6rem;font-size:0.9rem;
            background:#0a0e14;border:1px solid #2a3344;border-radius:8px;
            color:#c8d0dc;margin-bottom:1rem;" />
        <button id="pair-btn" style="width:100%;padding:0.75rem;font-size:1rem;font-weight:600;
          background:#22d3ee;color:#0a0e14;border:none;border-radius:8px;cursor:pointer;">
          Pair Device
        </button>
        <div id="pair-error" style="color:#ef4444;text-align:center;font-size:0.85rem;
          margin-top:0.75rem;min-height:1.2rem;"></div>
      </div>
    </div>`;
  const reasonEl = document.getElementById('pair-reason');
  if (reasonEl && reason) { reasonEl.textContent = reason; reasonEl.hidden = false; }
  document.getElementById('pair-btn')?.addEventListener('click', () => {
    const code = (document.getElementById('pair-code')?.value || '').trim();
    const name = (document.getElementById('pair-name')?.value || '').trim() || 'Unknown Device';
    const errEl = document.getElementById('pair-error');
    if (!/^\d{6}$/.test(code)) {
      if (errEl) errEl.textContent = 'Enter a 6-digit numeric code.';
      return;
    }
    pairDevice(code, name);
  });
  document.getElementById('pair-code')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('pair-btn')?.click();
  });
  dispatchEvent(new Event('station:surface-changed'));
}

// ---------------------------------------------------------------------------
// HEADER + METRICS BAR
// ---------------------------------------------------------------------------
function updateHeader(data) {
  const s = data?.station;
  const statusEl = document.getElementById('header-status');
  if (statusEl && s) {
    statusEl.textContent = `Lv${s.level} ${esc(s.level_name || '')}`;
  }
  const h = data?.health || {};
  const svcs = h.services || {};
  const aliveCount = Object.values(svcs).filter(v => v.status === 'alive').length;
  const totalSvc = Object.keys(svcs).length;
  const liveCount = (h.live_posts || []).length;
  if (s) {
    setMetric('m-services', aliveCount + '/' + totalSvc, aliveCount < totalSvc ? 'warn' : 'good');
    setMetric('m-posts', String(liveCount), liveCount > 0 ? 'good' : '');
    setMetric('m-revenue', (typeof s.revenue_total === 'number' && isFinite(s.revenue_total)) ? '$' + s.revenue_total.toFixed(0) : '?', '');
  }
}

function setMetric(id, val, cls) {
  const el = document.getElementById(id);
  if (el) { el.textContent = val; el.className = 'metric-val' + (cls ? ' ' + cls : ''); }
}

// ---------------------------------------------------------------------------
// NAVIGATION
// ---------------------------------------------------------------------------
function setupNav() {
  const nav = document.getElementById('station-nav');
  if (!nav) return;
  nav.innerHTML = CAS_NAV.map(item => `
    <div class="nav-item ${item.desktop ? 'nav-desktop' : ''} ${item.id === currentTab ? 'active' : ''}" data-tab="${item.id}"
         role="button" tabindex="0" aria-label="${item.label}">
      <span class="nav-icon">${item.icon}</span>
      <span class="nav-label">${item.label}</span>
    </div>`).join('');
  try { applyTrim(); } catch { /* the plain bar stays */ }
  nav.addEventListener('click', e => {
    const tab = e.target.closest('.nav-item');
    if (tab) switchTab(tab.dataset.tab);
  });
  nav.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      const tab = e.target.closest('.nav-item');
      if (tab) switchTab(tab.dataset.tab);
    }
  });
}

function _navActiveId(tabId) {
  return MORE_SUB_TABS.includes(tabId) ? 'more' : tabId;
}

function switchTab(tabId) {
  currentTab = tabId;
  rememberTab(tabId);
  setTimeout(sendScreenReport, 900);
  document.body.classList.toggle('cas-home', tabId === 'cas');
  const activeNavId = _navActiveId(tabId);

  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.tab === activeNavId || el.dataset.tab === tabId);
  });

  const stationMain = document.getElementById('station-main');
  const metricsBar = document.getElementById('metrics-bar');
  const overlay = document.getElementById('room-overlay');
  if (overlay) overlay.classList.remove('visible');

  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('visible'));

  if (tabId === 'station') {
    if (stationMain) stationMain.style.display = 'block';
    if (metricsBar) metricsBar.hidden = false;
    if (!rendererReady) {
      const canvas = document.getElementById('station-canvas');
      if (canvas) {
        initRenderer(canvas);
        setDrawCallback(drawRooms);
        setRoomTapHandler(onRoomTap);
        rendererReady = true;
      }
    }
    requestRedraw();
    enterMap3d();
  } else {
    leaveMap3d();
    if (stationMain) stationMain.style.display = 'none';
    if (metricsBar) metricsBar.hidden = (tabId === 'cas' || tabId === 'settings' || tabId === 'desk');

    if (tabId === 'cas') {
      const panel = document.getElementById('panel-cas');
      if (panel) panel.classList.add('visible');
      if (!casSceneReady) initCasScene();
    } else if (tabId === 'desk') {
      const panel = document.getElementById('panel-desk');
      if (panel) { panel.classList.add('visible'); showDesk(); }
    } else if (tabId === 'more') {
      const panel = document.getElementById('panel-more');
      if (panel) { panel.classList.add('visible'); renderMore(); }
    } else {
      const panel = document.getElementById(`panel-${tabId}`);
      if (panel) { panel.classList.add('visible'); updateTabContent(); }
    }
  }
}

// ---------------------------------------------------------------------------
// CAS SCENE
// ---------------------------------------------------------------------------
async function initCasScene() {
  initCasAnimation();
  casSceneReady = true; // set early to prevent double-init on fast re-entry

  // Portrait
  const img = document.getElementById('cas-scene-img');
  const defaultSrc = 'assets/cas/console.jpg';

  let customPortrait=false;
  function displayPortrait(blob) {
    customPortrait=!!blob;
    document.getElementById('cas-scene').classList.toggle('custom-portrait',customPortrait && localStorage.getItem('cas-visual-mode')==='portrait');
    if (casPortraitURL) URL.revokeObjectURL(casPortraitURL);
    casPortraitURL = blob ? URL.createObjectURL(blob) : null;
    if (img) img.src = casPortraitURL || defaultSrc;
  }

  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const scene=document.getElementById('cas-scene');
  let paused=localStorage.getItem('cas-scene-paused')==='true' || reduced.matches;
  const motionButton=document.getElementById('cas-motion-btn');
  function applyMotion() {
    scene.classList.toggle('scene-paused',paused);
    document.body.classList.toggle('station-motion-paused',paused);
    motionButton.textContent=paused?'Play scene':'Pause scene';
    motionButton.setAttribute('aria-pressed',String(paused));
  }
  motionButton.addEventListener('click',()=>{paused=!paused;localStorage.setItem('cas-scene-paused',String(paused));applyMotion();});
  reduced.addEventListener('change',()=>{if(reduced.matches){paused=true;applyMotion();}});
  applyMotion();
  displayPortrait(null);
  try {
    const saved = await _casPortraitGet();
    if (saved instanceof Blob) displayPortrait(saved);
  } catch {}

  // Appearance controls
  const appearanceBtn = document.getElementById('cas-appearance-btn');
  const picker = document.getElementById('cas-appearance-picker');
  if (appearanceBtn && picker) {
    appearanceBtn.addEventListener('click', () => picker.click());
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      if (!file) return;
      const statusEl = document.getElementById('cas-preference-status');
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
          file.size > 8 * 1024 * 1024) {
        if (statusEl) statusEl.textContent = 'Choose a PNG, JPEG or WebP smaller than 8 MB.';
        return;
      }
      try {
        // Decode before saving
        const testURL = URL.createObjectURL(file);
        await new Promise((res, rej) => {
          const probe = new Image();
          probe.onload = res;
          probe.onerror = () => rej(new Error('Could not decode image.'));
          probe.src = testURL;
        }).finally(() => URL.revokeObjectURL(testURL));
        await _casPortraitSave(file);
        localStorage.setItem('cas-visual-mode','portrait');
        displayPortrait(file);
        if (statusEl) statusEl.textContent = 'Cas appearance saved on this device.';
      } catch (err) {
        const statusEl = document.getElementById('cas-preference-status');
        if (statusEl) statusEl.textContent = err.message || 'Could not save image.';
      } finally {
        picker.value = '';
      }
    });
  }

  document.getElementById('cas-appearance-reset')?.addEventListener('click', async () => {
    const statusEl = document.getElementById('cas-status');
    try {
      await _casPortraitDelete();
      localStorage.removeItem('cas-visual-mode');
      displayPortrait(null);
      if (statusEl) statusEl.textContent = 'Default Cas look restored.';
    } catch {
      if (statusEl) statusEl.textContent = 'Could not restore appearance. Try again.';
    }
  });

  // Chat initialisation
  initChat(API_BASE, getDeviceToken, onCasMessageUpdate, getDeviceId());
  initWorkControls();
  initCasSafety();
  // Project answers and controls belong with Cas's questions, in the main chat. They are commands,
  // and the first line marks anything else as a question, so a stray button press cannot start a code change.
  initCasProjects(document.getElementById('cas-card-body'), API_BASE, getDeviceToken, async text => {
    const item = await sendMessage(text, [], { threadId: null, header: '@sonnet ask' });
    setCasActivity(item.status, item.id);
    if (currentKey() === 'main') {
      addOrUpdateCasExchange(item);
      scrollCasMessages();
    } else {
      toast('Sent in the main chat, where Cas asked');
    }
  });
  initCasCard(reading);
  // The Missions tab: every card that needs Chris, by source. Its answers are the same signed commands as above.
  initMissions(document.getElementById('panel-missions'), {
    apiBase: API_BASE, getToken: getDeviceToken,
    send: async text => {
      const item = await sendMessage(text, [], { threadId: null, header: '@sonnet ask' });
      setCasActivity(item.status, item.id);
      if (currentKey() === 'main') { addOrUpdateCasExchange(item); scrollCasMessages(); }
    },
    openThread: async id => { switchTab('cas'); await showThread(id); },
    openDesk: () => switchTab('desk'),
    deskMissions,
    loadDesk: preloadDesk,
    openReview: () => openReviewFromMap('posts'),
    getHealth: () => apiData?.health || null,
  });
  // Background scenes: off until Chris turns them on in Settings; nothing on screen changes before that.
  initScenes({ apiBase: API_BASE, getToken: getDeviceToken });
  initDesk(document.getElementById('panel-desk'), {
    apiBase: API_BASE, getToken: getDeviceToken,
    openTab: id => switchTab(id),
    openThread: async id => { switchTab('cas'); await showThread(id); },
    send: async text => {
      const item = await sendMessage(text, [], { threadId: null, header: '@sonnet ask' });
      setCasActivity(item.status, item.id);
      if (currentKey() === 'main') { addOrUpdateCasExchange(item); scrollCasMessages(); }
    },
    openCas: text => {
      switchTab('cas');
      const box = document.getElementById('cas-textarea');
      if (!box) return;
      box.value = box.value.trim() ? box.value + '\n' + text : text;
      box.dispatchEvent(new Event('input'));
      box.focus();
    },
  });
  if (resumeDesk) { resumeDesk = false; switchTab('desk'); }   // the Desk is ready now: back to the card he left open
  initShortFix(); // phones whose page is laid out short of the screen get the bottom bar moved down
  // Layout facts of this phone for the builders: once at load, then at most once per tab change.
  initScreenReport({ apiBase: API_BASE, getToken: getDeviceToken, getTab: () => currentTab });

  // Load history
  const draft = loadDraft();
  const textarea = document.getElementById('cas-textarea');
  if (textarea && draft) textarea.value = draft;

  const opened = await initThreads(showCasThread);
  if (!await showCasThread(opened)) return;
  startCasNoticeRefresh();

  let attachments=pendingAttachments();
  let preparing=false;
  const preview=document.getElementById('cas-attachment-preview');
  const attachmentPicker=document.getElementById('cas-attach-picker');
  function showAttachment() {
    preview.hidden=!attachments.length;
    if(attachments.length)preview.querySelector('img').src=attachments[0].url;
    else preview.querySelector('img').removeAttribute('src');
  }
  showAttachment();
  async function attach(file) {
    preparing=true;
    try {attachments=[await prepareScreenshot(file)];showAttachment();document.getElementById('cas-status').textContent='Screenshot ready. Add a question or send it to Cas.';}
    catch(error){document.getElementById('cas-status').textContent=error.message;}
    finally {preparing=false;attachmentPicker.value='';}
  }
  document.getElementById('cas-attach-btn').addEventListener('click',()=>attachmentPicker.click());
  attachmentPicker.addEventListener('change',()=>{if(attachmentPicker.files[0])attach(attachmentPicker.files[0]);});
  document.getElementById('cas-attachment-remove').addEventListener('click',()=>{attachments=[];showAttachment();});
  textarea.addEventListener('paste',event=>{
    const image=Array.from(event.clipboardData?.items || []).find(item=>item.kind==='file' && item.type.startsWith('image/'));
    if(image){event.preventDefault();const file=image.getAsFile();if(file)attach(file);}
  });
  // Composer submit
  const form = document.getElementById('cas-composer');
  const sendBtn = document.getElementById('cas-send-btn');
  if (form) {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const textarea = document.getElementById('cas-textarea');
      const statusEl = document.getElementById('cas-status');
      if (!textarea || !sendBtn) return;
      const text = textarea.value.trim() || (attachments.length?'Please review this screenshot.':'');
      if (!text || preparing) return;
      sendBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Sending...';
      try {
        const route = await routeFor(text, currentMode());
        const item = await sendMessage(text, attachments, route);
        attachments=[];showAttachment();
        textarea.value = '';
        textarea.style.height = '';
        setCasActivity(item.status, item.id);
        touch(route.key, text);
        addOrUpdateCasExchange(item);
        scrollCasMessages();
        if (statusEl) statusEl.textContent = '';
      } catch (err) {
        if (err.status === 401 || err.status === 403) { clearAuth(); return; }
        if (statusEl) {
          statusEl.textContent = 'Send failed: ' + (err.message || 'network error') +
            '. Draft preserved below.';
        }
      } finally {
        sendBtn.disabled = false;
      }
    });
  }

  // Auto-grow textarea, up to a cap; past it the box scrolls inside and Send stays put.
  const ta = document.getElementById('cas-textarea');
  if (ta) {
    ta.addEventListener('input', () => { saveDraft(ta.value); growComposer(); });
    growComposer();
    // On a phone the picture steps aside while typing, so the box and Send fit above the keyboard.
    const phone = window.matchMedia('(max-width: 959px)');
    let typingTimer;
    ta.addEventListener('focus', () => {
      clearTimeout(typingTimer);
      if (!phone.matches) return;
      document.body.classList.add('cas-typing');
      typing(true);
    });
    ta.addEventListener('blur', () => {
      clearTimeout(typingTimer);
      // Wait, so a tap on Send lands before anything moves.
      typingTimer = setTimeout(() => {
        if (document.activeElement === ta) return;
        document.body.classList.remove('cas-typing');
        typing(false);
      }, 400);
    });
  }
}

function growComposer() {
  const ta = document.getElementById('cas-textarea');
  if (!ta) return;
  const room = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const cap = Math.round(Math.min(160, Math.max(64, room * 0.28)));
  ta.style.height = '';
  if (ta.value) ta.style.height = Math.min(ta.scrollHeight, cap) + 'px';
}

// --- Cas signed commands ---
function initCasSafety() {
  const area = document.getElementById('cas-card-body');
  if (!area || document.getElementById('cas-stop-btn')) return;
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin:0.25rem 0;font-size:0.8rem';
  const code = document.createElement('span');
  code.id = 'cas-device-code';
  code.style.color = '#9aa4b2';
  const stop = document.createElement('button');
  stop.id = 'cas-stop-btn';
  stop.type = 'button';
  stop.textContent = 'Stop Cas';
  stop.style.cssText = 'background:#ef4444;color:#0a0e14;border:none;border-radius:6px;padding:0.35rem 0.75rem;font-weight:bold;cursor:pointer';
  stop.addEventListener('click', onCasStop);
  row.append(code, stop);
  area.prepend(row);
  offerDeviceKey().then(value => {
    code.textContent = 'Device code ' + value;
  }).catch(err => {
    if (err.status === 401 || err.status === 403) { clearAuth(); return; }
    code.textContent = 'This device cannot sign commands yet.';
  });
}

async function onCasStop() {
  if (!confirm('Stop Cas? It can only be restarted from the PC.')) return;
  const statusEl = document.getElementById('cas-status');
  try {
    // Stop always goes in the main chat: no thread check on the server can ever hold it back.
    const item = await sendSigned('stop', 'Stop Cas', '');
    if (currentKey() === 'main') addOrUpdateCasExchange(item);
    else toast('Stop sent. Its answer is in the main chat.');
    scrollCasMessages();
  } catch (err) {
    if (err.status === 401 || err.status === 403) { clearAuth(); return; }
    if (statusEl) statusEl.textContent = 'Stop was not sent. Stop the service on the PC if this is urgent.';
  }
}

const casCardsAnswered = new Set();

function buildCasCard(card, threadId = null) {
  const box = document.createElement('div');
  box.className = 'cas-card cas-approve';
  const summary = document.createElement('p');
  summary.textContent = card.summary || 'Confirm this action?'; // textContent: XSS-safe
  const answer = async decision => {
    casCardsAnswered.add(card.id);
    box.querySelectorAll('button').forEach(b => { b.disabled = true; });
    const body = JSON.stringify({ card_id: card.id, args_hash: card.args_hash, decision });
    try {
      addOrUpdateCasExchange(await sendSigned('approval', decision === 'approve' ? 'Approved' : 'Cancelled', body, threadId));
      box.remove();
      scrollCasMessages();
      return true;
    } catch (err) {
      casCardsAnswered.delete(card.id);
      if (err.status === 401 || err.status === 403) { clearAuth(); return true; }
      box.querySelectorAll('button').forEach(b => { b.disabled = false; });
      return false;   // the slide sheet stays open and says so
    }
  };
  const buttons = document.createElement('div');
  for (const [label, decision, cls] of [[SLIDE_WORDS.approve, 'approve', 'cas-crimson-btn'], ['Cancel', 'decline', 'cas-brass-btn']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = cls;
    button.textContent = label;
    // Approve sends something Cas will act on, so it takes the slide; Cancel only turns the action down, so it stays one tap.
    button.addEventListener('click', () => (decision === 'approve'
      ? confirmThen({ title: 'Approve this?', quote: card.summary || 'Confirm this action?', note: 'Cas will go ahead with this action.', label: slideLabel('approve') }, () => answer(decision))
      : answer(decision)));
    buttons.append(button);
  }
  box.append(summary, buttons);
  return box;
}

// --- Cas message rendering ---

function renderCasEmpty(msg) {
  const container = document.getElementById('cas-messages');
  if (!container) return;
  container.textContent = '';
  const el = document.createElement('div');
  el.className = 'cas-message-cas';
  const p = document.createElement('p');
  p.className = 'cas-msg-empty';
  p.textContent = msg;
  el.append(p);
  container.append(el);
}

// Show one thread's conversation. Returns false when the device has been signed out.
let casShowing = 0;
async function showCasThread(key) {
  const shown = ++casShowing;
  if (key === 'new') {
    renderCasEmpty(draftNote());
    return true;
  }
  try {
    const items = await loadHistory(20, key);
    if (shown !== casShowing) return true; // another thread was opened meanwhile
    renderCasHistory(items, key === 'main' ? 'Your conversation with Cas will appear here.'
      : 'Nothing here yet. Cas remembers this thread on its own, even days later.');
    resumePendingPolling(items.filter(unfinished));
    if (key === 'main') noteMainSeen(items);
  } catch (e) {
    if (e.status === 401 || e.status === 403) { clearAuth(); return false; }
    renderCasEmpty('Your conversation with Cas will appear here.');
  }
  return true;
}

// Cas can message first: questions, finished projects and the daily digest. They arrive in the main chat.
let casNoticeRefresh = null;
const MAIN_SEEN_KEY = 'cas-main-seen';

function noteMainSeen(items) {
  const newest = items.reduce((max, item) => Math.max(max, item.created || 0), 0);
  try { localStorage.setItem(MAIN_SEEN_KEY, String(newest)); } catch {}
}

// Messages the phone stopped following at the 40-minute poll limit. With the PC off, the server
// keeps such a job marked running; following it again each minute would show Cas working for good.
// A reload starts fresh, so a job that does finish later is picked up then.
const gaveUp = new Set();
const unfinished = item => ['queued', 'running'].includes(item.status) && !gaveUp.has(item.id);

// Cas may be working in a thread that is not open, or since before the app was opened.
// The newest messages across every thread say so; each unfinished one is then followed to the end,
// and its poll clears it from the picture's list when it finishes.
async function sweepCasJobs() {
  try {
    const live = (await loadHistory(20)).filter(unfinished);
    live.forEach(item => setCasActivity(item.status, item.id));
    resumePendingPolling(live);
  } catch { /* the next refresh tries again */ }
}

function startCasNoticeRefresh() {
  if (casNoticeRefresh) return;
  casNoticeRefresh = async () => {
    if (document.hidden) return;
    sweepCasJobs();
    try {
      const items = await loadHistory(20, 'main');
      if (currentKey() !== 'main') {
        const seenAt = Number(localStorage.getItem(MAIN_SEEN_KEY) || 0);
        setMainUnread(items.some(item => (item.created || 0) > seenAt));
        return;
      }
      noteMainSeen(items);
      const fresh = [...items].reverse().filter(item => !document.getElementById('cas-msg-' + item.id));
      if (!fresh.length) return;
      const follow = nearBottom(document.getElementById('cas-messages'));
      fresh.forEach(addOrUpdateCasExchange);
      if (follow) scrollCasMessages();
    } catch { /* the next refresh tries again */ }
  };
  setInterval(casNoticeRefresh, 60000);
  document.addEventListener('visibilitychange', casNoticeRefresh);
  sweepCasJobs();
}

const inView = item => (item.thread_id || 'main') === currentKey();

function renderCasHistory(items, emptyText = 'Your conversation with Cas will appear here.') {
  const container = document.getElementById('cas-messages');
  if (!container) return;
  container.textContent = '';
  if (!items.length) {
    renderCasEmpty(emptyText);
    return;
  }
  // items arrive newest-first; reverse to show oldest first
  [...items].reverse().forEach(item => {
    const el = buildExchangeEl(item);
    el.id = 'cas-msg-' + item.id;
    container.append(el);
  });
  items.filter(unfinished).forEach(item => setCasActivity(item.status, item.id));
  setCasActivity('completed');
  scrollCasMessages();
}

function addOrUpdateCasExchange(item) {
  const container = document.getElementById('cas-messages');
  if (!container || !inView(item)) return;
  // Remove empty state if present
  container.querySelectorAll('.cas-msg-empty').forEach(e => e.parentElement?.remove());
  const existing = document.getElementById('cas-msg-' + item.id);
  const el = buildExchangeEl(item);
  el.id = 'cas-msg-' + item.id;
  if (existing) {
    existing.replaceWith(el);
  } else {
    container.append(el);
  }
}

function onCasMessageUpdate(item) {
  if (item.status === 'failed' && /^Timed out waiting/.test(item.error || '')) gaveUp.add(item.id);
  setCasActivity(item.status, item.id);
  const finished = item.status === 'completed' || item.status === 'failed';
  if (item.thread_id && finished) touch(item.thread_id, item.reply || item.error || '', { reply: true });
  // A reply for a thread that is not open waits there; the lamp on the thread name shows it.
  if (!inView(item)) {
    if (!item.thread_id && finished) setMainUnread(true);
    return;
  }
  // This runs every few seconds during a job, so it must not pull Chris away from what they are reading.
  const follow = nearBottom(document.getElementById('cas-messages'));
  addOrUpdateCasExchange(item);
  if (follow) scrollCasMessages();
  const statusEl = document.getElementById('cas-status');
  if (!statusEl) return;
  if (item.status === 'completed') {
    statusEl.textContent = '';
  } else if (item.status === 'failed') {
    statusEl.textContent = item.error ? 'Error: ' + item.error.slice(0, 100) : 'Reply failed.';
  } else if (item.status === 'running') {
    statusEl.textContent = 'Cas is responding...';
  } else if (item.status === 'queued') {
    statusEl.textContent = 'Message queued. Worker must be running on the home PC.';
  }
}

const GEAR_SVG = '<svg viewBox="0 0 24 24"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8.5 3.5-2.1-.6-.5-1.3 1-1.9-1.6-1.6-1.9 1-1.3-.5-.6-2.1h-2.2l-.6 2.1-1.3.5-1.9-1-1.6 1.6 1 1.9-.5 1.3-2.1.6v2.2l2.1.6.5 1.3-1 1.9 1.6 1.6 1.9-1 1.3.5.6 2.1h2.2l.6-2.1 1.3-.5 1.9 1 1.6-1.6-1-1.9.5-1.3 2.1-.6Z"/></svg>';
const ACT_SVG = {
  wrench: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>',
  branch: '<svg viewBox="0 0 24 24"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 7v10M18 11c0 4-6 3-12 6"/></svg>',
};
const REFERRED_NOTE = '(Sonnet passed this one to Opus.)';

// Who answered, under each reply. Read from the PC's note on the reply, not from what this phone asked for.
function replyMeta(item) {
  const meta = document.createElement('span');
  const dot = document.createElement('i');
  const by = item.card && typeof item.card.answered_by === 'string' ? item.card.answered_by : '';
  let cls = '', text = '';
  if (!item.message && !(item.attachments || []).length) text = 'Cas update';
  else if (by && item.mode === 'change') { cls = 'change'; text = `Made by ${by} · own branch, tested`; }
  else if (by && (item.reply || '').includes(REFERRED_NOTE)) { cls = 'opus'; text = 'Sonnet passed this to Opus · read only'; }
  else if (by) { cls = by === 'Opus' ? 'opus' : (item.model || '').startsWith('chatgpt:') ? 'gpt' : ''; text = `Answered by ${by} · read only`; }
  if (!text) return null;
  meta.className = 'cas-meta' + (cls ? ' ' + cls : '');
  meta.append(dot, document.createTextNode(text));
  return meta;
}

// In a Brainstorm thread, each numbered idea in Cas's answer can start a loop. The loop gets its own
// sub-thread, and its card waits in Missions. Starting one only asks Cas to draft a card; nothing is spent.
function loopIdeas(reply) {
  const ideas = [];
  for (const line of String(reply).split('\n')) {
    const found = line.match(/^\s{0,3}(?:\*\*)?(\d{1,2})[.)]\s+(.{3,})$/);
    if (found && ideas.length < 10 && !ideas.some(i => i.n === found[1])) {
      ideas.push({ n: found[1], text: found[2].replace(/\*\*/g, '').trim().slice(0, 500) });
    }
  }
  return ideas;
}

function loopStarters(item) {
  const ideas = loopIdeas(item.reply);
  if (ideas.length < 2) return null;
  const row = document.createElement('div');
  row.className = 'cas-acts cas-loop-starts';
  const label = document.createElement('span');
  label.className = 'cas-loop-label';
  label.textContent = 'Start loop:';
  row.append(label);
  ideas.forEach(idea => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'cas-act';
    chip.textContent = idea.n;
    chip.setAttribute('aria-label', `Start a loop for idea ${idea.n}: ${idea.text}`);
    chip.addEventListener('click', async () => {
      if (!confirm(`Start a loop for idea ${idea.n}?\n\n${idea.text}\n\nCas drafts its card. It waits for your approval in Missions.`)) return;
      chip.disabled = true;
      try {
        const title = ('Loop: ' + idea.text.replace(/[^\w\s,&'-]/g, ' ').replace(/\s+/g, ' ')).trim().slice(0, 80);
        const sub = await createThread({ title, folder_id: null, parent_id: item.thread_id, model: 'sonnet' });
        await sendMessage('loop start: ' + idea.text, [], { threadId: sub.id, header: '@sonnet ask' });
        chip.textContent = idea.n + ' ✓';
        toast('Loop started. Its card will wait in Missions, under Loops.');
      } catch {
        chip.disabled = false;
        toast('Could not start the loop. Try again.');
      }
    });
    row.append(chip);
  });
  return row;
}

function offerActions(item) {
  const acts = document.createElement('div');
  acts.className = 'cas-acts';
  const make = document.createElement('button');
  make.type = 'button';
  make.className = 'cas-act go';
  make.innerHTML = ACT_SVG.wrench;
  make.append('Make this a code change');
  make.addEventListener('click', () => {
    // The wording goes in the box first, so a code job never starts from one stray tap.
    const box = document.getElementById('cas-textarea');
    if (box.value.trim()) { toast('Send or clear your message first'); return; }
    setMode('change', { quiet: true });
    box.value = 'Make the change you described in your last answer.';
    saveDraft(box.value);
    document.getElementById('cas-card-handle')?.click();
    box.focus();
    toast('Change code is on. Check the wording, then Send.');
  });
  const branch = document.createElement('button');
  branch.type = 'button';
  branch.className = 'cas-act';
  branch.innerHTML = ACT_SVG.branch;
  branch.append('Branch off');
  branch.addEventListener('click', () => branchOff(item.thread_id || 'main'));
  acts.append(make, branch);
  return acts;
}

// Every bubble can be selected by a long press, and this button is the sure way on a phone.
const COPY_SVG = '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>';

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older Safari: fall back below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

function copyButton(text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cas-copy';
  button.setAttribute('aria-label', 'Copy this message');
  button.innerHTML = COPY_SVG;
  const label = document.createElement('span');
  label.textContent = 'Copy';
  button.append(label);
  button.addEventListener('click', async event => {
    event.stopPropagation();
    label.textContent = await copyText(text) ? 'Copied' : 'Press and hold the text to copy';
    setTimeout(() => { label.textContent = 'Copy'; }, 2000);
  });
  return button;
}

function buildExchangeEl(item) {
  observeWork(item);
  const wrap = document.createElement('div');
  wrap.className = 'cas-turn';

  // User bubble
  const userEl = document.createElement('div');
  userEl.className = 'cas-message-user';
  if (item.mode === 'change') {
    const stamp = document.createElement('span');
    stamp.className = 'cas-stamp';
    stamp.textContent = 'CODE CHANGE';
    userEl.append(stamp);
  }
  const userText = document.createElement('p');
  userText.textContent = item.message || ''; // textContent: XSS-safe
  userEl.append(userText);
  if (item.message) userEl.append(copyButton(item.message));
  for (const attachment of item.attachments || []) {
    if(!/^data:image\/(png|jpeg|webp);base64,/.test(attachment.url || '') || attachment.url.length>180000)continue;
    const screenshot=document.createElement('img');screenshot.src=attachment.url;screenshot.alt='Screenshot sent to Cas';screenshot.className='cas-chat-screenshot';userEl.append(screenshot);
  }
  // A message Cas started itself has no bubble from Chris.
  if (item.message || (item.attachments || []).length) wrap.append(userEl);

  // Cas bubble (status / reply), with her face beside it
  const says = document.createElement('div');
  says.className = 'cas-says';
  const face = document.createElement('img');
  face.className = 'cas-face' + (item.status === 'running' || item.status === 'queued' ? ' cas-face-busy' : '');
  face.src = 'assets/cas/face.jpg';
  face.alt = '';
  const casEl = document.createElement('div');
  casEl.className = 'cas-message-cas';
  const casText = document.createElement('p');

  if (item.status === 'queued') {
    casText.className = 'cas-msg-queued';
    casText.textContent = 'Queued. Worker will pick this up when running.';
  } else if (item.status === 'running') {
    if (item.mode === 'ask') {
      casText.className = 'cas-thinking';
      const gears = document.createElement('span');
      gears.className = 'cas-gears';
      gears.innerHTML = GEAR_SVG + GEAR_SVG;
      casText.append(gears, document.createTextNode(`${modelLabel(item.model).name} is reading the code, the live data and this thread...`));
    } else {
      casText.className = 'cas-msg-running';
      casText.textContent = 'Cas is working on this on its own branch. Longer jobs can take several minutes.';
    }
  } else if (item.status === 'completed' && item.reply) {
    casText.textContent = item.reply; // textContent: XSS-safe
  } else if (item.status === 'failed') {
    casText.className = 'cas-msg-failed';
    casText.textContent = item.error || 'Message not delivered.';
  }

  casText.style.whiteSpace = 'pre-wrap';
  casEl.append(casText);
  if (item.status === 'completed') {
    const meta = replyMeta(item);
    if (meta) casEl.append(meta);
    if (item.reply) casEl.append(copyButton(item.reply));
    if (item.card && item.card.offer === 'change') casEl.append(offerActions(item));
    if (item.thread_id && item.reply && inBrainstorm(item.thread_id)) {
      const loops = loopStarters(item);
      if (loops) casEl.append(loops);
    }
  }
  const cardOpen = item.card && item.card.id && !casCardsAnswered.has(item.card.id) && Date.now() / 1000 < item.card.expires_at;
  if (item.status === 'completed' && cardOpen) casEl.append(buildCasCard(item.card, item.thread_id || null));
  says.append(face, casEl);
  wrap.append(says);
  return wrap;
}

function scrollCasMessages() {
  const c = document.getElementById('cas-messages');
  if (c) requestAnimationFrame(() => { c.scrollTop = c.scrollHeight; });
}

// ---------------------------------------------------------------------------
// "MORE" PANEL
// ---------------------------------------------------------------------------
function renderMore() {
  const panel = document.getElementById('panel-more');
  if (!panel) return;
  const items = [
    { id: 'content-review', label: 'Review' },
    { id: 'agents',         label: 'Agents' },
    { id: 'log',            label: 'Log' },
    { id: 'settings',       label: 'Settings' },
  ];
  panel.innerHTML = `
    <div class="panel-card">
      <div class="panel-card-title">More</div>
      <div class="more-nav-grid">
        ${items.map(it =>
          `<button class="more-nav-btn" data-more-tab="${it.id}">${esc(it.label)}</button>`
        ).join('')}
      </div>
    </div>`;
  try { const card = panel.querySelector('.panel-card'); if (card) card.append(galleryEntryNode()); } catch { /* More never depends on the Gallery */ }
  panel.querySelectorAll('.more-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.moreTab));
  });
}

// ---------------------------------------------------------------------------
// TAB CONTENT (existing panels, unchanged logic)
// ---------------------------------------------------------------------------
function updateTabContent() {
  if (!apiData) return;
  if (currentTab === 'missions')       renderMissions();
  if (currentTab === 'content-review') renderContentReview();
  if (currentTab === 'agents')         renderAgents();
  if (currentTab === 'log')            renderLog();
  if (currentTab === 'settings')       renderSettings();
}

// --- CONTENT REVIEW ---
let currentReviewItem = null;
let reviewPanelMode = 'idle';
let isLoadingReview = false;
let reviewPlatform = 'reddit';
let reviewTab = 'posts';
let reviewRenderedItemId = null;

// The 3D map's "Waiting on you" button opens the screen where that work is done.
function openReviewFromMap(which) {
  reviewPanelMode = 'idle'; anchorRejectMode = false; anchorDecidedView = false;
  if (which === 'x') {
    reviewTab = 'x'; xQueue = null; xError = false;
  } else {
    reviewTab = 'posts'; reviewPlatform = 'reddit'; currentReviewItem = null; reviewRenderedItemId = null;
  }
  xRenderedKey = null;
  switchTab('content-review');
}
setMap3dReviewOpener(openReviewFromMap);

const VALID_RUBRIC_DIMS = new Set([
  'task_fulfillment','factual_grounding','clarity_scannability','voice_fit','value_usefulness'
]);

async function fetchNextReviewItem(platform = null) {
  try {
    const res = await fetch(`${API_BASE}/api/content-review/next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify({ platform }),
    });
    if (res.status === 401 || res.status === 403) { clearAuth(); return null; }
    if (!res.ok) return null;
    return (await res.json()).item || null;
  } catch { return null; }
}

async function submitVerdict(payload) {
  try {
    const res = await fetch(`${API_BASE}/api/content-review/verdict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) { clearAuth(); return null; }
    if (!res.ok) { alert('Verdict submit failed: ' + res.status); return null; }
    return await res.json();
  } catch { alert('Network error submitting verdict'); return null; }
}

function renderXpToast(xpAwarded, breakdown, idempotent) {
  if (idempotent) return;
  const toast = document.createElement('div');
  toast.style.cssText = 'position:fixed;top:1rem;left:50%;transform:translateX(-50%);background:#d4a853;color:#0a0e14;padding:0.75rem 1.25rem;border-radius:8px;font-weight:bold;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,0.4);';
  const parts = [`+${xpAwarded} XP`];
  if (breakdown?.base) parts.push(`base ${breakdown.base}`);
  if (breakdown?.corrections) parts.push(`corrections +${breakdown.corrections}`);
  if (breakdown?.streak_multiplier > 1) parts.push(`x${breakdown.streak_multiplier} streak`);
  toast.textContent = parts.join(' | ');
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function dimCardHtml(name, dim) {
  if (!dim || dim.abstained) return `<div class="panel-card" style="opacity:0.6"><div class="panel-card-title">${esc(name)}</div><div style="font-size:0.85rem;color:#888">(abstained or unavailable)</div></div>`;
  const labelColors = { fail:'#ef4444', partial:'#f97316', meets:'#22c55e', strong:'#22d3ee' };
  const labelStr = String(dim.label || 'unknown');
  const color = labelColors[labelStr] || '#888';
  const score = ((dim.calibrated_score || 0) * 10).toFixed(1);
  const conf = dim.confidence != null ? (dim.confidence * 100).toFixed(0) + '%' : '?';
  const evidence = Array.isArray(dim.evidence) ? dim.evidence.slice(0, 3) : [];
  return `<div class="panel-card">
    <div class="panel-card-title">${esc(name)}</div>
    <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.5rem">
      <span style="background:${color};color:#0a0e14;padding:0.25rem 0.5rem;border-radius:4px;font-weight:bold;font-size:0.85rem">${esc(labelStr.toUpperCase())}</span>
      <span style="color:#22d3ee">${score}/10</span>
      <span style="color:#888;font-size:0.85rem">conf ${conf}</span>
    </div>
    ${evidence.length ? `<ul style="margin:0;padding-left:1.25rem;font-size:0.8rem;color:#aaa">${evidence.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
    <div style="margin-top:0.5rem">
      <label style="font-size:0.8rem;color:#888">Override:</label>
      <select data-dim="${esc(name)}" class="correction-select" style="margin-left:0.5rem;background:#141922;color:#c8d0dc;border:1px solid #1e2530;padding:0.25rem;border-radius:4px">
        <option value="">(no change)</option>
        <option value="fail">fail</option><option value="partial">partial</option>
        <option value="meets">meets</option><option value="strong">strong</option>
      </select>
    </div>
  </div>`;
}

function platformSelectorHtml() {
  const opts = [['reddit','Reddit'],['x','X'],['both','Both']];
  return '<div class="panel-card" style="display:flex;gap:0.5rem;justify-content:center">' +
    opts.map(([v,l]) => `<button data-platform="${v}" class="platform-btn" style="flex:1;background:${reviewPlatform===v?'#22d3ee':'#141922'};color:${reviewPlatform===v?'#0a0e14':'#c8d0dc'};border:1px solid #1e2530;padding:0.5rem;border-radius:6px;font-weight:bold;cursor:pointer">${l}</button>`).join('') +
    '</div>';
}

function wirePlatformSelector(panel) {
  panel.querySelectorAll('.platform-btn').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.platform === reviewPlatform) return;
    reviewPlatform = btn.dataset.platform; currentReviewItem = null; reviewRenderedItemId = null; reviewPanelMode = 'idle';
    renderContentReview();
  }));
}

function reviewModeSelectorHtml() {
  const tabs = [['posts','Posts'],['anchors','Anchors'],['x','X Posts'],['tracker','X Tracker']];
  return '<div class="panel-card" style="display:flex;gap:0.5rem;justify-content:center">' +
    tabs.map(([v,l]) => `<button data-review-tab="${v}" class="review-tab-btn" style="flex:1;background:${reviewTab===v?'#d4a853':'#141922'};color:${reviewTab===v?'#0a0e14':'#c8d0dc'};border:1px solid #1e2530;padding:0.5rem;border-radius:6px;font-weight:bold;cursor:pointer">${l}</button>`).join('') +
    '</div>';
}

function wireReviewModeSelector(panel) {
  panel.querySelectorAll('.review-tab-btn').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.reviewTab === reviewTab) return;
    reviewTab = btn.dataset.reviewTab; reviewPanelMode = 'idle'; anchorRejectMode = false; anchorDecidedView = false;
    if (reviewTab === 'x') { xQueue = null; xError = false; }
    if (reviewTab === 'tracker') { xTracker = null; xTrackerError = false; xTrackerLoading = false; xTrackerOnlyNoLink = false; }
    xRenderedKey = null;
    renderContentReview();
  }));
}

function renderContentReview() {
  const panel = document.getElementById('panel-content-review');
  if (!panel) return;
  if (reviewTab === 'anchors') { renderAnchorReview(); return; }
  if (reviewTab === 'x') { renderXReview(); return; }
  if (reviewTab === 'tracker') { renderXTracker(); return; }
  if (reviewPanelMode === 'edit' || reviewPanelMode === 'reject') return;
  if (currentReviewItem && !isLoadingReview && reviewRenderedItemId === currentReviewItem.post_id) return;
  if (currentReviewItem === null && !isLoadingReview) {
    isLoadingReview = true;
    panel.innerHTML = reviewModeSelectorHtml() + `<div class="panel-card"><div class="panel-card-title">Loading...</div></div>`;
    wireReviewModeSelector(panel);
    fetchNextReviewItem(reviewPlatform === 'both' ? null : reviewPlatform).then(item => {
      isLoadingReview = false;
      if (item) { item._renderedAt = Date.now(); currentReviewItem = item; renderContentReview(); }
      else {
        panel.innerHTML = reviewModeSelectorHtml() + platformSelectorHtml() + `<div class="panel-card">
          <div class="panel-card-title">No posts to review</div>
          <div style="font-size:0.9rem;color:#888;margin-bottom:0.75rem">Queue is empty.</div>
          <button id="review-refresh-btn" style="background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Check again</button>
        </div>`;
        wirePlatformSelector(panel); wireReviewModeSelector(panel);
        document.getElementById('review-refresh-btn')?.addEventListener('click', () => { currentReviewItem = null; reviewRenderedItemId = null; renderContentReview(); });
      }
    });
    return;
  }
  if (isLoadingReview) return;
  const item = currentReviewItem;
  const verdict = item.rubric_verdict;
  const dims = verdict ? (verdict.dimensions || {}) : {};
  const overallScore = verdict && typeof verdict.overall_score === 'number' ? verdict.overall_score.toFixed(1) : '0.0';
  const overall = verdict ? `<span style="color:#22d3ee">${overallScore}/10</span> conf <span style="color:#888">${esc(verdict.overall_confidence||'low')}</span>` : '<span style="color:#888">no rubric</span>';
  const recAction = verdict ? esc(verdict.recommended_action||'human_review') : 'manual';
  const ageMin = item.queue_age_seconds ? Math.round(item.queue_age_seconds/60) : 0;
  const subreddit = item.subreddit || (item.platform==='x' ? 'X' : 'unknown');
  const platformLabel = String(item.platform||'reddit').toUpperCase();
  const oppSrc = item.opportunity_source || {};
  panel.innerHTML = reviewModeSelectorHtml() + platformSelectorHtml() + `
    <div class="panel-card">
      <div class="panel-card-title">${esc(platformLabel)} | r/${esc(subreddit)} | ${esc(item.post_type||'?')}</div>
      <div style="font-size:0.85rem;color:#888;margin-bottom:0.5rem">${esc(item.post_id||'?')} | age ${ageMin}m | ${overall} | rec: ${recAction}</div>
      ${oppSrc.post_title||oppSrc.thread_url ? `<div style="background:#1a1e28;color:#c8d0dc;padding:0.75rem;border-radius:6px;margin-bottom:0.75rem;border-left:3px solid #d4a853">
        <div style="font-size:0.8rem;color:#d4a853;font-weight:bold;margin-bottom:0.25rem">ORIGINAL POST</div>
        ${oppSrc.post_title ? `<div style="font-size:0.9rem;color:#c8d0dc;font-weight:bold;margin-bottom:0.25rem">${esc(oppSrc.post_title)}</div>` : ''}
        ${oppSrc.post_body_snippet ? `<div style="font-size:0.85rem;color:#aaa;margin-bottom:0.5rem;white-space:pre-wrap">${esc(oppSrc.post_body_snippet)}</div>` : ''}
        ${oppSrc.thread_url ? `<a href="${esc(oppSrc.thread_url)}" target="_blank" rel="noopener" style="font-size:0.8rem;color:#22d3ee;text-decoration:underline">View on Reddit</a>` : ''}
      </div>` : ''}
      <div style="font-size:0.8rem;color:#888;margin-bottom:0.25rem">GENERATED REPLY</div>
      <div style="background:#0a0e14;color:#e6edf3;padding:0.75rem;border-radius:6px;font-family:monospace;font-size:0.85rem;white-space:pre-wrap;max-height:300px;overflow-y:auto;border:1px solid #1e2530">${esc(item.body||'(no body)')}</div>
    </div>
    ${verdict && Object.keys(dims).length ? `<div class="panel-card-title" style="margin-top:1rem;padding:0 0.5rem">Rubric Dimensions</div>${Object.entries(dims).map(([n,d])=>dimCardHtml(n,d)).join('')}` : ''}
    <div class="panel-card" id="action-panel">
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;justify-content:center">
        <button data-action="approve" class="action-btn" style="background:#22c55e;color:#0a0e14;border:none;padding:0.75rem 1.25rem;border-radius:6px;font-weight:bold;cursor:pointer">Approve</button>
        <button data-action="edit" class="action-btn" style="background:#eab308;color:#0a0e14;border:none;padding:0.75rem 1.25rem;border-radius:6px;font-weight:bold;cursor:pointer">Edit</button>
        <button data-action="reject" class="action-btn" style="background:#ef4444;color:#0a0e14;border:none;padding:0.75rem 1.25rem;border-radius:6px;font-weight:bold;cursor:pointer">Reject</button>
        <button data-action="skip" class="action-btn" style="background:#444;color:#c8d0dc;border:none;padding:0.75rem 1.25rem;border-radius:6px;cursor:pointer">Skip</button>
      </div>
      <div id="extra-fields" style="margin-top:1rem"></div>
    </div>`;
  panel.querySelectorAll('.action-btn').forEach(btn => btn.addEventListener('click', () => onReviewAction(btn.dataset.action)));
  wirePlatformSelector(panel); wireReviewModeSelector(panel);
  reviewRenderedItemId = item.post_id;
}

function gatherCorrections() {
  const out = {};
  document.getElementById('panel-content-review')?.querySelectorAll('.correction-select').forEach(sel => {
    if (sel.value && VALID_RUBRIC_DIMS.has(sel.dataset.dim)) out[sel.dataset.dim] = sel.value;
  });
  return out;
}

async function onReviewAction(action) {
  if (!currentReviewItem) return;
  if (action === 'skip') { currentReviewItem = null; reviewRenderedItemId = null; reviewPanelMode = 'idle'; renderContentReview(); return; }
  if (action === 'edit' && reviewPanelMode === 'edit') return;
  if (action === 'reject' && reviewPanelMode === 'reject') return;
  if (action === 'edit' && reviewPanelMode !== 'edit') {
    reviewPanelMode = 'edit';
    const extra = document.getElementById('extra-fields');
    if (extra) extra.innerHTML = `
      <label style="display:block;color:#888;font-size:0.85rem;margin-bottom:0.25rem">Edited body:</label>
      <textarea id="edit-body" style="width:100%;height:150px;background:#0a0e14;color:#c8d0dc;border:1px solid #1e2530;border-radius:4px;padding:0.5rem;font-family:monospace;font-size:0.85rem">${esc(currentReviewItem.body||'')}</textarea>
      <label style="display:block;color:#888;font-size:0.85rem;margin:0.5rem 0 0.25rem">Edit diff:</label>
      <textarea id="edit-diff" placeholder="What did you change?" style="width:100%;height:60px;background:#0a0e14;color:#c8d0dc;border:1px solid #1e2530;border-radius:4px;padding:0.5rem;font-size:0.85rem"></textarea>
      <button id="submit-edit" style="margin-top:0.5rem;background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Submit Edit + Approve</button>`;
    document.getElementById('submit-edit')?.addEventListener('click', () => onReviewAction('submit-edit'));
    return;
  }
  if (action === 'reject' && reviewPanelMode !== 'reject') {
    reviewPanelMode = 'reject';
    const extra = document.getElementById('extra-fields');
    if (extra) extra.innerHTML = `
      <label style="display:block;color:#888;font-size:0.85rem;margin-bottom:0.25rem">Why reject?</label>
      <textarea id="reject-reason" placeholder="Wrong tone, banned claim, off-topic..." style="width:100%;height:80px;background:#0a0e14;color:#c8d0dc;border:1px solid #1e2530;border-radius:4px;padding:0.5rem;font-size:0.85rem"></textarea>
      <button id="submit-reject" style="margin-top:0.5rem;background:#ef4444;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Submit Reject</button>`;
    document.getElementById('submit-reject')?.addEventListener('click', () => onReviewAction('submit-reject'));
    return;
  }
  const start = currentReviewItem._renderedAt || Date.now();
  let payload = {
    post_id: currentReviewItem.post_id,
    platform: currentReviewItem.platform || 'reddit',
    chris_corrections: gatherCorrections(),
    review_duration_seconds: Math.min(3600, Math.round((Date.now()-start)/1000)),
  };
  if (action === 'approve') { payload.chris_action = 'approve'; payload.chris_overall = 'approve'; }
  else if (action === 'submit-edit') {
    const editedBody = document.getElementById('edit-body')?.value || '';
    const editDiff = (document.getElementById('edit-diff')?.value || '').trim();
    if (editedBody === (currentReviewItem.body||'') && !editDiff) { alert('No changes detected.'); return; }
    payload.chris_action = 'edit'; payload.chris_overall = 'approve';
    payload.edited_body = editedBody; payload.edit_diff = editDiff || null;
  } else if (action === 'submit-reject') {
    payload.chris_action = 'reject'; payload.chris_overall = 'reject';
    payload.rejection_reason = (document.getElementById('reject-reason')?.value || '').trim() || null;
  }
  const result = await submitVerdict(payload);
  if (result?.success) {
    renderXpToast(result.xp_awarded, result.xp_breakdown, result.idempotent);
    currentReviewItem = null; reviewRenderedItemId = null; reviewPanelMode = 'idle';
    renderContentReview();
  }
}

// --- ANCHOR REVIEW (unchanged) ---
let currentAnchorItem = null;
let isLoadingAnchor = false;
let anchorRejectMode = false;
let anchorDecidedView = false;

async function fetchNextAnchor() {
  try {
    const res = await fetch(`${API_BASE}/api/anchor-review/next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify({}),
    });
    if (res.status === 401 || res.status === 403) { clearAuth(); return null; }
    if (!res.ok) return null;
    return (await res.json()).item || null;
  } catch { return null; }
}

async function submitAnchorDecision(candidateId, decision, rejectReason = null) {
  try {
    const body = { candidate_id: candidateId, decision };
    if (decision === 'reject' && rejectReason) body.reject_reason = rejectReason;
    const res = await fetch(`${API_BASE}/api/anchor-review/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) { clearAuth(); return null; }
    if (!res.ok) { alert('Anchor decision failed: ' + res.status); return null; }
    return await res.json();
  } catch { alert('Network error'); return null; }
}

function renderAnchorReview() {
  const panel = document.getElementById('panel-content-review');
  if (!panel) return;
  if (anchorRejectMode || anchorDecidedView) return;
  if (currentAnchorItem === null && !isLoadingAnchor) {
    isLoadingAnchor = true;
    panel.innerHTML = reviewModeSelectorHtml() + `<div class="panel-card"><div class="panel-card-title">Loading anchor...</div></div>`;
    wireReviewModeSelector(panel);
    fetchNextAnchor().then(item => {
      isLoadingAnchor = false;
      if (item) { currentAnchorItem = item; renderAnchorReview(); }
      else {
        panel.innerHTML = reviewModeSelectorHtml() + `<div class="panel-card">
          <div class="panel-card-title">No anchors to review</div>
          <button id="anchor-refresh-btn" style="background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Check again</button>
          <button id="anchor-decided-btn" style="margin-left:0.5rem;background:#1e2530;color:#c8d0dc;border:none;padding:0.6rem 1rem;border-radius:6px;cursor:pointer">Recent decisions</button>
        </div>`;
        wireReviewModeSelector(panel);
        document.getElementById('anchor-refresh-btn')?.addEventListener('click', () => { currentAnchorItem = null; renderAnchorReview(); });
        document.getElementById('anchor-decided-btn')?.addEventListener('click', () => renderDecidedAnchors());
      }
    });
    return;
  }
  if (isLoadingAnchor) return;
  const item = currentAnchorItem;
  const labelColors = { strong:'#22c55e', fail:'#ef4444' };
  const color = labelColors[item.label] || '#888';
  const personaTxt = item.persona_id ? esc(item.persona_id) + (item.persona_inferred?' (inferred)':'') : 'unknown';
  panel.innerHTML = reviewModeSelectorHtml() + `
    <div class="panel-card">
      <div class="panel-card-title">Anchor candidate</div>
      <div style="font-size:0.85rem;color:#888;margin-bottom:0.5rem">${esc(item.post_id||'?')} | ${esc(item.dimension||'voice_fit')}</div>
      <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.75rem">
        <span style="background:${color};color:#0a0e14;padding:0.25rem 0.6rem;border-radius:4px;font-weight:bold;font-size:0.8rem">${esc(String(item.label||'').toUpperCase())} EXAMPLE</span>
        <span style="background:#1e2530;color:#c8d0dc;padding:0.25rem 0.6rem;border-radius:4px;font-size:0.8rem">${personaTxt}</span>
      </div>
      ${item.title ? `<div style="font-size:0.95rem;color:#c8d0dc;font-weight:bold;margin-bottom:0.5rem">${esc(item.title)}</div>` : ''}
      <div style="background:#0a0e14;color:#e6edf3;padding:0.75rem;border-radius:6px;font-family:monospace;font-size:0.85rem;white-space:pre-wrap;max-height:50vh;overflow-y:auto;border:1px solid #1e2530">${esc(item.body||item.excerpt||'')}</div>
      ${item.thread_url ? `<a href="${esc(item.thread_url)}" target="_blank" rel="noopener" style="display:inline-block;margin-top:0.5rem;font-size:0.8rem;color:#22d3ee;text-decoration:underline">View thread</a>` : ''}
    </div>
    <div class="panel-card">
      <div style="display:flex;gap:0.5rem;justify-content:center">
        <button data-anchor-action="approve" class="anchor-btn" style="background:#22c55e;color:#0a0e14;border:none;padding:0.75rem 1.25rem;border-radius:6px;font-weight:bold;cursor:pointer">Approve</button>
        <button data-anchor-action="reject" class="anchor-btn" style="background:#ef4444;color:#0a0e14;border:none;padding:0.75rem 1.25rem;border-radius:6px;font-weight:bold;cursor:pointer">Reject</button>
        <button data-anchor-action="skip" class="anchor-btn" style="background:#444;color:#c8d0dc;border:none;padding:0.75rem 1.25rem;border-radius:6px;cursor:pointer">Skip</button>
      </div>
      <div style="text-align:center;margin-top:0.6rem">
        <button id="anchor-decided-btn" style="background:none;color:#22d3ee;border:none;cursor:pointer;font-size:0.8rem;text-decoration:underline">Recent decisions</button>
      </div>
    </div>`;
  panel.querySelectorAll('.anchor-btn').forEach(btn => btn.addEventListener('click', () => onAnchorAction(btn.dataset.anchorAction)));
  document.getElementById('anchor-decided-btn')?.addEventListener('click', () => renderDecidedAnchors());
  wireReviewModeSelector(panel);
}

async function fetchAnchorQueueCount() {
  try {
    const res = await fetch(`${API_BASE}/api/anchor-review/queue`, { headers: { 'Authorization': 'Bearer ' + getDeviceToken() } });
    if (!res.ok) return null;
    return (await res.json()).total_pending;
  } catch { return null; }
}

async function fetchDecidedAnchors() {
  try {
    const res = await fetch(`${API_BASE}/api/anchor-review/decided?status=rejected&limit=20`, { headers: { 'Authorization': 'Bearer ' + getDeviceToken() } });
    if (res.status === 401 || res.status === 403) { clearAuth(); return null; }
    if (!res.ok) return null;
    return (await res.json()).decided || [];
  } catch { return null; }
}

function renderDecidedAnchors() {
  anchorDecidedView = true;
  const panel = document.getElementById('panel-content-review');
  if (!panel) return;
  panel.innerHTML = reviewModeSelectorHtml() + `<div class="panel-card"><div class="panel-card-title">Loading...</div></div>`;
  wireReviewModeSelector(panel);
  fetchDecidedAnchors().then(list => {
    if (!anchorDecidedView) return;
    const rows = (list||[]).map(d => {
      const isReject = d.status === 'rejected';
      return `<div style="border-bottom:1px solid #1e2530;padding:0.5rem 0">
        <div style="display:flex;gap:0.5rem;align-items:center;margin-bottom:0.25rem">
          <span style="background:${isReject?'#ef4444':'#22c55e'};color:#0a0e14;padding:0.15rem 0.5rem;border-radius:4px;font-size:0.72rem;font-weight:bold">${esc(String(d.status||'').toUpperCase())}</span>
          <span style="color:#c8d0dc;font-size:0.85rem">${esc(d.post_id||'?')}</span>
        </div>
        ${d.reject_reason ? `<div style="color:#c8d0dc;font-size:0.85rem;white-space:pre-wrap">${esc(d.reject_reason)}</div>` : ''}
        <div style="color:#666;font-size:0.7rem;margin-top:0.2rem">${esc(d.decided_at||'')}</div>
      </div>`;
    }).join('');
    panel.innerHTML = reviewModeSelectorHtml() + `<div class="panel-card">
      <div class="panel-card-title">Recent rejections</div>
      ${rows || '<div style="color:#888;font-size:0.9rem">No decisions yet.</div>'}
      <button id="anchor-back-btn" style="margin-top:0.75rem;background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Back to review</button>
    </div>`;
    wireReviewModeSelector(panel);
    document.getElementById('anchor-back-btn')?.addEventListener('click', () => { anchorDecidedView = false; renderAnchorReview(); });
  });
}

async function onAnchorAction(action) {
  if (!currentAnchorItem) return;
  if (action === 'skip') { currentAnchorItem = null; anchorRejectMode = false; renderAnchorReview(); return; }
  if (action === 'reject' && !anchorRejectMode) {
    anchorRejectMode = true;
    const card = document.querySelector('#panel-content-review .panel-card:last-child');
    if (card && !document.getElementById('anchor-reject-reason')) {
      const div = document.createElement('div');
      div.style.marginTop = '0.75rem';
      div.innerHTML = `<label style="display:block;color:#888;font-size:0.85rem;margin-bottom:0.25rem">Why reject?</label>
        <textarea id="anchor-reject-reason" placeholder="Wrong tone..." style="width:100%;height:80px;background:#0a0e14;color:#c8d0dc;border:1px solid #1e2530;border-radius:4px;padding:0.5rem;font-size:0.85rem"></textarea>
        <button id="anchor-submit-reject" style="margin-top:0.5rem;background:#ef4444;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Submit Reject</button>`;
      card.appendChild(div);
      document.getElementById('anchor-submit-reject')?.addEventListener('click', () => onAnchorAction('submit-reject'));
      document.getElementById('anchor-reject-reason')?.focus();
    }
    return;
  }
  let rejectReason = null;
  if (action === 'submit-reject') {
    rejectReason = (document.getElementById('anchor-reject-reason')?.value || '').trim() || null;
    action = 'reject';
  }
  const result = await submitAnchorDecision(currentAnchorItem.candidate_id, action, rejectReason);
  if (result?.success) {
    if (result.xp_breakdown) renderXpToast(result.xp_awarded, result.xp_breakdown, result.idempotent);
    currentAnchorItem = null; anchorRejectMode = false; renderAnchorReview();
  }
}

// --- X POSTS ---
// Today a post goes out when Chris presses Post in X. item.publish_mode exists so
// an automatic mode can replace the Open X step later without changing this flow.
let xQueue = null;
let xLoading = false;
let xError = false;
let xIndex = 0;
let xOpenedId = null;
let xBusy = false;
let xRenderedKey = null;
const xAllowed = new Set(); // posts the compliance check left to Chris, which he allowed on this phone

function xIntentUrl(text) {
  return 'https://x.com/intent/tweet?text=' + encodeURIComponent(text);
}

async function loadXQueue() {
  xLoading = true; xError = false;
  try {
    const res = await fetch(`${API_BASE}/api/station/x-review/queue`, { headers: { 'Authorization': 'Bearer ' + getDeviceToken() } });
    if (res.status === 401 || res.status === 403) { xLoading = false; xError = true; clearAuth(); return; }
    if (!res.ok) throw new Error('queue ' + res.status);
    xQueue = (await res.json()).items || [];
    xIndex = 0; xOpenedId = null;
  } catch { xError = true; }
  xLoading = false;
  if (reviewTab === 'x') renderXReview();
}

async function submitXDecision(item, decision) {
  xBusy = true; renderXReview();
  try {
    const res = await fetch(`${API_BASE}/api/station/x-review/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify({ review_id: item.review_id, decision }),
    });
    if (res.status === 401 || res.status === 403) { xBusy = false; clearAuth(); return; }
    if (!res.ok && res.status !== 404 && res.status !== 409) { alert('Could not save that: ' + res.status); xBusy = false; xRenderedKey = null; renderXReview(); return; }
    xQueue = xQueue.filter(p => p.review_id !== item.review_id);
    xOpenedId = null;
    if (xIndex >= xQueue.length) xIndex = 0;
    if (res.status === 404 || res.status === 409) alert('That post was already handled.');
  } catch { alert('Network error. Nothing was saved, so try again.'); }
  xBusy = false; xRenderedKey = null; renderXReview();
}

function renderXReview() {
  const panel = document.getElementById('panel-content-review');
  if (!panel) return;
  if (xQueue === null && !xLoading && !xError) loadXQueue();
  const item = xQueue && xQueue.length ? xQueue[xIndex % xQueue.length] : null;
  const key = [xLoading, xError, xQueue ? xQueue.length : 'none', item ? item.review_id : '', xOpenedId, xBusy, item && xAllowed.has(item.review_id)].join('|');
  if (key === xRenderedKey) return;
  xRenderedKey = key;
  const refreshBtn = '<button data-x-action="refresh" class="x-btn" style="background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer">Refresh</button>';
  let body;
  if (xLoading) body = '<div class="panel-card"><div class="panel-card-title">Loading X posts...</div></div>';
  else if (xError) body = `<div class="panel-card"><div class="panel-card-title">Could not load X posts</div>${refreshBtn}</div>`;
  else if (!item) body = `<div class="panel-card"><div class="panel-card-title">No X posts waiting</div>${refreshBtn}</div>`;
  else {
    const opened = xOpenedId === item.review_id;
    const dis = xBusy ? 'disabled' : '';
    const big = 'flex:1;border:none;padding:0.85rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer;font-size:1rem;text-align:center;text-decoration:none;display:block';
    // Posting is offered only when the compliance check passed, or left it to Chris and he allowed it.
    const cleared = mayPublish(item.compliance, xAllowed.has(item.review_id));
    const askAllow = !cleared && item.compliance && item.compliance.result === 'ask';
    const actions = !cleared ? `
      ${askAllow ? `<button data-x-action="allow" class="x-btn" ${dis} style="${big};background:#d4a853;color:#0a0e14;margin-bottom:0.6rem">Allow it (your call)</button>` : ''}
      <div style="display:flex;gap:0.5rem">
        <button data-x-action="decline" class="x-btn" ${dis} style="${big};background:#ef4444;color:#0a0e14">Decline</button>
        ${xQueue.length > 1 ? `<button data-x-action="next" class="x-btn" ${dis} style="${big};background:#444;color:#c8d0dc">Next</button>` : ''}
      </div>` : opened ? `
      <div style="text-align:center;color:#1a1206;font-weight:bold;margin-bottom:0.6rem">Did it go out on X?</div>
      <div style="display:flex;gap:0.5rem">
        <button data-x-action="posted" class="x-btn" ${dis} style="${big};background:#22c55e;color:#0a0e14">Yes, it's posted</button>
        <button data-x-action="not-yet" class="x-btn" ${dis} style="${big};background:#444;color:#c8d0dc">Not yet</button>
      </div>` : `
      <a id="x-open-link" href="${esc(xIntentUrl(item.content))}" target="_blank" rel="noopener" style="${big};background:#d4a853;color:#0a0e14">Open X to post</a>
      <div style="display:flex;gap:0.5rem;margin-top:0.6rem">
        <button data-x-action="decline" class="x-btn" ${dis} style="${big};background:#ef4444;color:#0a0e14">Decline</button>
        ${xQueue.length > 1 ? `<button data-x-action="next" class="x-btn" ${dis} style="${big};background:#444;color:#c8d0dc">Next</button>` : ''}
      </div>`;
    body = `
      <div class="panel-card">
        <div class="panel-card-title">X post ${(xIndex % xQueue.length) + 1} of ${xQueue.length}</div>
        <div style="font-size:0.85rem;color:#888;margin-bottom:0.5rem">${esc(item.post_id)} | ${item.content.length}/280 characters</div>
        <div style="background:#0a0e14;padding:0.75rem;border-radius:6px;font-size:0.95rem;color:#e6edf3;white-space:pre-wrap;word-break:break-word">${esc(item.content)}</div>
      </div>
      <div class="panel-card">${actions}</div>`;
  }
  panel.innerHTML = reviewModeSelectorHtml() + body;
  wireReviewModeSelector(panel);
  if (item) panel.querySelector('.panel-card')?.append(gateBox(item.compliance, xAllowed.has(item.review_id)));
  document.getElementById('x-open-link')?.addEventListener('click', () => {
    const id = item.review_id;
    setTimeout(() => { xOpenedId = id; renderXReview(); }, 250);
  });
  panel.querySelectorAll('.x-btn').forEach(btn => btn.addEventListener('click', () => onXAction(btn.dataset.xAction, item)));
}

function onXAction(action, item) {
  if (action === 'refresh') { xQueue = null; xError = false; xRenderedKey = null; renderXReview(); return; }
  if (!item || xBusy) return;
  if (action === 'allow') {
    if (confirm('The compliance check left this post to you. Allow it?')) { xAllowed.add(item.review_id); xRenderedKey = null; renderXReview(); }
    return;
  }
  if (action === 'next') { xIndex = (xIndex + 1) % xQueue.length; xOpenedId = null; renderXReview(); return; }
  if (action === 'not-yet') { xOpenedId = null; renderXReview(); return; }
  if (action === 'decline' && !confirm('Decline this post? It will not be offered again.')) return;
  submitXDecision(item, action === 'decline' ? 'declined' : 'posted');
}

// --- X TRACKER ---
// Every value from the server goes in through textContent, never innerHTML.
let xTracker = null;
let xTrackerLoading = false;
let xTrackerError = false;
let xTrackerOnlyNoLink = false;
const xTrackerLinkMsg = {};
const xTrackerSaving = {};

function xAgo(when) {
  const t = Date.parse(when);
  if (!when || isNaN(t)) return 'checked at an unknown time';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'checked just now';
  if (m < 60) return `checked ${m} min ago`;
  if (m < 1440) return `checked ${Math.round(m / 60)} h ago`;
  return `checked ${Math.round(m / 1440)} d ago`;
}

function xTrackerAuthHeaders(json) {
  const h = { 'Authorization': 'Bearer ' + getDeviceToken() };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function loadXTracker() {
  xTrackerLoading = true; xTrackerError = false;
  try {
    const res = await fetch(`${API_BASE}/api/station/x-review/tracker`, { headers: xTrackerAuthHeaders(false) });
    if (res.status === 401 || res.status === 403) { xTrackerLoading = false; xTrackerError = true; clearAuth(); return; }
    if (!res.ok) throw new Error('tracker ' + res.status);
    xTracker = await res.json();
  } catch { xTrackerError = true; }
  xTrackerLoading = false;
  if (reviewTab === 'tracker') renderXTracker();
}

async function saveXTrackerLink(post, url) {
  const id = post.review_id;
  xTrackerSaving[id] = true; xTrackerLinkMsg[id] = '';
  renderXTracker();
  try {
    const res = await fetch(`${API_BASE}/api/station/x-review/link`, {
      method: 'POST', headers: xTrackerAuthHeaders(true),
      body: JSON.stringify({ review_id: id, url }),
    });
    if (res.status === 401 || res.status === 403) { xTrackerSaving[id] = false; clearAuth(); return; }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const why = data && (data.error || data.detail || data.message);
      xTrackerLinkMsg[id] = typeof why === 'string' && why ? why : 'That link was not accepted. Paste the x.com or twitter.com link to your post.';
    } else {
      const saved = data && data.post_url;
      const hadLink = typeof post.post_url === 'string' && post.post_url.trim();
      post.post_url = typeof saved === 'string' && saved ? saved : url;
      if (!hadLink && xTracker && typeof xTracker.needs_link_count === 'number' && xTracker.needs_link_count > 0) xTracker.needs_link_count -= 1;
      xTrackerLinkMsg[id] = 'Link saved.';
    }
  } catch { xTrackerLinkMsg[id] = 'Network error. Nothing was saved, so try again.'; }
  xTrackerSaving[id] = false;
  renderXTracker();
}

function xEl(tag, text, style) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (style) e.style.cssText = style;
  return e;
}

function xCard(title) {
  const c = xEl('div'); c.className = 'panel-card';
  if (title) { const t = xEl('div', title); t.className = 'panel-card-title'; c.appendChild(t); }
  return c;
}

function xRefreshBtn() {
  const b = xEl('button', 'Refresh', 'background:#22d3ee;color:#0a0e14;border:none;padding:0.6rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer');
  b.addEventListener('click', () => { xTracker = null; xTrackerError = false; renderXTracker(); });
  return b;
}

function xSalesCard(sales) {
  const c = xCard('Gumroad sales');
  const count = sales && sales.count != null ? Number(sales.count) : NaN;
  if (!sales || !isFinite(count)) { c.appendChild(xEl('div', 'Sales unknown', 'color:#888')); return c; }
  const total = typeof sales.total === 'number' ? '$' + sales.total.toFixed(2) : 'unknown';
  [['Sales', String(count)], ['Total', total]].forEach(([l, v]) => {
    const r = xEl('div'); r.className = 'stat-row';
    const a = xEl('span', l); a.className = 'stat-label';
    const b = xEl('span', v); b.className = 'stat-value';
    r.append(a, b); c.appendChild(r);
  });
  const recent = Array.isArray(sales.recent) ? sales.recent.slice(0, 5) : [];
  recent.forEach(sl => {
    const name = sl.product || 'Sale';
    const amt = typeof sl.amount === 'number' ? '$' + sl.amount.toFixed(2) : '';
    const d = sl.date && !isNaN(Date.parse(sl.date)) ? new Date(sl.date).toLocaleDateString() : '';
    c.appendChild(xEl('div', [name, amt, d].filter(Boolean).join(' | '), 'font-size:0.85rem;color:#c8d0dc;margin-top:0.35rem;word-break:break-word'));
  });
  if (sales.saved_at) c.appendChild(xEl('div', 'Sales ' + xAgo(sales.saved_at), 'font-size:0.8rem;color:#888;margin-top:0.4rem'));
  return c;
}

function xMetricLine(label, value, when) {
  const known = value !== null && value !== undefined;
  return xEl('div', known ? `${label}: ${value} (${xAgo(when)})` : `${label}: not checked yet`, 'font-size:0.85rem;color:' + (known ? '#e6edf3' : '#888') + ';margin-top:0.25rem');
}

const xTrackerMarking = {};

// Coming back from the X app can lose the "Did it go out?" question, so the tracker offers the same step.
async function markXTrackerPosted(post) {
  const id = post.review_id;
  if (xTrackerMarking[id] || !confirm('Mark this as posted on X? This cannot be undone.')) return;
  xTrackerMarking[id] = true; delete xTrackerLinkMsg[id]; renderXTracker();
  try {
    const res = await fetch(`${API_BASE}/api/station/x-review/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getDeviceToken() },
      body: JSON.stringify({ review_id: id, decision: 'posted' }),
    });
    if (res.status === 401 || res.status === 403) { xTrackerMarking[id] = false; clearAuth(); return; }
    if (res.ok) {
      post.status = 'posted';
      if (typeof xTracker.needs_link_count === 'number' && !post.post_url) xTracker.needs_link_count += 1;
    } else if (res.status === 404 || res.status === 409) {
      xTracker = null;  // already handled somewhere else, so show what is true now
    } else {
      xTrackerLinkMsg[id] = 'Could not save that. Try again.';
    }
  } catch { xTrackerLinkMsg[id] = 'Network error. Nothing was saved, so try again.'; }
  xTrackerMarking[id] = false;
  renderXTracker();
}

function xPostCard(post) {
  const c = xCard('X post');
  const text = String(post.content_preview || '');
  c.appendChild(xEl('div', text, 'background:#0a0e14;padding:0.6rem;border-radius:6px;font-size:0.9rem;color:#e6edf3;white-space:pre-wrap;word-break:break-word'));
  c.appendChild(xEl('div', 'Status: ' + (post.status || 'unknown'), 'font-size:0.85rem;color:#888;margin-top:0.4rem'));
  const link = typeof post.post_url === 'string' ? post.post_url : '';
  if (link) {
    const safe = /^https:\/\/(www\.)?(x|twitter)\.com\//i.test(link);
    if (safe) {
      const a = xEl('a', link, 'display:block;margin-top:0.4rem;font-size:0.85rem;color:#22d3ee;word-break:break-all');
      a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
      c.appendChild(a);
    } else c.appendChild(xEl('div', link, 'margin-top:0.4rem;font-size:0.85rem;color:#888;word-break:break-all'));
  }
  c.appendChild(xMetricLine('Likes', post.likes ?? null, post.metrics_checked_at));
  c.appendChild(xMetricLine('Views', post.views ?? null, post.metrics_checked_at));
  if (String(post.status).toLowerCase() === 'posted') {
    const id = post.review_id;
    const row = xEl('div', null, 'display:flex;gap:0.5rem;margin-top:0.6rem');
    const input = xEl('input'); input.type = 'url'; input.placeholder = 'Paste the link to this post'; input.value = link; input.maxLength = 300;
    input.style.cssText = 'flex:1;min-width:0;background:#0a0e14;color:#e6edf3;border:1px solid #1e2530;border-radius:6px;padding:0.5rem';
    const btn = xEl('button', xTrackerSaving[id] ? 'Saving...' : 'Save link', 'background:#d4a853;color:#0a0e14;border:none;padding:0.5rem 0.9rem;border-radius:6px;font-weight:bold;cursor:pointer');
    btn.disabled = !!xTrackerSaving[id];
    btn.addEventListener('click', () => { const v = input.value.trim(); if (v) saveXTrackerLink(post, v); });
    row.append(input, btn); c.appendChild(row);
    if (xTrackerLinkMsg[id]) c.appendChild(xEl('div', xTrackerLinkMsg[id], 'margin-top:0.4rem;font-size:0.85rem;color:' + (xTrackerLinkMsg[id] === 'Link saved.' ? '#22c55e' : '#ef4444')));
  } else if (String(post.status).toLowerCase() === 'pending') {
    const id = post.review_id;
    const btn = xEl('button', xTrackerMarking[id] ? 'Saving...' : 'I posted this', 'display:block;width:100%;box-sizing:border-box;min-height:44px;margin-top:0.6rem;background:#22c55e;color:#0a0e14;border:none;padding:0.5rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer');
    btn.disabled = !!xTrackerMarking[id];
    btn.addEventListener('click', () => markXTrackerPosted(post));
    c.appendChild(btn);
    if (xTrackerLinkMsg[id]) c.appendChild(xEl('div', xTrackerLinkMsg[id], 'margin-top:0.4rem;font-size:0.85rem;color:#ef4444'));
  }
  return c;
}

function renderXTracker() {
  const panel = document.getElementById('panel-content-review');
  if (!panel) return;
  if (xTracker === null && !xTrackerLoading && !xTrackerError) loadXTracker();
  // do not wipe a link box Chris is typing in
  const ae = document.activeElement;
  if (panel.contains(ae) && ae.tagName === 'INPUT' && !Object.values(xTrackerSaving).some(Boolean)) return;
  panel.innerHTML = reviewModeSelectorHtml();
  wireReviewModeSelector(panel);
  if (xTrackerLoading) { panel.appendChild(xCard('Loading X tracker...')); return; }
  if (xTrackerError || !xTracker) {
    const c = xCard('Could not load the X tracker'); c.appendChild(xRefreshBtn()); panel.appendChild(c); return;
  }
  panel.appendChild(xSalesCard(xTracker.sales));
  const n = xTracker.needs_link_count;
  const known = typeof n === 'number' && isFinite(n);
  const nb = xEl('button', 'Needs a link: ' + (known ? n : 'unknown'),
    'display:block;width:100%;box-sizing:border-box;min-height:44px;margin:0 0 0.75rem;padding:0.5rem 1rem;border-radius:6px;font-weight:bold;cursor:pointer;' +
    (xTrackerOnlyNoLink ? 'background:#d4a853;color:#0a0e14;border:2px solid #d4a853' : 'background:#0a0e14;color:#d4a853;border:2px solid #d4a853'));
  nb.setAttribute('aria-pressed', xTrackerOnlyNoLink ? 'true' : 'false');
  nb.addEventListener('click', () => { xTrackerOnlyNoLink = !xTrackerOnlyNoLink; renderXTracker(); });
  panel.appendChild(nb);
  const allPosts = Array.isArray(xTracker.posts) ? xTracker.posts : [];
  const posts = xTrackerOnlyNoLink
    ? allPosts.filter(p => String(p.status).toLowerCase() === 'posted' && !(typeof p.post_url === 'string' && p.post_url.trim()))
    : allPosts;
  if (!posts.length) panel.appendChild(xCard(xTrackerOnlyNoLink ? 'Every posted item has a link' : 'No X posts yet'));
  posts.forEach(p => panel.appendChild(xPostCard(p)));
  const r = xCard(); r.appendChild(xRefreshBtn()); panel.appendChild(r);
}

// --- MISSIONS ---
// The Missions tab is drawn by cas-missions.js. The content queue numbers below stay on the More > Log screen.
function renderMissions() {
  showMissions();
}

function contentQueueHtml() {
  const q = apiData?.health?.queue || {};
  const bs = q.by_status || {};
  const parked = apiData?.health?.parked || [];
  const live = apiData?.health?.live_posts || [];
  return `
    <div class="panel-card">
      <div class="panel-card-title">Content Queue</div>
      <div class="stat-row"><span class="stat-label">Total</span><span class="stat-value">${esc(q.total||0)}</span></div>
      <div class="stat-row"><span class="stat-label">Posted</span><span class="stat-value" style="color:var(--accent-green)">${esc(bs.posted||0)}</span></div>
      <div class="stat-row"><span class="stat-label">Approved</span><span class="stat-value" style="color:var(--accent-cyan)">${esc(bs.approved||0)}</span></div>
      <div class="stat-row"><span class="stat-label">Pending</span><span class="stat-value" style="color:var(--accent-yellow)">${esc(bs.pending||0)}</span></div>
      <div class="stat-row"><span class="stat-label">Declined</span><span class="stat-value">${esc(bs.declined||0)}</span></div>
    </div>
    ${parked.length ? `<div class="panel-card"><div class="panel-card-title">Parked Posts (${parked.length})</div>${parked.map(p=>`<div class="stat-row"><span class="stat-label">${esc(p.id)}</span><span class="stat-value">${esc(p.platform)}</span></div>`).join('')}</div>` : ''}
    ${live.length ? `<div class="panel-card"><div class="panel-card-title">Live Posts (${live.length})</div>${live.map(p=>`<div class="stat-row"><span class="stat-label">${esc(p.id)} ${p.age_hours!=null?p.age_hours+'h':''}</span><span class="stat-value" style="color:${p.harvested?'var(--accent-green)':'var(--accent-yellow)'}">${p.harvested?'harvested':'no metrics'}</span></div>`).join('')}</div>` : ''}`;
}

// --- AGENTS ---
function renderAgents() {
  const panel = document.getElementById('panel-agents');
  if (!panel) return;
  const svcs = apiData?.health?.services || {};
  panel.innerHTML = `
    <div class="panel-card">
      <div class="panel-card-title">NSSM Services</div>
      ${Object.entries(svcs).map(([name,s])=>`<div class="service-row">
        <span><span class="svc-dot ${esc(s.status)}"></span>${esc(name)}</span>
        <span class="stat-value" style="color:${s.status==='alive'?'var(--accent-green)':'var(--accent-red)'}">
          ${s.age_s!=null?esc(Math.round(Number(s.age_s)/60))+'m ago':'?'}
        </span>
      </div>`).join('')}
    </div>
    <div class="panel-card">
      <div class="panel-card-title">Engagement</div>
      <div class="stat-row">
        <span class="stat-label">Status</span>
        <span class="stat-value" style="color:${apiData?.health?.engagement?.status==='never_run'?'var(--accent-red)':'var(--accent-green)'}">
          ${esc(apiData?.health?.engagement?.status||'unknown')}
        </span>
      </div>
    </div>
    ${gitOpsCardHtml()}`;
}

function gitOpsCardHtml() {
  const go = apiData?.health?.git_ops;
  if (!go) return '';
  const lr = go.last_result;
  const lrStatus = lr ? lr.status : 'none';
  const lrColor = lrStatus==='success'?'var(--accent-green)':lrStatus==='failed'?'var(--accent-red)':'var(--accent-yellow,#d4a853)';
  return `<div class="panel-card">
    <div class="panel-card-title">Git-Ops Bot</div>
    <div class="stat-row"><span class="stat-label">Queue</span><span class="stat-value" style="color:${go.queue_depth>0?'var(--accent-yellow,#d4a853)':'var(--accent-green)'}">${esc(go.queue_depth)} pending</span></div>
    <div class="stat-row"><span class="stat-label">Processed</span><span class="stat-value">${esc(go.total_processed)}</span></div>
    <div class="stat-row"><span class="stat-label">Errors (24h)</span><span class="stat-value" style="color:${go.errors_24h>0?'var(--accent-red)':'var(--accent-green)'}">${esc(go.errors_24h)}</span></div>
    ${lr ? `<div class="stat-row"><span class="stat-label">Last${lr.action?' ('+esc(lr.action)+')':''}</span><span class="stat-value" style="color:${lrColor}">${esc(lrStatus)}${lr.timestamp?' '+esc(String(lr.timestamp).slice(11,16)):''}</span></div>` : ''}
  </div>`;
}

// --- API KEYS (names and ages only; values never leave the PC) ---
const KEY_STATUS = {
  ok:          { text: 'OK',          color: 'var(--accent-green)' },
  rotate_soon: { text: 'Rotate soon', color: 'var(--accent-gold)' },
  overdue:     { text: 'Overdue',     color: 'var(--accent-red)' },
  unknown:     { text: 'No record',   color: 'var(--text-secondary)' },
};
function renderKeysCard(keys) {
  if (!Array.isArray(keys) || keys.length === 0) return '';
  const rows = keys.map(k => {
    const st = KEY_STATUS[k?.status] || KEY_STATUS.unknown;
    const age = Number.isInteger(k?.age_days)
      ? (k.age_days === 0 ? 'today' : k.age_days === 1 ? '1 day ago' : k.age_days + ' days ago')
      : 'not rotated with the helper';
    return `<div class="stat-row"><span class="stat-label">${esc(k?.label || k?.name || '?')}</span>`
      + `<span class="stat-value" style="color:${st.color}">${esc(st.text)} · ${esc(age)}</span></div>`;
  }).join('');
  return `
    <div class="panel-card" id="keys-card">
      <div class="panel-card-title">API Keys</div>
      ${rows}
      <div class="stat-row"><span class="stat-label" style="white-space:normal">Rotate every 90 days with "Rotate a key" on the PC. Only names and dates are sent here.</span></div>
    </div>`;
}

// --- LOG ---
// The master mission log: what happened, when and who, with no message text. Railway's check comes first.
function missionLogCardHtml() {
  const state = missionLogStatus();
  const rows = missionLogRecent().map(e => `<div class="stat-row"><span class="stat-label">${esc(new Date(e.utc).toLocaleString())} · ${esc(e.event)}</span><span class="stat-value">${esc(e.actor)} · ${esc(e.outcome || '')}</span></div>`).join('');
  return `<div class="panel-card"><div class="panel-card-title">Mission Log</div>
    <div class="flag-item ${state.bad ? 'flag-error' : 'flag-ok'}">${esc(state.text)}</div>${rows}</div>`;
}

function renderLog() {
  const panel = document.getElementById('panel-log');
  if (!panel) return;
  const flags = apiData?.health?.flags || [];
  panel.innerHTML = `
    <div class="panel-card">
      <div class="panel-card-title">System Flags</div>
      ${flags.map(f=>{
        const cls = f.includes('healthy')||f.includes('No flags')?'flag-ok':f.includes('stale')||f.includes('down')||f.includes('offline')||f.includes('overdue')?'flag-error':'flag-warn';
        return `<div class="flag-item ${cls}">${esc(f)}</div>`;
      }).join('')}
    </div>
    ${missionLogCardHtml()}
    ${renderKeysCard(apiData?.keys)}
    ${contentQueueHtml()}
    <div class="panel-card">
      <div class="panel-card-title">Generation Rate</div>
      <div class="stat-row"><span class="stat-label">Last 24h</span><span class="stat-value">${esc(apiData?.health?.generation?.last_24h||0)}</span></div>
      <div class="stat-row"><span class="stat-label">Last 7 days</span><span class="stat-value">${esc(apiData?.health?.generation?.last_7d||0)}</span></div>
    </div>
    <div class="panel-card">
      <div class="panel-card-title">Last Refresh</div>
      <div class="stat-row"><span class="stat-label">Timestamp</span><span class="stat-value">${esc(apiData?.timestamp||'?')}</span></div>
    </div>`;
}

// --- SETTINGS ---
function renderSettings() {
  const panel = document.getElementById('panel-settings');
  if (!panel) return;
  const preferences = document.getElementById('cas-preferences');
  preferences?.remove();
  panel.innerHTML = `
    <div class="panel-card">
      <div class="panel-card-title">Station Settings</div>
      <div class="stat-row"><span class="stat-label">Auto-refresh</span><span class="stat-value">${REFRESH_INTERVAL_MS/1000}s</span></div>
      <div class="stat-row"><span class="stat-label">API endpoint</span><span class="stat-value">/api/station/status</span></div>
      <div class="stat-row"><span class="stat-label">Device</span><span class="stat-value">${esc(getDeviceId().slice(0,8)||'?')}</span></div>
      <div class="stat-row"><span class="stat-label">Build</span><span class="stat-value" id="build-value">${CHECKING}</span></div>
    </div>
    ${appearanceCardHtml()}
    <div class="panel-card" style="cursor:pointer" id="reload-card">
      <div class="panel-card-title" style="color:var(--accent-cyan);text-align:center">Force Refresh</div>
    </div>
    <div class="panel-card" id="reset-view-btn" style="cursor:pointer">
      <div class="panel-card-title" style="color:var(--accent-gold);text-align:center">Reset Map View</div>
    </div>
    <div class="panel-card" id="unpair-btn" style="cursor:pointer">
      <div class="panel-card-title" style="color:var(--accent-red,#ef4444);text-align:center">Unpair Device</div>
    </div>`;
  if (preferences) { preferences.hidden = false; panel.prepend(preferences); }
  currentBuild(navigator, typeof caches !== 'undefined' ? caches : null).then(name => { const v = document.getElementById('build-value'); if (v) v.textContent = name || UNKNOWN; });
  renderScenesSettings(panel);
  renderThemeSettingsSafe(panel, deskProgress);
  const goArrange = () => { startArrange(); switchTab('desk'); };
  const arrangeRow = document.getElementById('arrange-btn');
  arrangeRow?.addEventListener('click', goArrange);
  document.getElementById('reload-card')?.addEventListener('click', () => location.reload());
  document.getElementById('reset-view-btn')?.addEventListener('click', () => { resetView(); switchTab('station'); });
  document.getElementById('unpair-btn')?.addEventListener('click', () => {
    if (confirm('Unpair this device? You will need a new pairing code.')) clearAuth({ userRequested: true });
  });
}

// ---------------------------------------------------------------------------
// ROOM OVERLAY
// ---------------------------------------------------------------------------
function onRoomTap(room) { showRoomOverlay(room); }

function showRoomOverlay(room) {
  const overlay = document.getElementById('room-overlay');
  if (!overlay) return;
  const colors = ROOM_COLORS[room.id];
  const roomState = apiData?.rooms?.[String(room.id)] || {};
  const prog = roomState.progression || 'blueprint';
  const op = roomState.operational || 'offline';
  const progDef = PROGRESSION_STATES[prog];
  const opDef = OP_STATUSES[op];
  overlay.innerHTML = `
    <div class="room-overlay-header">
      <span class="room-overlay-title" style="color:${colors.accent}">${room.id}. ${room.name}</span>
      <div class="room-close-btn" id="close-room">X</div>
    </div>
    <div class="room-status-bar">
      <span class="status-badge progression-badge">${esc(progDef?.label||prog)}</span>
      <span class="status-badge" style="background:${hexAlpha(opDef?.color||'#888',0.15)};color:${opDef?.color||'#888'}">${esc(opDef?.label||op)}</span>
    </div>
    <div class="room-desc">${room.desc}${roomState.detail?' - '+esc(roomState.detail):''}</div>
    <div class="equip-section-title">${room.type==='production'?'7-Stage Loop Equipment':'Equipment'}</div>
    ${room.equipment.map(eq => {
      const tierColor = eq.tier ? (TIER_COLORS[eq.tier]||'#444') : null;
      const statusColor = getEquipStatusColor(eq.status);
      return `<div class="equip-card">
        ${eq.stage!=null?`<div class="equip-stage">${eq.stage}</div>`:''}
        <div class="equip-info"><div class="equip-name">${eq.name}</div><div class="equip-sub">${eq.sub}</div></div>
        <span class="equip-status" style="color:${statusColor}">${esc(String(eq.status||'').toUpperCase())}</span>
        ${eq.tier?`<span class="equip-tier" style="border-color:${tierColor};color:${tierColor}">${eq.tier}</span>`:''}
      </div>`;
    }).join('')}`;
  overlay.classList.add('visible');
  document.getElementById('close-room')?.addEventListener('click', () => overlay.classList.remove('visible'));
}

function getEquipStatusColor(status) {
  return { active:'#22c55e', online:'#22c55e', scanning:'#22c55e', idle:'#6b7a8d',
           standby:'#6b7a8d', manual:'#eab308', manual_ops:'#eab308', offline:'#ef4444',
           future:'#333' }[status] || '#6b7a8d';
}

function hexAlpha(hex, a) {
  if (!hex || hex[0]!=='#') return `rgba(128,128,128,${a})`;
  return hexToRgba(hex, a);
}

// ---------------------------------------------------------------------------
// ESCAPE HELPER
// ---------------------------------------------------------------------------
function esc(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
