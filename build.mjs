// Gera, a partir do app.html:
//   Meu-orcamento.html  o app num arquivo só, com as fontes embutidas (para usar solto e no artefato do Claude);
//   docs/               o site do app instalável (GitHub Pages): página, manifesto, ícones e service worker.
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const aqui = new URL('.', import.meta.url);
const ler = (f, cod) => readFileSync(new URL(f, aqui), cod);
const b64 = f => ler('fontes/' + f).toString('base64');
const fontes =
  '/* Inter (c) The Inter Project Authors e Space Grotesk (c) The Space Grotesk Project Authors,' +
  ' SIL Open Font License 1.1, https://openfontlicense.org */' +
  `@font-face{font-family:Inter;font-style:normal;font-weight:400 600;font-display:swap;src:url(data:font/woff2;base64,${b64('inter-latin.woff2')}) format("woff2")}` +
  `@font-face{font-family:"Space Grotesk";font-style:normal;font-weight:500 700;font-display:swap;src:url(data:font/woff2;base64,${b64('space-grotesk-latin.woff2')}) format("woff2")}`;

const html = ler('app.html', 'utf8');
for (const m of ['/*FONTES*/', '<!--PWA-->', '<link rel="apple-touch-icon" id="touchicon">'])
  if (!html.includes(m)) throw new Error(`Marcador ${m} não encontrado em app.html`);
const favicon = html.match(/<link rel="icon" href="data:[^"]*">/);
if (!favicon) throw new Error('Favicon não encontrado em app.html');
const base = html.replace('/*FONTES*/', () => fontes);

// arquivos do site além da página; a versão muda quando qualquer um deles muda
const manifesto = ler('manifest.webmanifest', 'utf8');
const m = JSON.parse(manifesto);
if (!m.name || !m.start_url || !m.icons?.some(i => i.sizes === '512x512')) throw new Error('Manifesto incompleto');
const icones = readdirSync(new URL('icones/', aqui)).filter(f => f.endsWith('.png')).sort();
const ARQUIVOS = ['manifest.webmanifest', ...icones.map(f => 'icones/' + f)];
const h = createHash('sha256').update(base).update(manifesto).update(ler('sw.js', 'utf8'));
for (const f of icones) h.update(ler('icones/' + f));
const versao = h.digest('hex').slice(0, 12);
const meta = `<meta name="versao-app" content="${versao}">`;

// 1. arquivo solto e artefato: sem manifesto nem service worker
const arquivo = base.replace('<!--PWA-->', meta);
writeFileSync(new URL('Meu-orcamento.html', aqui), arquivo);

// 2. site instalável
const site = base
  .replace('<!--PWA-->', meta + '\n<link rel="manifest" href="manifest.webmanifest">')
  .replace(favicon[0], '<link rel="icon" href="icones/favicon-48.png" sizes="48x48" type="image/png">')
  .replace('<link rel="apple-touch-icon" id="touchicon">', '<link rel="apple-touch-icon" id="touchicon" href="icones/apple-touch-icon.png">');
const sw = ler('sw.js', 'utf8').replace('__VERSAO__', versao).replace('__ARQUIVOS__', JSON.stringify(ARQUIVOS));
if (sw.includes('__')) throw new Error('Sobrou marcador no sw.js');
const docs = new URL('docs/', aqui);
rmSync(docs, { recursive: true, force: true });
mkdirSync(new URL('icones/', docs), { recursive: true });
writeFileSync(new URL('index.html', docs), site);
writeFileSync(new URL('sw.js', docs), sw);
writeFileSync(new URL('manifest.webmanifest', docs), manifesto);
writeFileSync(new URL('.nojekyll', docs), '');
for (const f of icones) copyFileSync(new URL('icones/' + f, aqui), new URL('icones/' + f, docs));

const kb = s => Math.round(Buffer.byteLength(s) / 1024) + ' KB';
console.log('versão', versao);
console.log('Meu-orcamento.html:', kb(arquivo));
console.log('docs/index.html:', kb(site), '+', ARQUIVOS.length, 'arquivos');
