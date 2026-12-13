// Testes do site instalável (docs/): manifesto, ícones, service worker, sem internet, atualização,
// instalar (Android, iPhone e computador), atalhos do ícone e o arquivo solto sem nada disso.
// Uso: node build.mjs && node testes/teste-site.cjs
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'saida');
fs.mkdirSync(OUT, { recursive: true });
const PORTA = 8765, BASE = `http://localhost:${PORTA}/meu-orcamento/`;

let falhas = 0, oks = 0;
const ok = (cond, nome, extra) => { if (cond) { oks++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); } };

// cópia do docs/ que o teste pode mudar, para simular uma versão nova publicada
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
fs.cpSync(path.join(RAIZ, 'docs'), SITE, { recursive: true });
const VERSAO = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8').match(/const VERSAO = '(\w+)'/)[1];

// servidor parecido com o GitHub Pages: site em /meu-orcamento/, cache de 10 minutos
let semRede = false;
const pedidos = [];
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const servidor = http.createServer((req, res) => {
  if (semRede) { req.socket.destroy(); return; }
  pedidos.push(req.url);
  const u = new URL(req.url, BASE);
  if (!u.pathname.startsWith('/meu-orcamento/')) { res.writeHead(404); res.end('404'); return; }
  let f = u.pathname.slice('/meu-orcamento/'.length) || 'index.html';
  const arq = path.join(SITE, f);
  if (!arq.startsWith(SITE) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404, { 'Content-Type': 'text/html' }); res.end('<h1>404</h1>'); return; }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
  res.end(fs.readFileSync(arq));
});

function pngTam(buf) { return buf.slice(1, 4).toString() === 'PNG' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null; }

async function nova(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.w || 390, height: 844 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: opts.dark ? 'dark' : 'light', userAgent: opts.ua, hasTouch: !!opts.ua });
  if (opts.standalone) await ctx.addInitScript(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = q => /display-mode:\s*standalone/.test(q) ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } } : mm(q);
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  page.on('pageerror', e => erros.push('pageerror: ' + e.message));
  return { ctx, page, erros };
}
const controlada = page => page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).then(() => true, () => false);
const visivel = (page, sel) => page.$eval(sel, e => !e.hidden && !!e.offsetParent).catch(() => false);
const semRolagem = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 0.5);
const toastTxt = page => page.waitForFunction(() => { const t = document.querySelector('#toast'); return t && !t.hidden && t.textContent; }, null, { timeout: 8000 }).then(h => h.jsonValue(), () => '');
async function aba(page, t) { await page.click(`.tabs button[data-tab="${t}"]`); await page.waitForTimeout(120); }

