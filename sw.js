/* CobraYa — Service Worker
 * App shell en caché: abre al instante y SIN internet. Estrategia "stale-while-revalidate":
 * responde desde caché y actualiza en segundo plano. Las llamadas a la API de tasas NO se interceptan
 * (la app guarda su propia última tasa válida).
 *
 * IMPORTANTE: cada vez que cambies cualquier archivo de la app, sube el número de VERSION.
 */
const VERSION = 'cobraya-v1.12.0';
const SHELL = [
  './',
  'index.html',
  'ventas.html',
  'terminos.html',
  'css/ventas.css',
  'js/ventas.js',
  'js/registro.js',
  'pedido.html',
  'manifest.json',
  'css/styles.css',
  'js/util.js',
  'js/calculadora.js',
  'js/storage.js',
  'js/tasa-api.js',
  'js/caja.js',
  'js/fiados.js',
  'js/ui.js',
  'js/config.js',
  'js/auth.js',
  'js/plan.js',
  'js/datos.js',
  'js/uso.js',
  'js/comprobante.js',
  'js/extras.js',
  'js/mejoras.js',
  'js/nube.js',
  'js/guia.js',
  'js/v-pagos.js',
  'js/v-cobrar.js',
  'js/v-caja.js',
  'js/v-fiados.js',
  'js/v-negocio.js',
  'js/app.js',
  'js/pedido.js',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => (k.startsWith('tasacaja-') || k.startsWith('cobraya-')) && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API de tasas y WhatsApp: directo a la red
  if (url.pathname.endsWith('/panel.html') || url.pathname.endsWith('/js/panel.js') || url.pathname.endsWith('/css/panel.css')) return; // panel del dueño: siempre en vivo, nunca en caché

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const red = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copia = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copia)).catch(() => {});
          }
          return res;
        })
        .catch(() => null);
      if (hit) {
        e.waitUntil(red); // actualiza en segundo plano
        return hit;
      }
      return red.then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()));
    })
  );
});
