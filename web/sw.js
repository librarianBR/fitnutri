// Aumente a versão a cada publicação para os aparelhos receberem os arquivos novos.
const CACHE = 'fitnutri-v4';
const ASSETS = [
  './', './index.html', './styles.css', './logic.js', './app.js', './charts.js', './icons.js', './db.js', './off.js', './body.js', './aviso.js',
  './taco.json', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  // "reload" evita guardar arquivos antigos que ainda estejam no cache HTTP do navegador.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
});

// A versão nova espera aqui até a pessoa tocar em Atualizar.
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

// Apaga só as versões antigas deste app: outros apps podem dividir o mesmo domínio.
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fitnutri-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const navigate = request.mode === 'navigate';
    const hit = await cache.match(request, { ignoreSearch: navigate });
    if (hit) return hit;
    return fetch(request).catch(async () => (navigate && await cache.match('./index.html')) || Response.error());
  }));
});
