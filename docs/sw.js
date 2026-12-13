/* Service worker do Meu orçamento.
   Guarda o app no aparelho para abrir sem internet e baixa a versão nova quando ela é publicada.
   O build.mjs preenche a versão e a lista de arquivos e grava o resultado em docs/sw.js. */
const VERSAO = 'fd1c468a6dce';
const CACHE = 'meu-orcamento-' + VERSAO;
const ARQUIVOS = ["manifest.webmanifest","icones/apple-touch-icon.png","icones/atalho-entrada.png","icones/atalho-gasto.png","icones/atalho-poupi.png","icones/favicon-48.png","icones/icone-192.png","icones/icone-512.png","icones/icone-maskable-512.png"];
const ESCOPO = self.registration.scope;

// ?v= faz o CDN do GitHub Pages entregar o arquivo desta versão, e não uma cópia antiga
async function baixa(caminho) {
  const r = await fetch(new URL(caminho + '?v=' + VERSAO, ESCOPO), { cache: 'no-store' });
  if (!r.ok) throw new Error(caminho + ': ' + r.status);
  return r;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const texto = await (await baixa('index.html')).text();
    // se o site ainda está publicando, a página pode vir velha: aí a instalação falha e o navegador tenta de novo depois
    if (!texto.includes(VERSAO)) throw new Error('A página ainda não é a versão ' + VERSAO);
    const c = await caches.open(CACHE);
    await c.put(ESCOPO, new Response(texto, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
    for (const caminho of ARQUIVOS) await c.put(new URL(caminho, ESCOPO).href, await baixa(caminho));
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('meu-orcamento-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// o app pede para trocar de versão quando a pessoa toca em "Atualizar"
self.addEventListener('message', e => { if (e.data === 'atualizar') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || !r.url.startsWith(ESCOPO)) return;
  const caminho = r.url.slice(ESCOPO.length).split(/[?#]/)[0];
  let chave = null;
  if (r.mode === 'navigate') { if (caminho === '' || caminho === 'index.html') chave = ESCOPO; }
  else if (ARQUIVOS.includes(caminho)) chave = new URL(caminho, ESCOPO).href;
  if (!chave) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(chave)).then(res => res || fetch(r)));
});
