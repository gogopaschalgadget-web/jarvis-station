// Static shell only: no authenticated API, cross-origin or user-upload caching.
const VERSION = 'jarvis-cas-v130';
const BASE = new URL('./', self.location.href);
const PATHS = ['./', 'index.html', 'manifest.json', 'offline.html', 'js/app.js', 'js/station-work-view.js', 'js/cas-animation.js', 'js/cas-chat.js', 'js/cas-keys.js', 'js/cas-projects.js', 'js/cas-missions.js', 'js/cas-scenes.js', 'js/cas-desk.js', 'js/cas-desk-logic.js', 'js/cas-slide.js', 'js/cas-places.js', 'js/cas-blueprints.js', 'js/cas-progress.js', 'js/cas-rankup.js', 'js/cas-machines.js', 'js/cas-theme-art.js', 'js/cas-gallery.js', 'js/cas-gallery-logic.js', 'js/cas-effort.js', 'js/cas-creature.js', 'js/cas-creature-logic.js', 'js/cas-creature-name.js', 'js/cas-creature-emotes.js', 'js/cas-build.js', 'js/cas-place.js', 'js/cas-ticks.js', 'js/cas-arrange.js', 'creatures/manifest.json', 'assets/themes/forge-and-brass/ranks/rank01_founder.jpg', 'assets/themes/forge-and-brass/ranks/rank02_amateur.jpg', 'assets/themes/forge-and-brass/ranks/rank03_beginner.jpg', 'assets/themes/forge-and-brass/ranks/rank04_technician.jpg', 'assets/themes/forge-and-brass/ranks/rank05_supervisor.jpg', 'assets/themes/forge-and-brass/ranks/rank06_manager.jpg', 'assets/themes/forge-and-brass/ranks/rank07_senior-manager.jpg', 'assets/themes/forge-and-brass/ranks/rank08_general-manager.jpg', 'assets/themes/forge-and-brass/ranks/rank09_director.jpg', 'assets/themes/forge-and-brass/ranks/rank10_vice-president.jpg', 'assets/themes/forge-and-brass/ranks/rank11_executive.jpg', 'assets/themes/forge-and-brass/ranks/rank12_chair.jpg', 'js/cas-themes.js', 'js/cas-stuck.js', 'js/cas-trim.js', 'assets/themes/forge-and-brass/trim/november/black-iron-hall.jpg', 'assets/themes/forge-and-brass/trim/december/frost-on-iron.jpg', 'assets/theme/sleigh.png', 'assets/themes/forge-and-brass/trim/november/serve-roast-row.webp', 'assets/themes/forge-and-brass/trim/november/set-plate-row.webp', 'assets/themes/forge-and-brass/trim/november/pour-drink-row.webp', 'assets/themes/forge-and-brass/trim/november/glow-flame.png', 'assets/themes/forge-and-brass/trim/november/glow-lamp.png', 'js/cas-reveal.js', 'js/cas-reveal-logic.js', 'js/cas-orders.js', 'js/cas-orders-logic.js', 'js/cas-screen.js', 'js/map3d.js', 'js/map3d-status.js', 'js/cas-card.js', 'js/cas-threads.js', 'js/cas-images.js', 'js/renderer.js', 'js/fortress.js', 'js/rooms.js', 'js/room-views.js', 'js/cas-identity.js', 'js/pwa.js', 'css/station.css', 'css/cas-chat.css', 'css/cas-identity.css', 'css/storyboard.css', 'css/features.css', 'css/cas-threads.css', 'css/cas-missions.css', 'css/cas-desk.css', 'css/cas-orders.css', 'css/station-theme.css', 'assets/theme/nav.jpg', 'assets/theme/sigil.svg', 'assets/theme/bar.jpg', 'assets/theme/deck.jpg', 'assets/theme/tile.jpg', 'assets/theme/parchment.jpg', 'assets/theme/seal.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'assets/cas/current.png', 'assets/brass-frame.svg', 'assets/cas/console.jpg', 'assets/cas/work-animation.jpg', 'assets/cas/face.jpg', 'assets/cas/scene-current.jpg', 'assets/cas/scene-map.jpg', 'assets/cas/scene-standing.jpg', 'assets/cas/scene-console.jpg', 'assets/cas/map-scene.png', 'assets/fortress-map.png', 'assets/cas/identity.json'];
const SHELL = PATHS.map(path => new URL(path, BASE).href);
self.addEventListener('message', event => {   // the page asks which build this is: the Settings line shows the answer
  if (event.data === 'jarvis-version' && event.ports && event.ports[0]) event.ports[0].postMessage(VERSION);
});
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('jarvis') && name !== VERSION).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== BASE.origin || request.headers.has('authorization')) return;
  const canonical = new URL(url.pathname, url.origin).href;
  if (url.pathname.includes('/assets/themes/forge-and-brass/machines/') || url.pathname.includes('/assets/themes/forge-and-brass/rankup/') || url.pathname.includes('/assets/themes/counting-house/') || (url.pathname.includes('/creatures/') && url.pathname.endsWith('.webp'))) {
    event.respondWith(caches.open(VERSION).then(async cache => {
      const hit = await cache.match(canonical);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok && response.status === 200) event.waitUntil(cache.put(canonical, response.clone()).catch(() => {}));
      return response;
    }));
    return;
  }
  if (!SHELL.includes(canonical)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(VERSION).then(cache => cache.put(canonical, copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(canonical);
    if (cached) return cached;
    if (request.mode === 'navigate') return caches.match(new URL('offline.html', BASE).href);
    return Response.error();
  }));
});