(async () => {
  await new Promise(r => servidor.listen(PORTA, r));
  const browser = await chromium.launch();
  try {
    console.log('\n1. Manifesto e ícones');
    {
      const m = JSON.parse(fs.readFileSync(path.join(SITE, 'manifest.webmanifest'), 'utf8'));
      ok(m.name === 'Meu orçamento' && m.short_name === 'Orçamento' && m.display === 'standalone' && m.start_url === './' && m.scope === './' && m.lang === 'pt-BR', 'manifesto com nome, tela cheia, início e escopo relativos');
      const todos = [...m.icons, ...m.shortcuts.flatMap(s => s.icons)];
      const tams = todos.map(i => { const b = fs.readFileSync(path.join(SITE, i.src)); const t = pngTam(b); return t && t[0] + 'x' + t[1] === i.sizes; });
      ok(tams.every(Boolean), 'todo ícone do manifesto existe, é PNG e tem o tamanho declarado', tams);
      ok(m.icons.some(i => i.purpose === 'maskable') && m.icons.some(i => i.sizes === '192x192') && m.icons.some(i => i.sizes === '512x512'), 'ícones 192, 512 e adaptável (maskable)');
      ok(m.shortcuts.map(s => s.url).join() === './?lancar=gasto,./?lancar=entrada,./?poupi=1', 'atalhos: lançar gasto, lançar entrada e Poupi');
      const ap = pngTam(fs.readFileSync(path.join(SITE, 'icones/apple-touch-icon.png')));
      ok(ap && ap[0] === 180, 'ícone do iPhone com 180 px');
      const sw = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8');
      const lista = JSON.parse(sw.match(/const ARQUIVOS = (\[.*\]);/)[1]);
      ok(lista.every(f => fs.existsSync(path.join(SITE, f))) && lista.includes('manifest.webmanifest'), 'o service worker guarda arquivos que existem', lista);
      const idx = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
      ok(idx.includes(`<meta name="versao-app" content="${VERSAO}">`) && idx.includes('<link rel="manifest" href="manifest.webmanifest">'), 'a página do site traz a versão e o manifesto');
      const urls = idx.match(/https?:\/\/[^"' )<>]*/g) || [];
      ok(urls.every(u => u === 'https://openfontlicense.org'), 'nenhum endereço externo na página (só a licença das fontes, num comentário)', urls);
    }

    console.log('\n2. Primeira visita pelo navegador (computador)');
    let versaoAtual = VERSAO;
    {
      const { ctx, page, erros } = await nova(browser);
      await page.goto(BASE);
      ok(await controlada(page), 'o service worker passa a cuidar da página');
      const cache = await page.evaluate(async () => { const ks = await caches.keys(); const c = await caches.open(ks[0]); return { ks, n: (await c.keys()).map(r => r.url) }; });
      ok(cache.ks.length === 1 && cache.ks[0] === 'meu-orcamento-' + VERSAO, 'um cache, com o nome da versão', cache.ks);
      ok(cache.n.length === 10 && cache.n.includes(BASE), 'a página e os 9 arquivos ficam guardados', cache.n);
      const cdp = await ctx.newCDPSession(page);
      const inst = await cdp.send('Page.getInstallabilityErrors');
      ok(inst.installabilityErrors.length === 0, 'o Chrome considera o site instalável', inst.installabilityErrors);
      const man = await cdp.send('Page.getAppManifest');
      ok(man.errors.length === 0 && man.url.endsWith('/meu-orcamento/manifest.webmanifest'), 'manifesto lido sem erros', man.errors);
      ok(await visivel(page, '#inst'), 'Início mostra o convite para instalar');
      ok(await semRolagem(page), 'sem rolagem lateral com o convite');
      await page.screenshot({ path: path.join(OUT, 'site-inicio-390.png') });
      await page.click('#inst-b');
      await page.waitForSelector('.passos');
      const passos = await page.textContent('.passos');
      ok(/Chrome/.test(passos) && /Edge/.test(passos) && /Instalar Meu orçamento/.test(passos), 'no computador, sem o pedido do navegador, explica como instalar', passos);
      await page.click('#ci-ok');
      await page.waitForTimeout(250);
      ok(await page.$eval('#ov', e => e.hidden), 'Entendi fecha as instruções');
      // o navegador avisa que dá para instalar: o botão abre o pedido de instalação dele
      await page.evaluate(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        window.__pedidos = 0;
        e.prompt = () => { window.__pedidos++; return Promise.resolve(); };
        e.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
        window.__cancelado = !window.dispatchEvent(e);
      });
      ok(await page.evaluate(() => window.__cancelado), 'o app segura o aviso automático do navegador para usar o próprio botão');
      await page.click('#inst-b');
      ok(/Instalando/.test(await toastTxt(page)), 'Instalar abre o pedido do navegador e confirma', await page.evaluate(() => window.__pedidos));
      ok(await page.evaluate(() => window.__pedidos) === 1, 'o pedido do navegador é aberto uma vez');
      await page.waitForTimeout(3000);
      await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
      ok(/App instalado/.test(await toastTxt(page)), 'avisa quando o app termina de instalar');
      // Ajustes › Aplicativo
      await aba(page, 'ajustes');
      ok(await visivel(page, '#a-app') && await visivel(page, '#a-inst-b'), 'Ajustes tem a seção Aplicativo com Instalar');
      ok((await page.textContent('#a-ver')) === 'Versão 3.3 · aberta no navegador' && (await page.textContent('#a-atu')) === 'Procurar atualização', 'mostra a versão', await page.textContent('#a-ver'));
      ok(await page.evaluate(() => [...document.querySelectorAll('#a-app small, #a-app b')].every(e => e.scrollWidth <= e.clientWidth + 1)), 'textos da seção Aplicativo sem corte');
      await page.locator('#a-app').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, 'site-ajustes-390.png') });
      await page.click('#a-atu-b');
      ok(/versão mais nova/.test(await toastTxt(page)), 'Procurar atualização sem versão nova avisa que já está na mais nova');
      // Agora não: some do Início e continua sumido depois de abrir de novo
      await aba(page, 'inicio');
      await page.click('#inst-x');
      ok(!(await visivel(page, '#inst')) && /instalar depois/.test(await toastTxt(page)), 'Agora não esconde o convite');
      await page.reload();
      await page.waitForTimeout(300);
      ok(!(await visivel(page, '#inst')), 'o convite continua escondido ao abrir de novo');
      ok(erros.length === 0, 'sem erros no console', erros);
      await ctx.close();
    }

    console.log('\n3. Sem internet');
    {
      const { ctx, page, erros } = await nova(browser);
      await page.goto(BASE);
      await controlada(page);
      // lança um gasto com internet
      await page.click('#add');
      await page.waitForSelector('#fl');
      await page.fill('#f-valor', '12,34');
      await page.fill('#f-desc', 'Pão de queijo');
      await page.click('#fl .pri');
      await page.waitForTimeout(200);
      semRede = true;
      const antes = pedidos.length;
      await page.reload();
      await page.waitForSelector('#saldo');
      ok(await page.title() === 'Meu orçamento' && await visivel(page, '#saldo'), 'abre sem internet');
      ok(pedidos.length === antes, 'nada chegou ao servidor sem internet');
      ok(/Pão de queijo/.test(await page.textContent('#ult')), 'os lançamentos continuam lá sem internet');
      const fontes = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Inter') && document.fonts.check('700 16px "Space Grotesk"'); });
      ok(fontes, 'as fontes aparecem sem internet');
      ok(await page.evaluate(() => fetch('manifest.webmanifest').then(r => r.ok, () => false)), 'manifesto vem do aparelho sem internet');
      await page.click('#add');
      await page.waitForSelector('#fl');
      await page.fill('#f-valor', '5');
      await page.fill('#f-desc', 'Café sem internet');
      await page.click('#fl .pri');
      await page.waitForTimeout(200);
      await page.reload();
      await page.waitForSelector('#saldo');
      ok(/Café sem internet/.test(await page.textContent('#ult')), 'o que foi lançado sem internet fica salvo');
      await aba(page, 'ajustes');
      await page.click('#a-atu-b');
      ok(/Sem internet/.test(await toastTxt(page)), 'Procurar atualização sem internet explica o que houve');
      semRede = false;
      const reais = erros.filter(e => !/Failed to load resource|ERR_|Failed to update a ServiceWorker|An unknown error occurred when fetching the script/.test(e));
      ok(reais.length === 0, 'sem erros do app sem internet', erros);
      await ctx.close();
    }

    console.log('\n4. Versão nova publicada');
    {
      const { ctx, page, erros } = await nova(browser);
      await page.goto(BASE);
      await controlada(page);
      // o site começa a publicar: o service worker novo chega antes da página nova (cópia velha no CDN)
      const NOVA = 'teste0000002';
      const swVelho = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8'), idxVelho = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
      fs.writeFileSync(path.join(SITE, 'sw.js'), swVelho.replace(`const VERSAO = '${VERSAO}'`, `const VERSAO = '${NOVA}'`));
      await aba(page, 'ajustes');
      await page.click('#a-atu-b');
      ok(/versão mais nova/.test(await toastTxt(page)), 'página velha no CDN: não instala a versão pela metade');
      ok(!(await visivel(page, '#atu')), 'e não mostra o aviso de versão nova');
      // a página nova chega
      fs.writeFileSync(path.join(SITE, 'index.html'), idxVelho.replace(`content="${VERSAO}"`, `content="${NOVA}"`).replace('<title>Meu orçamento</title>', '<title>Meu orçamento</title><!--nova-versao-->'));
      await page.click('#a-atu-b');
      await page.waitForSelector('#atu:not([hidden])', { timeout: 15000 }).catch(() => {});
      ok(await visivel(page, '#atu'), 'aparece o aviso “Chegou uma versão nova do app”');
      ok((await page.textContent('#a-atu')) === 'Atualizar agora' && (await page.textContent('#a-ver')) === 'Chegou uma versão nova', 'Ajustes mostra Atualizar agora');
      ok(await page.$eval('meta[name="versao-app"]', m => m.content) === VERSAO, 'até tocar em Atualizar, continua a versão em uso');
      await page.screenshot({ path: path.join(OUT, 'site-atualizar-390.png') });
      await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.click('#atu-b')]);
      await page.waitForSelector('#saldo');
      ok(await page.$eval('meta[name="versao-app"]', m => m.content) === NOVA, 'Atualizar recarrega já na versão nova');
      ok(!(await visivel(page, '#atu')), 'o aviso some depois de atualizar');
      const ks = await page.evaluate(() => caches.keys());
      ok(ks.length === 1 && ks[0] === 'meu-orcamento-' + NOVA, 'o cache da versão antiga é apagado', ks);
      ok(erros.length === 0, 'sem erros no console', erros);
      // volta os arquivos para os próximos testes
      fs.writeFileSync(path.join(SITE, 'sw.js'), swVelho);
      fs.writeFileSync(path.join(SITE, 'index.html'), idxVelho);
      await ctx.close();
    }

    console.log('\n5. Dados continuam depois de atualizar');
    {
      const { ctx, page } = await nova(browser);
      await page.goto(BASE);
      await controlada(page);
      await page.click('#add');
      await page.waitForSelector('#fl');
      await page.fill('#f-valor', '7,50');
      await page.fill('#f-desc', 'Antes da atualização');
      await page.click('#fl .pri');
      await page.waitForTimeout(200);
      const NOVA = 'teste0000003';
      const swVelho = fs.readFileSync(path.join(SITE, 'sw.js'), 'utf8'), idxVelho = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
      fs.writeFileSync(path.join(SITE, 'sw.js'), swVelho.replace(`const VERSAO = '${VERSAO}'`, `const VERSAO = '${NOVA}'`));
      fs.writeFileSync(path.join(SITE, 'index.html'), idxVelho.replace(`content="${VERSAO}"`, `content="${NOVA}"`));
      // a versão nova é encontrada sozinha ao abrir o app de novo
      await page.reload();
      await page.waitForSelector('#atu:not([hidden])', { timeout: 15000 }).catch(() => {});
      ok(await visivel(page, '#atu'), 'ao abrir o app, ele encontra a versão nova sozinho');
      await Promise.all([page.waitForNavigation({ timeout: 15000 }), page.click('#atu-b')]);
      await page.waitForSelector('#saldo');
      ok(/Antes da atualização/.test(await page.textContent('#ult')), 'os lançamentos continuam depois de atualizar');
      fs.writeFileSync(path.join(SITE, 'sw.js'), swVelho);
      fs.writeFileSync(path.join(SITE, 'index.html'), idxVelho);
      await ctx.close();
    }

    console.log('\n6. Atalhos do ícone');
    {
      const { ctx, page, erros } = await nova(browser);
      await page.goto(BASE + '?lancar=gasto');
      await page.waitForSelector('#fl');
      ok(await page.$eval('#fl input[name="tipo"]:checked', i => i.value) === 'gasto' && /Novo lançamento/.test(await page.textContent('#sh-t')), 'Lançar gasto abre o lançamento de gasto');
      ok(new URL(page.url()).search === '', 'o endereço fica limpo depois do atalho', page.url());
      await page.goto(BASE + '?lancar=entrada');
      await page.waitForSelector('#fl');
      const tipo = await page.$eval('#fl input[name="tipo"]:checked', i => i.value);
      ok(tipo === 'entrada', 'Lançar entrada abre o lançamento de entrada', tipo);
      await page.goto(BASE + '?poupi=1');
      await page.waitForTimeout(400);
      ok(/Poupi/.test(await page.textContent('#sh-t')), 'o atalho do Poupi abre a conversa', await page.textContent('#sh-t'));
      const r = await page.goto(BASE + 'nao-existe.html');
      ok(r.status() === 404, 'outras páginas do site não são trocadas pelo app');
      ok(erros.filter(e => !/404|Failed to load resource/.test(e)).length === 0, 'sem erros no console', erros);
      await ctx.close();
    }

    console.log('\n7. Já instalado (tela cheia)');
    {
      const { ctx, page, erros } = await nova(browser, { standalone: true });
      await page.goto(BASE);
      await page.waitForTimeout(300);
      ok(!(await visivel(page, '#inst')), 'instalado, o Início não convida a instalar');
      await aba(page, 'ajustes');
      ok(await visivel(page, '#a-app') && !(await visivel(page, '#a-inst-b')), 'Ajustes mostra só Procurar atualização');
      ok((await page.textContent('#a-ver')) === 'Versão 3.3 · instalada', 'diz que está instalado', await page.textContent('#a-ver'));
      ok(erros.length === 0, 'sem erros no console', erros);
      await ctx.close();
    }

    console.log('\n8. iPhone e Android');
    {
      const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
      const { ctx, page, erros } = await nova(browser, { ua: IPHONE, w: 375 });
      await page.goto(BASE);
      await page.waitForTimeout(300);
      ok(await visivel(page, '#inst'), 'no iPhone, o Início convida a instalar');
      await page.click('#inst-b');
      await page.waitForSelector('.passos');
      const t = await page.textContent('#sh-b');
      ok(/Safari/.test(t) && /Compartilhar/.test(t) && /Adicionar à Tela de Início/.test(t), 'explica Compartilhar › Adicionar à Tela de Início', t);
      ok(/separado do Safari/.test(t), 'avisa que no iPhone os dados do app instalado ficam separados');
      ok(await semRolagem(page), 'instruções sem rolagem lateral');
      await page.waitForTimeout(500);
      await page.screenshot({ path: path.join(OUT, 'site-instalar-iphone.png') });
      ok(erros.length === 0, 'sem erros no console', erros);
      await ctx.close();
      const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
      const a = await nova(browser, { ua: ANDROID, w: 360, dark: true });
      await a.page.goto(BASE);
      await a.page.waitForTimeout(300);
      await a.page.click('#inst-b');
      await a.page.waitForSelector('.passos');
      const ta = await a.page.textContent('#sh-b');
      ok(/Chrome/.test(ta) && /⋮/.test(ta) && /Instalar app/.test(ta) && !/separado do Safari/.test(ta), 'no Android, explica o menu ⋮ › Instalar app', ta);
      await a.page.click('#ci-ok');
      await a.page.waitForTimeout(250);
      await a.page.screenshot({ path: path.join(OUT, 'site-inicio-android-escuro.png') });
      ok(a.erros.length === 0, 'sem erros no console', a.erros);
      await a.ctx.close();
    }

    console.log('\n9. Telas pequenas');
    for (const w of [320, 360]) {
      const { ctx, page } = await nova(browser, { w });
      await page.goto(BASE);
      await controlada(page);
      await page.evaluate(() => { const b = document.querySelector('#atu'); b.hidden = false; });
      ok(await semRolagem(page), `convite e aviso de versão nova sem rolagem lateral em ${w}px`);
      const caberam = await page.evaluate(() => { const b = document.querySelector('#atu-b'), i = document.querySelector('#inst-b'); return b.getBoundingClientRect().right <= innerWidth && i.getBoundingClientRect().right <= innerWidth && b.scrollWidth <= b.clientWidth + 1; });
      ok(caberam, `botões Atualizar e Instalar cabem em ${w}px`);
      await page.screenshot({ path: path.join(OUT, `site-inicio-${w}.png`) });
      await ctx.close();
    }

    console.log('\n10. Arquivo solto (sem site): nada de instalar');
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'pt-BR' });
      const externas = [];
      await ctx.route('**/*', r => { const u = r.request().url(); if (u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) r.continue(); else { externas.push(u); r.abort(); } });
      const page = await ctx.newPage();
      const erros = [];
      page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
      page.on('pageerror', e => erros.push(e.message));
      await page.goto('file://' + path.join(RAIZ, 'Meu-orcamento.html'));
      await page.waitForTimeout(400);
      ok(!(await page.$('link[rel="manifest"]')), 'o arquivo não tem manifesto');
      ok(!(await visivel(page, '#inst')) && !(await visivel(page, '#atu')), 'nem convite para instalar, nem aviso de versão');
      ok(await page.evaluate(async () => !navigator.serviceWorker || (await navigator.serviceWorker.getRegistrations().catch(() => [])).length === 0), 'nenhum service worker no arquivo');
      await aba(page, 'ajustes');
      ok(!(await visivel(page, '#a-app')), 'Ajustes sem a seção Aplicativo');
      await aba(page, 'inicio');
      await page.click('#aviso-rs');
      await page.waitForTimeout(300);
      ok(/Restaurar backup/.test(await page.textContent('#sh-t')), 'Restaurar backup no aviso dos exemplos abre a restauração');
      ok(await page.$eval('#touchicon', l => l.href.startsWith('data:image/png')), 'o arquivo continua desenhando o próprio ícone');
      ok(externas.length === 0, 'nenhum pedido para fora', externas);
      ok(erros.length === 0, 'sem erros no console', erros);
      await ctx.close();
    }
  } catch (e) {
    falhas++;
    console.log('  FALHA erro inesperado: ' + (e && e.stack || e));
  } finally {
    await browser.close();
    servidor.close();
    fs.rmSync(SITE, { recursive: true, force: true });
  }
  console.log(`\n${oks} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
