/* Decrypting service worker for a passphrase-locked static site. Version 1796567156 */
const VER = '1796567156', DB = 'site-lock';
const SCOPE = new URL(self.registration.scope).pathname;
let KEY = null, MAN = null;
const CACHE = new Map();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => { KEY = null; MAN = null; CACHE.clear(); e.waitUntil(self.clients.claim()); });

function getKey() {
  if (KEY) return Promise.resolve(KEY);
  return new Promise(res => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('k');
    r.onsuccess = () => { try { const db = r.result, q = db.transaction('k').objectStore('k').get('key'); q.onsuccess = () => { KEY = q.result || null; db.close(); res(KEY); }; q.onerror = () => res(null); } catch (e) { res(null); } };
    r.onerror = () => res(null);
  });
}
async function dec(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12) }, KEY, new Uint8Array(buf, 12));
}
async function manifest() {
  if (!MAN) MAN = JSON.parse(new TextDecoder().decode(await dec(SCOPE + 'x/m.bin?v=' + VER)));
  return MAN;
}
async function serve(req, path) {
  const m = await manifest();
  let ent = m[path];
  if (!ent && !/\.[a-z0-9]+$/i.test(path)) ent = m[path.replace(/\/?$/, '/') + 'index.html'];
  if (!ent && !/\.[a-z0-9]+$/i.test(path)) ent = m['index.html'];
  if (!ent) return new Response('Not found', { status: 404 });
  let body = CACHE.get(ent.b);
  if (!body) { body = await dec(SCOPE + 'x/' + ent.b + '.bin?v=' + VER); if (body.byteLength < 40e6) CACHE.set(ent.b, body); }
  const range = req.headers.get('range');
  if (range) {
    const mm = /bytes=(\d*)-(\d*)/.exec(range), size = body.byteLength;
    let s = mm && mm[1] ? +mm[1] : 0, e = mm && mm[2] ? +mm[2] : size - 1;
    if (mm && !mm[1] && mm[2]) { s = size - +mm[2]; e = size - 1; }
    e = Math.min(e, size - 1);
    return new Response(body.slice(s, e + 1), { status: 206, headers: { 'Content-Type': ent.t, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(e - s + 1) } });
  }
  return new Response(body, { status: 200, headers: { 'Content-Type': ent.t, 'Accept-Ranges': 'bytes', 'Content-Length': String(body.byteLength), 'Cache-Control': 'no-store' } });
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  let path = decodeURIComponent(url.pathname.slice(SCOPE.length));
  if (path === 'sw.js' || path === 'lock.json' || path.startsWith('x/')) return;
  if (path === '' || path.endsWith('/')) path += 'index.html';
  e.respondWith((async () => {
    if (!(await getKey())) return fetch(req);
    if (req.mode === 'navigate') {   // a newer build was published: update this worker and hand over to the gate, which reloads into it
      const L = await fetch(SCOPE + 'lock.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
      if (L && L.v !== VER) { try { await self.registration.update(); } catch (x) { } return fetch(req, { cache: 'no-store' }); }
    }
    try { return await serve(req, path); } catch (err) { return fetch(req); }
  })());
});
