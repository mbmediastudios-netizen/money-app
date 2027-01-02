// เปิดแอปจากไฟล์ในเครื่องทันที แล้วค่อยเช็กเวอร์ชันใหม่เบื้องหลัง ไม่เก็บข้อมูลเงิน
const C = 'money-app-v38', FILES = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];
const fresh = f => fetch(f, { cache: 'no-cache' });
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => Promise.all(FILES.map(async f => { const r = await fresh(f); if (!r.ok) throw new Error(f); await c.put(f, r); }))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('money-app-') && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
async function update() {
  // โหลดให้ครบทุกไฟล์ก่อนค่อยสลับ จะได้ไม่ปนกันคนละเวอร์ชัน
  const c = await caches.open(C), got = await Promise.all(FILES.map(async f => [f, await fresh(f)]));
  if (got.some(([, r]) => !r.ok)) throw new Error('offline');
  let changed = false;
  for (const [f, r] of got.slice(0, 3)) { const old = await c.match(f); if (!old || await old.text() !== await r.clone().text()) changed = true; }
  if (!changed) return 'same';
  await Promise.all(got.map(([f, r]) => c.put(f, r)));
  return 'new-version';
}
self.addEventListener('message', e => { if (e.data === 'check') e.waitUntil(update().catch(() => 'failed').then(async m => (await self.clients.matchAll()).forEach(x => x.postMessage(m)))); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const nav = e.request.mode === 'navigate';
  e.respondWith(caches.open(C).then(c => c.match(nav ? './' : u.origin + u.pathname)).then(r => r || fetch(e.request)));
});
