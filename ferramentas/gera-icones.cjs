// Gera os ícones PNG do app (tela inicial, instalação e atalhos) a partir do desenho do Poupi em app.html.
// Uso: node ferramentas/gera-icones.cjs   (precisa do Playwright com o Chromium)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(raiz, 'app.html'), 'utf8');
const ini = app.indexOf('function poupi(h) {');
const fim = app.indexOf('\n}\n', ini);
if (ini < 0 || fim < 0) throw new Error('Função poupi não encontrada em app.html');
const funcPoupi = app.slice(ini, fim + 2);
const cssPoupi = app.split('\n').filter(l => l.startsWith('.pp ')).join('\n');
const saida = path.join(raiz, 'icones');
fs.mkdirSync(saida, { recursive: true });

const TINTA = '#06222e', TINTA2 = '#0f3d50', ROSA = '#e3005f', AZUL = '#2f6fe8', GELO = '#dff1f7';

// cada ícone: tamanho, forma do fundo e quanto do quadro o Poupi ocupa
const ICONES = [
  { nome: 'icone-192.png', n: 192, fundo: 'redondo', poupi: .74 },
  { nome: 'icone-512.png', n: 512, fundo: 'redondo', poupi: .74 },
  { nome: 'icone-maskable-512.png', n: 512, fundo: 'cheio', poupi: .62 },
  { nome: 'apple-touch-icon.png', n: 180, fundo: 'cheio', poupi: .72 },
  { nome: 'favicon-48.png', n: 48, fundo: 'redondo', poupi: .86 },
  { nome: 'atalho-gasto.png', n: 192, fundo: 'cheio', cor: ROSA, sinal: 'M70 96h52' },
  { nome: 'atalho-entrada.png', n: 192, fundo: 'cheio', cor: AZUL, sinal: 'M96 70v52M70 96h52' },
  { nome: 'atalho-poupi.png', n: 192, fundo: 'cheio', cor: GELO, poupi: .66 },
];

(async () => {
  const browser = await chromium.launch();
  for (const ic of ICONES) {
    const page = await browser.newPage({ viewport: { width: ic.n, height: ic.n }, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><html><head><style>
      html,body{margin:0;background:transparent}
      .pp *{animation:none!important}
      ${cssPoupi}
      .pp .pp-sb{display:none}
    </style></head><body></body></html>`);
    await page.evaluate(({ ic, funcPoupi, TINTA, TINTA2 }) => {
      const poupi = new Function(funcPoupi + '; return poupi;')();
      const n = ic.n, cor = ic.cor || TINTA;
      const raio = ic.fundo === 'redondo' ? n * .22 : 0;
      let miolo = '';
      if (ic.sinal) {
        miolo = `<svg viewBox="0 0 192 192" width="${n}" height="${n}" style="position:absolute;inset:0"><path d="${ic.sinal}" fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round"/></svg>`;
      } else {
        const t = n * ic.poupi;
        const luz = cor === TINTA ? `<div style="position:absolute;left:50%;top:50%;width:${n * .78}px;height:${n * .78}px;margin:-${n * .39}px 0 0 -${n * .39}px;border-radius:50%;background:radial-gradient(circle, ${TINTA2} 0%, ${TINTA2} 45%, transparent 71%)"></div>` : '';
        // o desenho do Poupi tem 120 de largura; o corpo fica um pouco abaixo do centro, então sobe 4%
        miolo = luz + `<div style="position:absolute;left:${(n - t) / 2}px;top:${(n - t) / 2 - n * .02}px;width:${t}px;height:${t}px">${poupi('normal').replace('<svg ', `<svg width="${t}" height="${t}" `)}</div>`;
      }
      document.body.innerHTML = `<div id="ic" style="position:relative;width:${n}px;height:${n}px;border-radius:${raio}px;background:${cor};overflow:hidden">${miolo}</div>`;
    }, { ic, funcPoupi, TINTA, TINTA2 });
    await page.locator('#ic').screenshot({ path: path.join(saida, ic.nome), omitBackground: true });
    await page.close();
    console.log('ok', ic.nome);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
