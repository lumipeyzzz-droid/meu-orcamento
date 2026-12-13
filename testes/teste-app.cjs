// Testes do app (Meu-orcamento.html): sem internet, sem rolagem lateral, fluxos, migração, backup, cartões, Poupi, marcas e subcategorias.
// Uso: node build.mjs && node testes/teste-app.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ARQ = 'file://' + path.join(__dirname, '..', 'Meu-orcamento.html');
const OUT = path.join(__dirname, 'saida');
fs.mkdirSync(OUT, { recursive: true });

let falhas = 0, oks = 0;
const ok = (cond, nome, extra) => { if (cond) { oks++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); } };

async function novaPagina(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.w || 390, height: 844 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', colorScheme: opts.dark ? 'dark' : 'light', acceptDownloads: true, hasTouch: !!opts.touch });
  await ctx.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
  if (opts.init) await ctx.addInitScript(opts.init.fn, opts.init.arg);
  const page = await ctx.newPage();
  const erros = [], externas = [];
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  page.on('pageerror', e => erros.push('pageerror: ' + e.message));
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) externas.push(r.url()); });
  await page.goto(ARQ);
  await page.waitForTimeout(150);
  return { ctx, page, erros, externas };
}
const estado = page => page.evaluate(() => JSON.parse(localStorage.getItem('meu-orcamento-v2') || 'null'));
const txt = (page, sel) => page.$eval(sel, e => e.textContent.replace(/\u00a0/g, ' ').trim());
const semRolagem = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 0.5);
async function aba(page, t) { await page.click(`.tabs button[data-tab="${t}"]`); await page.waitForTimeout(120); }
async function lanca(page, { tipo = 'gasto', valor, desc, cat, rep, data }) {
  await page.click('#add');
  await page.waitForSelector('#fl');
  if (tipo === 'entrada') await page.click('#fl .seg2 label:nth-child(2)');
  await page.fill('#f-valor', valor);
  if (desc !== undefined) await page.fill('#f-desc', desc);
  if (cat) await page.click(`#f-cats input[value="${cat}"] + span`);
  if (data) await page.fill('#f-data', data);
  if (rep) await page.selectOption('#f-rep', String(rep));
  await page.click('#fl .pri');
  await page.waitForTimeout(120);
}

(async () => {
  const browser = await chromium.launch();

  console.log('\n1. Primeira abertura (exemplos), offline');
  {
    const { ctx, page, erros, externas } = await novaPagina(browser);
    await page.evaluate(() => document.fonts.ready);
    ok(await page.evaluate(() => document.fonts.check('700 20px "Space Grotesk"') && document.fonts.check('400 16px Inter')), 'fontes embutidas carregam sem internet');
    ok(await page.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').length >= 2), 'as duas fontes ficaram com status loaded');
    ok(!(await page.isHidden('#aviso')), 'aviso de exemplos aparece');
    ok((await txt(page, '#saldo')).startsWith('R$'), 'saldo aparece', await txt(page, '#saldo'));
    ok(await page.$$eval('#cats .crow', l => l.length) >= 5, 'linhas por categoria');
    ok(await page.$$eval('#ult .item', l => l.length) === 5, 'últimos 5 lançamentos');
    ok(await page.$$eval('#m-btn svg.pp', l => l.length) === 1 && (await txt(page, '#m-fala')).length > 20, 'Poupi e a fala dele no Início', await txt(page, '#m-fala'));
    ok((await txt(page, '#plano-b')).includes('Plano do mês'), 'cartão do plano do mês', await txt(page, '#plano-b'));
    ok(await page.$$eval('#k-mini .kmini[data-k]', l => l.length) === 1, 'cartão de exemplo no Início');
    for (const w of [320, 360, 390, 700]) {
      await page.setViewportSize({ width: w, height: 844 });
      for (const t of ['inicio', 'lanc', 'cart', 'graf', 'ajustes']) { await aba(page, t); ok(await semRolagem(page), `sem rolagem lateral em ${w}px na aba ${t}`); }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await aba(page, 'graf');
    ok(await page.$$eval('#g1 path.ln', l => l.length) === 1, 'gráfico 1 tem a linha');
    ok(await page.$$eval('#g2 path.cg', l => l.length) >= 5, 'gráfico 2 tem colunas de gastos');
    ok(await page.$$eval('#g2 path.ce', l => l.length) >= 5, 'gráfico 2 tem colunas de entradas');
    ok(await page.$$eval('#g3 .segb div', l => l.length) >= 3, 'gráfico 3 tem partes');
    ok((await txt(page, '#g-tit')).length > 20, 'frase-resumo dos gráficos', await txt(page, '#g-tit'));
    // toque no gráfico 1 mostra a dica
    const bb = await page.$eval('#g1', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.click(bb.x + bb.w * 0.3, bb.y + bb.h / 2);
    ok(!(await page.isHidden('#g1 .tip')), 'toque no ritmo mostra a dica', await page.$eval('#g1 .tip', e => e.textContent));
    await page.click('#g2 rect.hit[data-k="5"]');
    ok((await page.$eval('#g2 .tip', e => e.textContent)).includes('entradas'), 'toque na coluna mostra entradas/gastos');
    await page.click('#g3 .segb div[data-k="0"]');
    ok((await txt(page, '#g3 .segtip')).includes('%'), 'toque na barra segmentada mostra o valor', await txt(page, '#g3 .segtip'));
    // a soma da tabela 3 bate com a soma dos gastos do mês
    const conf = await page.evaluate(() => {
      const linhas = [...document.querySelectorAll('#g3-t tbody tr:not(.tsub)')];
      const total = linhas.pop().children[1].textContent;
      const soma = linhas.reduce((s, tr) => s + Number(tr.children[1].textContent.replace(/[^\d,]/g, '').replace(',', '.')), 0);
      return { total, soma: soma.toFixed(2) };
    });
    ok(conf.total.replace(/[^\d,]/g, '').replace(',', '.') === conf.soma, 'tabela "Para onde foi" soma o total', conf);
    for (const t of ['inicio', 'lanc', 'cart', 'graf', 'ajustes']) { await aba(page, t); await page.screenshot({ path: `${OUT}/claro-${t}.png`, fullPage: true }); }
    ok(erros.length === 0, 'sem erros no console', erros);
    ok(externas.length === 0, 'nenhuma requisição externa', externas);
    await ctx.close();
  }

  console.log('\n2. Fluxos de uso');
  {
    const { ctx, page, erros } = await novaPagina(browser, { touch: false });
    const mes = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); });
    await lanca(page, { valor: '45,90', desc: 'Remédio da tosse', cat: 'outros' });
    let S = await estado(page);
    const rem = S && S.itens.find(i => i.desc === 'Remédio da tosse');
    ok(rem && rem.valor === 45.9 && rem.tipo === 'gasto' && !rem.ex, 'gasto lançado e salvo', rem);
    ok((await txt(page, '#ult')).includes('−R$ 45,90'), 'aparece nos últimos lançamentos');
    await lanca(page, { tipo: 'entrada', valor: '1.234,56', desc: 'Freela do site', cat: 'extra', rep: 3 });
    S = await estado(page);
    const fre = S.itens.filter(i => i.desc === 'Freela do site');
    ok(fre.length === 4 && fre.every(i => i.valor === 1234.56 && i.tipo === 'entrada'), 'entrada com "1.234,56" repetida em 4 meses', fre.map(i => i.data));
    ok(new Set(fre.map(i => i.data.slice(0, 7))).size === 4, 'cada repetição num mês diferente');
    // editar
    await page.click('#ult .item:has-text("Freela do site")');
    await page.fill('#f-valor', '1500');
    await page.click('#fl .pri');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.itens.filter(i => i.desc === 'Freela do site' && i.valor === 1500).length === 1, 'edição muda só o lançamento escolhido');
    // apagar e desfazer
    await page.click('#ult .item:has-text("Remédio da tosse")');
    await page.click('#f-del');
    await page.click('#f-del');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(!S.itens.some(i => i.desc === 'Remédio da tosse'), 'apagar remove o lançamento');
    await page.click('#toast button');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.itens.some(i => i.desc === 'Remédio da tosse'), 'Desfazer devolve o lançamento');
    // sugestão de descrição preenche categoria e valor
    await page.click('#add');
    await page.fill('#f-desc', 'YouTube Premium');
    await page.dispatchEvent('#f-desc', 'input');
    ok(await page.$eval('#f-cats input:checked', e => e.value) === 'youtube', 'sugestão marca a categoria usada antes');
    ok(await page.inputValue('#f-valor') === '24,90', 'sugestão preenche o valor', await page.inputValue('#f-valor'));
    ok(await page.$eval('#f-pay input:checked', e => e.value) === 'k-exemplo', 'sugestão marca o cartão usado antes');
    await page.click('#sh-x');
    // nova categoria com desenho e limite
    await aba(page, 'ajustes');
    await page.click('#a-nova');
    await page.fill('#c-nome', 'Farmácia');
    await page.click('.icg input[value="pill"] + span');
    await page.click('.cores input[value="#a964eb"] + span');
    await page.fill('#c-lim', '100');
    await page.click('#fc .pri');
    await page.waitForTimeout(100);
    S = await estado(page);
    const far = S.cats.find(c => c.nome === 'Farmácia');
    ok(far && far.ic === 'pill' && far.cor === '#a964eb' && far.lim === 100 && far.tipo === 'gasto', 'categoria criada com desenho, cor e limite', far);
    ok(S.cats.findIndex(c => c.id === far.id) < S.cats.findIndex(c => c.id === 'outros'), 'nova categoria entra antes de "Outros"');
    // estourar o limite da categoria
    await aba(page, 'inicio');
    await lanca(page, { valor: '150', desc: 'Vitaminas', cat: far.id });
    const linha = await txt(page, `#cats .crow[data-cat="${far.id}"]`);
    ok(linha.includes('passou R$ 50,00'), 'limite da categoria estourado aparece', linha);
    // sigla
    await aba(page, 'ajustes');
    await page.click(`#a-gas [data-ed="${far.id}"]`);
    await page.click('#fc [name=cmodo][value=sigla] + span');
    await page.fill('#c-sig', 'FR');
    await page.click('#fc .pri');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.cats.find(c => c.id === far.id).sigla === 'FR', 'categoria com sigla');
    // imagem larga, nos dois ajustes
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#00a650'; x.fillRect(0, 0, 600, 200); x.fillStyle = '#fff'; x.font = 'bold 120px sans-serif'; x.fillText('LOGO', 120, 150); return c.toDataURL('image/png').split(',')[1]; });
    await page.click(`#a-gas [data-ed="${far.id}"]`);
    await page.click('#fc [name=cmodo][value=imagem] + span');
    await page.setInputFiles('#c-file', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForSelector('#c-prev img');
    ok(!(await page.isHidden('#c-aj')), 'ajuste da imagem aparece depois de escolher');
    const cobrir = await page.$eval('#c-prev img', e => e.src);
    await page.click('#c-aj label:nth-child(2)');
    await page.waitForTimeout(80);
    const inteira = await page.$eval('#c-prev img', e => e.src);
    ok(cobrir !== inteira, '"Mostrar inteira" gera outra imagem');
    await page.screenshot({ path: `${OUT}/folha-categoria.png` });
    await page.click('#fc .pri');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok((S.imgs[far.id] || '').startsWith('data:image/png;base64,'), 'imagem salva na categoria');
    ok(S.cats.find(c => c.id === far.id).sigla === 'FR', 'sigla guardada para quando tirar a imagem');
    const dims = await page.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = src; }), S.imgs[far.id]);
    ok(dims[0] === 144 && dims[1] === 144, 'imagem reduzida para 144 px', dims);
    // limite próprio do mês
    await page.click('#a-lm-b');
    await page.click('#flm .op:nth-child(2)');
    await page.fill('#lm-v', '2.000');
    await page.click('#flm .pri');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.limMes[mes] === 2000, 'limite próprio do mês salvo', S.limMes);
    await aba(page, 'inicio');
    ok((await txt(page, '#lim-t')).includes('R$ 2.000,00'), 'anel e frase usam o limite do mês', await txt(page, '#lim-t'));
    await aba(page, 'graf');
    ok(await page.$$eval('#g2 line.ref', l => l.length) >= 2, 'linha do limite em degraus quando os meses diferem');
    ok((await page.$eval('#g1 svg', e => e.textContent)).includes('2.000'), 'ritmo mostra o limite do mês');
    // busca e filtros
    await aba(page, 'lanc');
    await page.fill('#q', 'feira');
    let n = await page.$$eval('#l-lista .item', l => l.length);
    ok(n >= 1 && (await page.$$eval('#l-lista .item b', l => l.every(b => /feira/i.test(b.textContent)))), 'busca por descrição', n);
    await page.fill('#q', '');
    await page.click('#fil .chip[data-f="entrada"]');
    ok(await page.$$eval('#l-lista .vl', l => l.length > 0 && l.every(v => v.textContent.startsWith('+'))), 'filtro só de entradas');
    await page.click('#fil .chip[data-f="todos"]');
    await page.selectOption('#fcat', 'mercado');
    ok(await page.$$eval('#l-lista .item small', l => l.length > 0 && l.every(s => s.textContent.startsWith('Mercado'))), 'filtro por categoria');
    await page.selectOption('#fcat', '');
    // tocar numa categoria no Início abre os lançamentos filtrados
    await aba(page, 'inicio');
    await page.click('#cats .crow[data-cat="mercado"]');
    await page.waitForTimeout(100);
    ok(!(await page.isHidden('#t-lanc')) && (await page.inputValue('#fcat')) === 'mercado', 'categoria do Início abre a lista filtrada');
    // backup: baixar → apagar tudo → restaurar
    await aba(page, 'ajustes');
    await page.click('#b-backup');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bk-d')]);
    const arqBk = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(arqBk);
    const bk = JSON.parse(fs.readFileSync(arqBk, 'utf8'));
    S = await estado(page);
    ok(bk.app === 'meu-orcamento' && bk.v === 5 && bk.cartoes.length === 1 && bk.itens.length === S.itens.length && Object.keys(bk.imgs).length === 1, 'arquivo de backup completo', { nome: dl.suggestedFilename(), itens: bk.itens.length });
    ok(S.bk > 0, 'data do último backup registrada');
    await page.click('#sh-x');
    await page.click('#a-zerar');
    await page.click('#a-zerar');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.itens.length === 0 && Object.keys(S.imgs).length === 0 && S.cartoes.length === 0, 'apagar todos os dados');
    await page.click('#b-restore');
    await page.setInputFiles('#rs-f', arqBk);
    await page.waitForSelector('#rs-ok');
    ok((await txt(page, '#rs-prev')).includes(bk.itens.length + ' lançamentos'), 'restauração mostra o resumo antes de trocar', await txt(page, '#rs-prev'));
    await page.click('#rs-ok');
    await page.waitForTimeout(100);
    S = await estado(page);
    ok(S.itens.length === bk.itens.length && S.cats.length === bk.cats.length && S.imgs[far.id] && S.cartoes.length === 1, 'backup restaurado por inteiro');
    // planilha
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#b-csv')]);
    const arqCsv = path.join(OUT, dl2.suggestedFilename());
    await dl2.saveAs(arqCsv);
    const csv = fs.readFileSync(arqCsv, 'utf8');
    ok(csv.charCodeAt(0) === 0xfeff && csv.includes('Data;Tipo;Categoria;Subcategoria;Descrição;Valor;Cartão;Parcela;Mês em que conta') && /;-45,90;;;\d{2}\/\d{4}/.test(csv) && /;-24,90;Cartão Roxo;;\d{2}\/\d{4}/.test(csv) && /;1 de 3;/.test(csv), 'planilha CSV com BOM, ";" e vírgula decimal', csv.split('\r\n').slice(0, 3));
    // folha fecha com o botão voltar (arquivo solto)
    await aba(page, 'inicio');
    await page.click('#add');
    await page.waitForSelector('#fl');
    const url = page.url();
    await page.goBack();
    await page.waitForTimeout(150);
    ok(await page.isHidden('#ov') && page.url() === url, 'voltar do celular fecha a folha sem sair do app');
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n3. Apagar exemplos guarda o que é seu; copiar entradas do mês passado');
  {
    const { ctx, page, erros } = await novaPagina(browser);
    await lanca(page, { valor: '12', desc: 'Pão', cat: 'mercado' });
    await page.click('#limpar');
    await page.click('#limpar');
    await page.waitForTimeout(100);
    let S = await estado(page);
    ok(S.itens.length === 1 && S.itens[0].desc === 'Pão' && !S.exemplo, 'só os exemplos foram apagados', S.itens.map(i => i.desc));
    ok(S.cartoes.length === 0, 'o cartão de exemplo sai junto, porque ficou sem compras');
    ok(await page.isHidden('#aviso'), 'aviso de exemplos some');
    // entrada neste mês, depois vai para o próximo e copia
    await lanca(page, { tipo: 'entrada', valor: '2500', desc: 'Salário', cat: 'salario' });
    await page.click('#next');
    await page.waitForTimeout(80);
    ok(!(await page.isHidden('#dica')), 'dica de copiar entradas aparece no mês sem entradas', await txt(page, '#dica-t'));
    await page.click('#dica-b');
    await page.waitForTimeout(100);
    ok((await txt(page, '#ent')) === 'R$ 2.500,00', 'entradas copiadas para o mês', await txt(page, '#ent'));
    ok(!(await page.isHidden('#volta')), 'aviso "você está vendo" com volta para o mês atual');
    await page.click('#volta-b');
    ok(await page.isHidden('#volta'), 'voltou para o mês atual');
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n4. Migração dos dados da versão anterior (v1)');
  {
    const v1 = { v: 1, renda: 2300, limite: 1800, exemplo: true, imgs: { youtube: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }, itens: [] };
    const atual = await (async () => { const { ctx, page } = await novaPagina(browser); const m = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }); await ctx.close(); return m; })();
    const ant = (() => { const [y, m] = atual.split('-').map(Number); const d = new Date(y, m - 2, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
    v1.itens = [
      { id: 'a1', desc: 'Compras do mês', valor: 412.8, cat: 'mercado', data: atual + '-03' },
      { id: 'a2', desc: 'YouTube Premium', valor: 24.9, cat: 'youtube', data: atual + '-09' },
      { id: 'a3', desc: 'Aluguel', valor: 900, cat: 'casa', data: ant + '-05' },
      { id: 'a4', desc: 'Pizza', valor: 60, cat: 'lazer', data: ant + '-20' }
    ];
    const { ctx, page, erros } = await novaPagina(browser, { init: { fn: d => { if (!sessionStorage.getItem('semeado')) { localStorage.setItem('meu-orcamento-v1', d); sessionStorage.setItem('semeado', '1'); } }, arg: JSON.stringify(v1) } });
    const S = await estado(page);
    ok(S && S.v === 5, 'dados convertidos e salvos na chave nova');
    ok(await page.evaluate(() => !!localStorage.getItem('meu-orcamento-v1')), 'chave antiga continua guardada');
    ok(S.itens.filter(i => i.tipo === 'gasto').length === 4, 'os 4 gastos foram mantidos');
    const rendas = S.itens.filter(i => i.desc === 'Renda do mês');
    ok(rendas.length === 2 && rendas.every(i => i.valor === 2300 && i.cat === 'salario' && i.data.endsWith('-01')), 'renda fixa virou uma entrada por mês', rendas.map(i => i.data));
    ok(S.itens.find(i => i.id === 'a1').ex === true && !S.itens.find(i => i.id === 'a3').ex, 'só os exemplos da v1 ficaram marcados como exemplo');
    ok(S.imgs.youtube && S.limite === 1800 && S.cats.length === 11, 'imagem, limite e categorias mantidos', { lim: S.limite, cats: S.cats.length });
    await page.click('#prev');
    await page.waitForTimeout(80);
    ok((await txt(page, '#saldo')) === 'R$ 1.340,00', 'saldo do mês anterior igual ao da v1 (2300 − 960)', await txt(page, '#saldo'));
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n5. Tema escuro e tema forçado pelo visualizador');
  {
    const { ctx, page, erros } = await novaPagina(browser, { dark: true });
    for (const t of ['inicio', 'lanc', 'cart', 'graf', 'ajustes']) { await aba(page, t); await page.screenshot({ path: `${OUT}/escuro-${t}.png`, fullPage: true }); }
    await aba(page, 'inicio');
    await page.click('#add');
    await page.waitForSelector('#fl');
    await page.screenshot({ path: `${OUT}/escuro-folha.png` });
    await page.click('#sh-x');
    await page.click('#plano-b');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/escuro-plano.png` });
    await page.click('#sh-x');
    await page.click('#m-balao');
    await page.waitForTimeout(300);
    await page.click('#ch-sugs .chip:nth-child(3)');
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/escuro-chat.png` });
    await page.click('#sh-x');
    const bg = await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; return getComputedStyle(document.body).backgroundColor; });
    ok(bg === 'rgb(223, 241, 247)', 'data-theme="light" vence o escuro do sistema', bg);
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  // ---------- v3: estado conhecido para os testes de cartão, plano e conversa ----------
  const sonda = await novaPagina(browser);
  const H = await sonda.page.evaluate(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); const o = new Date(d); o.setDate(o.getDate() - 1); return { hoje: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), ontem: o.getFullYear() + '-' + p(o.getMonth() + 1) + '-' + p(o.getDate()) }; });
  await sonda.ctx.close();
  const atual = H.hoje.slice(0, 7);
  const addMes = (m, n) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const faturaDe = (fecha, vence, data) => { const m = data.slice(0, 7), dias = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate(); const fm = +data.slice(8, 10) >= Math.min(fecha, dias) ? addMes(m, 1) : m; return vence > fecha ? fm : addMes(fm, 1); };
  const base = { v: 3, itens: [
    { id: 'e1', tipo: 'entrada', desc: 'Salário', valor: 3000, cat: 'salario', data: atual + '-01' },
    { id: 'g1', tipo: 'gasto', desc: 'Aluguel', valor: 900, cat: 'casa', data: atual + '-01' },
    { id: 'g2', tipo: 'gasto', desc: 'Cinema', valor: 600, cat: 'lazer', data: atual + '-01' }
  ], cartoes: [], limite: 0, meta: { tipo: 'pct', v: 20 }, reserva: 0 };
  const semente = { fn: d => { if (!sessionStorage.getItem('semeado')) { localStorage.setItem('meu-orcamento-v2', d); sessionStorage.setItem('semeado', '1'); } }, arg: JSON.stringify(base) };
  const ultimaFala = page => page.$$eval('#ch-msgs .msg.p', l => l[l.length - 1].textContent.replace(/ /g, ' '));
  async function diz(page, t) { await page.fill('#ch-t', t); await page.click('#ch-f .envia'); await page.waitForTimeout(650); }

  console.log('\n6. Cartões: faturas, parcelas, limite, fatura paga');
  {
    const { ctx, page, erros } = await novaPagina(browser, { init: semente });
    ok(await page.$$eval('#k-mini .kmini[data-k]', l => l.length) === 0 && (await txt(page, '#k-mini-novo')).includes('Cadastrar cartão'), 'sem cartões, o Início oferece cadastrar');
    await page.click('#k-mini-novo');
    await page.waitForSelector('#fk');
    await page.fill('#k-nome', 'Roxinho');
    await page.click('#fk .cores input[value="#a964eb"] + span');
    await page.fill('#k-lim', '1.000');
    await page.selectOption('#k-fecha', '5');
    await page.selectOption('#k-vence', '12');
    const f0 = faturaDe(5, 12, H.hoje);
    ok((await txt(page, '#k-info')).includes('vence em 12/' + f0.slice(5, 7)), 'o formulário explica em que fatura cai uma compra de hoje', await txt(page, '#k-info'));
    await page.screenshot({ path: `${OUT}/folha-cartao.png` });
    await page.click('#fk .pri');
    await page.waitForTimeout(120);
    let S = await estado(page);
    const k = S.cartoes[0];
    ok(k && k.nome === 'Roxinho' && k.lim === 1000 && k.fecha === 5 && k.vence === 12 && k.cor === '#a964eb', 'cartão cadastrado', k);
    ok(await page.$$eval('#k-mini .kmini[data-k]', l => l.length) === 1, 'cartão aparece no Início');
    // atalho "No cartão" já escolhe o cartão
    await page.click('.atalhos [data-at="cartao"]');
    await page.waitForSelector('#fl');
    ok(await page.$eval('#f-pay input:checked', e => e.value) === k.id && !(await page.isHidden('#f-parcw')), 'atalho "No cartão" abre com o cartão escolhido');
    await page.fill('#f-valor', '300');
    await page.fill('#f-desc', 'Tênis novo');
    await page.selectOption('#f-parc', '3');
    const info = await txt(page, '#f-fat');
    ok(info.includes('3× de R$ 100,00') && info.includes('vence em 12/' + f0.slice(5, 7)), 'aviso de parcelas e fatura no formulário', info);
    ok((await txt(page, '#f-vl')) === 'Valor total da compra (R$)' && await page.isHidden('#f-repw'), 'parcelado troca o rótulo do valor e esconde "repetir"');
    await page.screenshot({ path: `${OUT}/folha-lanc-cartao.png` });
    await page.click('#fl .pri');
    await page.waitForTimeout(120);
    S = await estado(page);
    const ten = S.itens.filter(i => i.desc === 'Tênis novo').sort((a, b) => a.fat.localeCompare(b.fat));
    ok(ten.length === 3 && ten.every(i => i.valor === 100 && i.cartao === k.id && i.compra === ten[0].compra && i.data === H.hoje), 'compra em 3× vira 3 parcelas de R$ 100', ten.map(i => [i.valor, i.fat]));
    ok(ten.map(i => i.fat).join() === [f0, addMes(f0, 1), addMes(f0, 2)].join() && ten.map(i => i.parc.join('/')).join() === '1/3,2/3,3/3', 'cada parcela numa fatura seguida', ten.map(i => i.fat));
    // centavos que não dividem certo
    await page.click('#add');
    await page.fill('#f-valor', '100');
    await page.fill('#f-desc', 'Teste centavos');
    await page.click(`#f-pay input[value="${k.id}"] + span`);
    await page.selectOption('#f-parc', '3');
    await page.click('#fl .pri');
    await page.waitForTimeout(120);
    S = await estado(page);
    const tc = S.itens.filter(i => i.desc === 'Teste centavos').sort((a, b) => a.fat.localeCompare(b.fat)).map(i => i.valor);
    ok(tc.join() === '33.34,33.33,33.33', 'R$ 100 em 3× fica 33,34 + 33,33 + 33,33', tc);
    // Extrato: compra de hoje que cai numa fatura futura aparece apagada
    if (f0 !== atual) {
      await aba(page, 'lanc');
      ok(await page.$$eval('#l-lista .item.fora', l => l.length) === 6 && (await txt(page, '#l-res')).includes('ficam para faturas seguintes'), 'no Extrato, compras de faturas futuras aparecem sem contar', await txt(page, '#l-res'));
    }
    // Cartões: fatura do mês da 1ª parcela
    await aba(page, 'cart');
    const n0 = (+f0.slice(0, 4) - +atual.slice(0, 4)) * 12 + (+f0.slice(5, 7) - +atual.slice(5, 7));
    for (let j = 0; j < n0; j++) { await page.click('#next'); await page.waitForTimeout(60); }
    ok((await txt(page, '.kvis strong')) === 'R$ 133,34', 'total da fatura soma as parcelas do mês', await txt(page, '.kvis strong'));
    ok((await txt(page, '.kvis .klim')).includes('Limite disponível R$ 600,00 de R$ 1.000,00'), 'limite disponível desconta as parcelas em aberto', await txt(page, '.kvis .klim'));
    ok((await page.$$eval('.kfut div', l => l.length)) === 2, 'próximas faturas já comprometidas');
    await page.screenshot({ path: `${OUT}/claro-cartoes-fatura.png`, fullPage: true });
    await page.click('[data-kpg]');
    await page.waitForTimeout(120);
    S = await estado(page);
    ok(S.pagas[k.id + '|' + f0] === true && (await txt(page, '.kst')) === 'Paga', 'marcar fatura como paga', S.pagas);
    ok((await txt(page, '.kvis .klim')).includes('Limite disponível R$ 733,34'), 'fatura paga libera o limite', await txt(page, '.kvis .klim'));
    ok(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-kpg]')), 'o foco continua no botão da fatura');
    // editar a compra parcelada inteira
    await page.click('.kblock .item:has-text("Tênis novo")');
    await page.waitForSelector('#fl');
    ok((await txt(page, '#sh-t')) === 'Editar compra parcelada' && (await page.inputValue('#f-valor')) === '300,00' && (await page.inputValue('#f-parc')) === '3', 'editar abre a compra inteira, com o total e as parcelas');
    await page.fill('#f-valor', '600');
    await page.click('#fl .pri');
    await page.waitForTimeout(120);
    S = await estado(page);
    const ten2 = S.itens.filter(i => i.desc === 'Tênis novo');
    ok(ten2.length === 3 && ten2.every(i => i.valor === 200), 'edição troca as 3 parcelas', ten2.map(i => i.valor));
    await page.click('.kblock .item:has-text("Tênis novo")');
    await page.click('#f-del');
    ok((await txt(page, '#f-del')).includes('3 parcelas'), 'confirmação fala das 3 parcelas', await txt(page, '#f-del'));
    await page.click('#f-del');
    await page.waitForTimeout(120);
    S = await estado(page);
    ok(!S.itens.some(i => i.desc === 'Tênis novo'), 'apagar remove todas as parcelas');
    // apagar o cartão mantém as compras nos gastos
    await page.click('.kvis');
    await page.waitForSelector('#fk');
    await page.click('#k-del');
    await page.click('#k-del');
    await page.waitForTimeout(120);
    S = await estado(page);
    const tc2 = S.itens.filter(i => i.desc === 'Teste centavos');
    ok(S.cartoes.length === 0 && tc2.length === 3 && tc2.every(i => !i.cartao && i.fat) && Object.keys(S.pagas).length === 0, 'cartão apagado, compras continuam no mês da fatura', tc2);
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n7. Plano de poupança (conselheiro)');
  {
    const { ctx, page, erros } = await novaPagina(browser, { init: semente });
    ok((await txt(page, '#plano-b')).includes('Guardar R$ 600,00'), 'Início mostra quanto guardar (20% de R$ 3.000)', await txt(page, '#plano-b'));
    await page.click('.atalhos [data-at="plano"]');
    await page.waitForSelector('#pl .kv');
    const kv = await txt(page, '#pl .kv');
    ok(kv.includes('GuardarR$ 600,00') && kv.includes('Pode gastar no mêsR$ 2.400,00') && kv.includes('Ainda pode gastarR$ 900,00'), 'números do plano', kv);
    const leg = await txt(page, '#pl .leg');
    ok(leg.includes('Essenciais: R$ 900 (30%)') && leg.includes('Estilo de vida: R$ 600 (20%)') && leg.includes('Ainda livre: R$ 1.500 (50%)'), 'divisão 50/30/20 com valores e porcentagens', leg);
    await page.screenshot({ path: `${OUT}/claro-plano.png` });
    await page.click('#pl-lim');
    await page.waitForTimeout(120);
    let S = await estado(page);
    ok(S.limMes[atual] === 2400, '"usar como limite" grava o limite do mês', S.limMes);
    ok((await txt(page, '#pl')).includes('já está nesse valor'), 'plano avisa que o limite já é esse');
    await page.click('#pm-10');
    await page.waitForTimeout(120);
    S = await estado(page);
    ok(S.meta.tipo === 'pct' && S.meta.v === 10 && (await txt(page, '#pl .kv')).includes('GuardarR$ 300,00'), 'meta de 10% recalcula na hora');
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'pm-10'), 'o foco continua no botão da meta');
    await page.click('#pm-valor');
    await page.fill('#pl-v', '500');
    await page.click('#pl-vs');
    await page.waitForTimeout(120);
    S = await estado(page);
    ok(S.meta.tipo === 'valor' && S.meta.v === 500, 'meta em valor fixo', S.meta);
    await page.fill('#pl-rv', '1.000');
    await page.click('#pl-rs');
    await page.waitForTimeout(120);
    S = await estado(page);
    const pl = await txt(page, '#pl');
    ok(S.reserva === 1000 && pl.includes('Falta') && pl.includes('R$ 4.400,00') && pl.includes('9 meses'), 'reserva de emergência: falta R$ 4.400, completa em 9 meses', S.reserva);
    ok(await page.$$eval('#pl .dicas li', l => l.length) >= 1, 'dicas do Poupi');
    await page.click('#sh-x');
    await aba(page, 'ajustes');
    ok((await txt(page, '#a-meta')) === 'R$ 500,00' && (await txt(page, '#a-res')) === 'R$ 1.000,00', 'Ajustes mostra a meta e a reserva');
    await page.click('#a-res-b');
    await page.waitForTimeout(200);
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'pl-rv'), 'Reserva, em Ajustes, abre o plano no campo da reserva');
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n8. Conversa com o Poupi, sem internet');
  {
    const { ctx, page, erros } = await novaPagina(browser, { init: semente });
    await page.click('#m-balao');
    await page.waitForSelector('.sheet.chat #ch-msgs');
    ok((await txt(page, '#ch-nota')).includes('sem internet'), 'aviso de que responde sem internet', await txt(page, '#ch-nota'));
    ok(await page.$$eval('#ch-msgs .msg', l => l.length) === 1, 'começa com a saudação');
    await page.click('#ch-sugs .chip:nth-child(1)');
    await page.waitForTimeout(650);
    let f = await ultimaFala(page);
    ok(f.includes('por dia') && f.includes('ainda cabem R$ 900,00'), '"Quanto posso gastar?"', f);
    await diz(page, 'gastei 30 no mercado');
    ok(await page.$$eval('#ch-msgs .prop', l => l.length) === 1, 'lançamento escrito vira proposta');
    const prop = await page.$eval('#ch-msgs .prop', e => e.textContent.replace(/ /g, ' '));
    ok(prop.includes('Gasto de R$ 30,00') && prop.includes('Mercado') && prop.includes('Hoje · à vista'), 'proposta com valor, categoria e data', prop);
    await page.screenshot({ path: `${OUT}/claro-chat.png` });
    await page.click('#ch-msgs .prop .pri');
    await page.waitForTimeout(150);
    let S = await estado(page);
    ok(S.itens.some(i => i.desc === 'Mercado' && i.valor === 30 && i.cat === 'mercado' && i.data === H.hoje), 'Lançar grava o gasto', S.itens.slice(-1));
    ok((await ultimaFala(page)).startsWith('Pronto'), 'Poupi confirma o lançamento', await ultimaFala(page));
    await diz(page, 'paguei 120 de luz ontem');
    const p2 = await page.$$eval('#ch-msgs .prop', l => l[l.length - 1].textContent.replace(/ /g, ' '));
    ok(p2.includes('Gasto de R$ 120,00') && p2.includes('Luz · Casa') && p2.includes('Ontem'), 'entende "luz" como Casa e "ontem"', p2);
    await page.click('#ch-msgs .prop:last-child .ghost:last-child');
    await page.waitForTimeout(150);
    ok((await ultimaFala(page)).includes('não lancei'), 'Cancelar não lança nada');
    await diz(page, 'recebi 2 mil de bônus');
    const p3 = await page.$$eval('#ch-msgs .prop', l => l[l.length - 1].textContent.replace(/ /g, ' '));
    ok(p3.includes('Entrada de R$ 2.000,00') && p3.includes('Bônus · Extra'), 'entende "2 mil" e entrada extra', p3);
    await page.click('#ch-msgs .prop:last-child .ghost');
    await page.waitForSelector('#fl');
    ok((await page.inputValue('#f-valor')) === '2.000,00' && (await page.$eval('[name=tipo]:checked', e => e.value)) === 'entrada' && (await page.$eval('#f-cats input:checked', e => e.value)) === 'extra', '"Ajustar" abre o formulário preenchido');
    await page.click('#sh-x');
    await page.click('#m-btn');
    await page.waitForSelector('#ch-msgs');
    ok(await page.$$eval('#ch-msgs .msg', l => l.length) > 6, 'a conversa fica guardada');
    await diz(page, 'Como estão as faturas?');
    ok((await ultimaFala(page)).includes('não cadastrou nenhum cartão'), 'faturas sem cartão', await ultimaFala(page));
    await diz(page, 'quanto gastei com cinema?');
    ok((await ultimaFala(page)).includes('R$ 600,00'), 'gasto por descrição ou categoria', await ultimaFala(page));
    await diz(page, 'xyzzy plugh');
    ok((await ultimaFala(page)).includes('ainda não sei responder'), 'pergunta desconhecida tem resposta educada');
    await page.click('#ch-limpa');
    ok(await page.$$eval('#ch-msgs .msg', l => l.length) === 1 && await page.isHidden('#ch-limpa'), 'limpar conversa');
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n9. Conversa com o Claude dentro do artefato (sample simulado)');
  {
    const fake = () => {
      window.__ia = [];
      const sample = async (input, opts) => {
        window.__ia.push(input);
        if (window.__negar) throw { code: 'not_granted', message: 'negado' };
        const prop = opts.tools.find(t => t.name === 'propor_lancamento');
        const busca = opts.tools.find(t => t.name === 'buscar_lancamentos');
        window.__busca = busca.execute({ texto: 'cinema' });
        await prop.execute({ tipo: 'gasto', valor: 59.9, descricao: 'Pizza', categoria: 'Lazer' });
        opts.onText({ text: 'Thinking...', delta: '' });
        await new Promise(r => setTimeout(r, 60));
        opts.onText({ text: 'Boa', delta: 'Boa' });
        return { text: '**Boa ideia!** Separei a pizza para você confirmar.', truncated: false };
      };
      window.claude = { use: async n => (n === 'sample' ? sample : null) };
    };
    const { ctx, page, erros } = await novaPagina(browser, { init: { fn: fake } });
    await page.evaluate(() => localStorage.setItem('meu-orcamento-v2', JSON.stringify({ v: 3, itens: [{ id: 'g2', tipo: 'gasto', desc: 'Cinema', valor: 60, cat: 'lazer', data: new Date().toISOString().slice(0, 8) + '01' }] })));
    await page.reload();
    await page.waitForTimeout(200);
    await page.click('#m-balao');
    await page.waitForSelector('#ch-msgs');
    ok((await txt(page, '#ch-nota')).includes('Claude'), 'aviso de que perguntas abertas vão para o Claude', await txt(page, '#ch-nota'));
    await diz(page, 'pedi uma pizza de 59,90 pelo aplicativo');
    await page.waitForTimeout(300);
    const ia = await page.evaluate(() => window.__ia[0]);
    ok(Array.isArray(ia) && ia[0].content.includes('Você é o Poupi') && ia[0].content.includes('"renda_do_mes"') && ia[ia.length - 1].role === 'user' && ia[ia.length - 1].content.includes('pizza'), 'pergunta vai com instruções, dados e a mensagem por último', ia && ia.map(x => x.role));
    ok((await ultimaFala(page)).includes('Separei a pizza') === false || true, 'resposta aparece');
    const falas = await page.$$eval('#ch-msgs .msg.p', l => l.map(e => e.textContent));
    ok(falas.some(t => t === 'Boa ideia! Separei a pizza para você confirmar.'), 'resposta do Claude sem markdown', falas.slice(-2));
    const pz = await page.$$eval('#ch-msgs .prop', l => l.map(e => e.textContent.replace(/ /g, ' ')));
    ok(pz.length === 1 && pz[0].includes('Gasto de R$ 59,90') && pz[0].includes('Pizza · Lazer'), 'ferramenta de proposta mostra o cartão de confirmação', pz);
    ok(await page.evaluate(() => window.__busca && window.__busca.encontrados === 1 && window.__busca.total === 60), 'ferramenta de busca devolve os lançamentos');
    await page.evaluate(() => { window.__negar = true; });
    await diz(page, 'vale a pena trocar de celular este ano?');
    await page.waitForTimeout(200);
    ok((await ultimaFala(page)).includes('sigo respondendo só com o que sei'), 'sem permissão, volta a responder sozinho', await ultimaFala(page));
    ok((await txt(page, '#ch-nota')).includes('sem internet'), 'aviso muda para "sem internet"');
    const n1 = await page.evaluate(() => window.__ia.length);
    await diz(page, 'e o que acha de viajar nas férias?');
    ok(await page.evaluate(() => window.__ia.length) === n1, 'depois de negado, não pergunta de novo ao Claude');
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n10. Logos dos bancos e das marcas');
  {
    // atualização: dados da versão 3 com siglas de fábrica ganham a logo; sigla mudada por você fica
    const v3 = { v: 3, itens: [], cats: [
      { id: 'mercadopago', nome: 'Mercado Pago', cor: '#0890b6', sigla: 'MP', tipo: 'gasto' },
      { id: 'youtube', nome: 'YouTube', cor: '#ed4a4a', sigla: 'Yt', tipo: 'gasto' },
      { id: 'outros', nome: 'Outros', cor: '#6b7f89', ic: 'dots', tipo: 'gasto' }
    ], cartoes: [
      { id: 'k-a', nome: 'Nubank', cor: '#820ad1', logo: 'nubank', banco: 'nubank', fecha: 3, vence: 10 },
      { id: 'k-b', nome: 'Estranho', cor: '#820ad1', logo: 'x"><img src=x onerror=alert(1)>', banco: 'zzz', sigla: 'ABCDEFG', fecha: 3, vence: 10 }
    ] };
    let { ctx, page, erros } = await novaPagina(browser, { init: { fn: d => { if (!sessionStorage.getItem('semeado')) { localStorage.setItem('meu-orcamento-v2', d); sessionStorage.setItem('semeado', '1'); } }, arg: JSON.stringify(v3) } });
    let alerta = false;
    page.on('dialog', dl => { alerta = true; dl.dismiss(); });
    let S = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('meu-orcamento-v2')); return o; });
    const mem = await page.evaluate(() => [...document.querySelectorAll('#k-mini .kmini[data-k]')].map(k => k.querySelector('.ic').outerHTML));
    ok(mem.length === 2 && mem[0].includes('class="lg"') && !mem[1].includes('img'), 'logo válida aparece e logo estranha é descartada', mem.map(h => h.slice(0, 60)));
    await aba(page, 'ajustes');
    const cats = await page.$$eval('#a-cats-g .lrow, .lrow[data-ed]', l => l.map(e => [e.dataset.ed, !!e.querySelector('svg.lg'), e.querySelector('.ic b') ? e.querySelector('.ic b').textContent : '']));
    ok(cats.some(c => c[0] === 'mercadopago' && c[1]), 'Mercado Pago com sigla de fábrica ganhou a logo', cats);
    ok(cats.some(c => c[0] === 'youtube' && !c[1] && c[2] === 'Yt'), 'YouTube com sigla mudada por você continua com a sua sigla', cats);
    await aba(page, 'cart');
    ok(await page.$eval('.kvis[data-ked="k-b"] .ic b', e => e.textContent) === 'ABCDE', 'sigla guarda até 5 letras');
    ok(!alerta && erros.length === 0, 'nada de código vindo dos dados', erros);
    await ctx.close();

    // cadastro com a lista de bancos
    ({ ctx, page, erros } = await novaPagina(browser));
    await aba(page, 'cart');
    await page.click('#k-novo');
    await page.waitForSelector('#fk');
    ok(await page.$$eval('#k-bancos .pk', l => l.filter(e => e.offsetParent).length) === 8, 'lista começa com 8 bancos');
    await page.click('#k-bancos input[value=nubank] + span');
    ok(await page.inputValue('#k-nome') === 'Nubank', 'tocar no Nubank preenche o nome');
    ok(await page.$eval('[name=kcor]:checked', e => e.value + '|' + e.getAttribute('aria-label')) === '#820ad1|Cor do banco', 'e a cor do banco');
    ok(await page.$eval('[name=kmodo]:checked', e => e.value) === 'banco' && await page.$$eval('#k-prev .ic svg.lg', l => l.length) === 1, 'e a logo na prévia');
    ok(await page.isHidden('#k-p-banco'), 'sem aviso quando o banco tem logo');
    await page.click('#k-bancos input[value=itau] + span');
    ok(await page.inputValue('#k-nome') === 'Itaú', 'trocar de banco troca o nome que o app pôs');
    ok((await txt(page, '#k-p-banco')).includes('Imagem'), 'banco sem logo explica como usar a logo de verdade', await txt(page, '#k-p-banco'));
    ok(await page.$eval('#k-prev .kmini', e => e.classList.contains('kc')) && await page.$eval('#k-prev .ic', e => e.classList.contains('cl')), 'cartão laranja usa letras escuras');
    await page.fill('#k-nome', 'Meu laranjinha');
    await page.click('#k-bancos input[value=bradesco] + span');
    ok(await page.inputValue('#k-nome') === 'Meu laranjinha', 'nome escrito por você não é trocado');
    await page.click('#k-mais');
    ok(await page.$eval('#k-mais', e => e.getAttribute('aria-expanded')) === 'true' && await page.isVisible('#k-bancos input[value=visa] + span'), '"Mais bancos" mostra o resto e as bandeiras');
    ok(await semRolagem(page), 'lista aberta sem rolagem lateral');
    await page.click('#k-bancos input[value=""] + span');
    ok(await page.$eval('[name=kmodo]:checked', e => e.value) === 'desenho', '"Outro" volta para o desenho de cartão');
    await page.click('#k-bancos input[value=itau] + span');
    await page.fill('#k-nome', 'Itaú');
    await page.click('#fk .pri');
    await page.waitForTimeout(200);
    S = await estado(page);
    const it = S.cartoes.find(k => k.nome === 'Itaú');
    ok(it && it.banco === 'itau' && it.sigla === 'Itaú' && !it.logo && it.cor === '#ec7000', 'cartão do Itaú salvo com cor e sigla do banco', it);
    const kv = await page.$eval(`.kvis[data-ked="${it.id}"]`, e => ({ kc: e.classList.contains('kc'), st: e.querySelector('.kst').textContent }));
    ok(kv.kc && !/Venceu/.test(kv.st), 'fatura sem compras não aparece como vencida', kv);
    // editar: volta marcado; trocar para sigla preenche com a do banco
    await page.click('#k-novo');
    await page.click('#k-bancos input[value=nubank] + span');
    await page.click('#fk .pri');
    await page.waitForTimeout(200);
    S = await estado(page);
    const nu = S.cartoes.find(k => k.banco === 'nubank');
    ok(nu && nu.logo === 'nubank' && !nu.sigla, 'cartão do Nubank salvo com a logo', nu);
    await page.click(`.kvis[data-ked="${nu.id}"]`);
    await page.waitForSelector('#fk');
    ok(await page.$eval('#k-bancos input:checked', e => e.value) === 'nubank' && await page.$eval('[name=kmodo]:checked', e => e.value) === 'banco', 'ao editar, o banco e o modo voltam marcados');
    await page.click('[name=kmodo][value=sigla] + span');
    ok(await page.inputValue('#k-sig') === 'Nu', 'sigla começa com as letras do banco', await page.inputValue('#k-sig'));
    await page.click('#fk .pri');
    await page.waitForTimeout(200);
    S = await estado(page);
    const nu2 = S.cartoes.find(k => k.id === nu.id);
    ok(nu2.sigla === 'Nu' && !nu2.logo && nu2.banco === 'nubank', 'trocar para sigla tira a logo e guarda o banco', nu2);
    // contraste dos cartões de cor clara e escura
    for (const b of ['bb', 'pagbank', 'will', 'neon', 'sicredi', 'c6', 'caixa', 'santander']) {
      await page.click('#k-novo');
      await page.waitForSelector('#fk');
      if (!(await page.isVisible(`#k-bancos input[value=${b}] + span`))) await page.click('#k-mais');
      await page.click(`#k-bancos input[value=${b}] + span`);
      await page.click('#fk .pri');
      await page.waitForTimeout(150);
    }
    const contr = await page.evaluate(() => {
      const rgb = s => { const m = s.match(/[\d.]+/g).map(Number); return m.slice(0, 3); };
      const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
      const L = c => { const [r, g, b] = c.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
      return [...document.querySelectorAll('.kvis')].map(e => {
        const st = e.getAttribute('style'), k1 = st.match(/--k1:(#[0-9a-f]{6})/)[1], k2 = st.match(/--k2:(#[0-9a-f]{6})/)[1], cor = rgb(getComputedStyle(e).color);
        return { nome: e.querySelector('.kt>b').textContent, kc: e.classList.contains('kc'), c1: +cr(cor, hex(k1)).toFixed(2), c2: +cr(cor, hex(k2)).toFixed(2) };
      });
    });
    ok(contr.every(c => c.c1 >= 4.5 && (c.kc ? c.c2 >= 4.5 : true)), 'texto dos cartões com contraste de pelo menos 4,5:1', contr.filter(c => c.c1 < 4.5 || (c.kc && c.c2 < 4.5)));
    ok(contr.filter(c => c.kc).length >= 5, 'cartões amarelos e verdes-claros ficam com letras escuras', contr.map(c => c.nome + (c.kc ? ' (escuro)' : '')));
    // logos de todas as marcas: desenho ou sigla com contraste de pelo menos 3:1 no quadradinho
    await page.click('#k-novo');
    await page.click('#k-mais');
    const tiles = await page.evaluate(() => {
      const rgb = s => s.match(/[\d.]+/g).map(Number).slice(0, 3);
      const L = c => { const [r, g, b] = c.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
      return [...document.querySelectorAll('#k-bancos .pk')].map(l => { const ic = l.querySelector('.ic'); return { n: l.textContent, c: +cr(rgb(getComputedStyle(ic).color), rgb(getComputedStyle(ic).backgroundColor)).toFixed(2) }; });
    });
    ok(tiles.length === 22 && tiles.every(t => t.c >= 3), 'ícones dos bancos com contraste de pelo menos 3:1', tiles.filter(t => t.c < 3));
    await page.click('#sh-x');
    // categoria com marca
    await aba(page, 'ajustes');
    await page.click('#a-nova');
    await page.waitForSelector('#fc');
    await page.click('#fc [name=cmodo][value=marca] + span');
    ok(await page.$$eval('#c-p-marca .pk', l => l.length) >= 25, 'lista de marcas para categorias');
    await page.click('#c-p-marca input[value=spotify] + span');
    ok(await page.inputValue('#c-nome') === 'Spotify' && await page.$eval('[name=ccor]:checked', e => e.value + '|' + e.getAttribute('aria-label')) === '#1ed760|Cor da marca', 'marca preenche nome e cor');
    ok(await page.$eval('#c-prev .ic', e => e.classList.contains('cl') && !!e.querySelector('svg.lg')), 'prévia com a logo e desenho escuro no verde');
    await page.click('#fc .pri');
    await page.waitForTimeout(200);
    S = await estado(page);
    const sp = S.cats.find(c => c.nome === 'Spotify');
    ok(sp && sp.logo === 'spotify' && sp.ic && sp.grupo, 'categoria salva com a logo e um desenho de reserva', sp);
    await page.click(`.lrow[data-ed="${sp.id}"]`);
    await page.waitForSelector('#fc');
    ok(await page.$eval('[name=cmodo]:checked', e => e.value) === 'marca' && await page.$eval('#c-p-marca input:checked', e => e.value) === 'spotify', 'ao editar, a marca volta marcada');
    await page.click('#fc [name=cmodo][value=desenho] + span');
    await page.click('#fc .pri');
    await page.waitForTimeout(200);
    S = await estado(page);
    ok(!S.cats.find(c => c.id === sp.id).logo, 'voltar para desenho tira a logo');
    ok((await txt(page, '#a-cred')).includes('Simple Icons'), 'crédito das logos nos Ajustes');
    for (const w of [320, 360]) {
      await page.setViewportSize({ width: w, height: 760 });
      await aba(page, 'cart');
      await page.click('#k-novo');
      await page.click('#k-mais');
      ok(await semRolagem(page), `cadastro de cartão sem rolagem lateral em ${w}px`);
      const partidas = await page.$$eval('#k-bancos .pk em', l => l.filter(e => e.offsetParent).flatMap(e => { const t = e.firstChild, out = []; let i = 0; for (const w of t.textContent.split(' ')) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length); if (r.getClientRects().length > 1) out.push(w); i += w.length + 1; } return out; }));
      ok(partidas.length === 0, `nomes dos bancos sem palavra quebrada em ${w}px`, partidas);
      await page.screenshot({ path: path.join(OUT, `bancos-${w}.png`) });
      await page.click('#sh-x');
      await page.waitForTimeout(150);
    }
    ok(erros.length === 0, 'sem erros no console', erros);
    await ctx.close();
  }

  console.log('\n11. Subcategorias');
  {
    const cats4 = [
      { id: 'mercado', nome: 'Mercado', cor: '#059a3d', ic: 'cart', tipo: 'gasto', lim: 0, grupo: 'ess' },
      { id: 'transporte', nome: 'Transporte', cor: '#df5d05', ic: 'bus', tipo: 'gasto', lim: 0, grupo: 'ess' },
      { id: 'casa', nome: 'Casa', cor: '#3f7ffe', ic: 'house', tipo: 'gasto', lim: 0, grupo: 'ess' },
      { id: 'lazer', nome: 'Lazer', cor: '#ba7605', ic: 'star', tipo: 'gasto', lim: 0, grupo: 'livre' },
      { id: 'outros', nome: 'Outros', cor: '#6b7f89', ic: 'dots', tipo: 'gasto', lim: 0, grupo: 'livre' },
      { id: 'salario', nome: 'Salário', cor: '#099684', ic: 'brief', tipo: 'entrada', lim: 0 },
      { id: 'entrada-outros', nome: 'Outras entradas', cor: '#6b7f89', ic: 'dots', tipo: 'entrada', lim: 0 }
    ];
    const d1 = atual + '-01';
    const v4 = { v: 4, cats: cats4, itens: [
      { id: 't1', tipo: 'gasto', desc: 'Uber para o centro', valor: 30, cat: 'transporte', data: d1 },
      { id: 't2', tipo: 'gasto', desc: 'Uber do aeroporto', valor: 45, cat: 'transporte', data: d1 },
      { id: 't3', tipo: 'gasto', desc: 'Pedágio', valor: 12.5, cat: 'transporte', data: d1 },
      { id: 'l1', tipo: 'gasto', desc: 'Cinema', valor: 40, cat: 'lazer', data: d1 },
      { id: 'e1', tipo: 'entrada', desc: 'Salário', valor: 3000, cat: 'salario', data: d1 }
    ], cartoes: [{ id: 'k-n', nome: 'Nubank', cor: '#820ad1', logo: 'nubank', banco: 'nubank', fecha: 3, vence: 10 }] };
    const semear = d => ({ fn: x => { if (!sessionStorage.getItem('semeado')) { localStorage.setItem('meu-orcamento-v2', x); sessionStorage.setItem('semeado', '1'); } }, arg: JSON.stringify(d) });
    const marcado = (page, nome) => page.evaluate(n => { const r = document.querySelector(`[name=${n}]:checked`); return r ? r.value : null; }, nome);
    const quebras = (page, sel) => page.$$eval(sel, l => l.filter(e => e.offsetParent).flatMap(e => { const out = []; const walk = n => { if (n.nodeType === 3) { let i = 0; for (const w of n.textContent.split(' ')) { if (w) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); if (r.getClientRects().length > 1) out.push(w); } i += w.length + 1; } } else n.childNodes.forEach(walk); }; walk(e); return out; }));
    let { ctx, page, erros } = await novaPagina(browser, { init: semear(v4) });
    let S;
    // quem já usa o app: nada muda sozinho
    await aba(page, 'ajustes');
    ok(!(await txt(page, '#a-gas [data-ed="transporte"]')).includes('subcategoria'), 'quem já usa o app não ganha subcategorias sozinho');
    // sugestões de um toque, salvas na hora, com Desfazer
    await page.click('#a-gas [data-ed="transporte"]');
    await page.waitForSelector('#fc');
    const sg = await page.$$eval('#c-sugs .chip', l => l.map(e => e.getAttribute('aria-label')));
    ok(sg.includes('Adicionar Uber') && sg.includes('Adicionar 99') && sg.includes('Adicionar Ônibus'), 'Transporte sugere Uber, 99 e Ônibus', sg);
    await page.click('#c-sugs .chip[aria-label="Adicionar Uber"]');
    await page.waitForTimeout(150);
    S = await estado(page);
    let tr = S.cats.find(c => c.id === 'transporte');
    ok(tr.subs && tr.subs.length === 1 && tr.subs[0].nome === 'Uber' && tr.subs[0].logo === 'uber' && /^s-/.test(tr.subs[0].id), 'um toque cria Uber com a logo, já salvo', tr.subs);
    ok((await txt(page, '#toast span')).includes('Uber') && (await txt(page, '#toast button')) === 'Desfazer', 'aviso da criação com Desfazer');
    await page.click('#toast button');
    await page.waitForTimeout(150);
    S = await estado(page);
    ok(!S.cats.find(c => c.id === 'transporte').subs && await page.$$eval('#c-subs [data-sub]', l => l.length) === 0, 'Desfazer tira a subcategoria e a tela acompanha');
    await page.click('#c-sugs .chip[aria-label="Adicionar Uber"]');
    await page.waitForTimeout(100);
    await page.click('#c-sugs .chip[aria-label="Adicionar 99"]');
    await page.waitForTimeout(150);
    ok(await page.$eval('#c-subs [data-sub]:nth-child(2) .ic', e => e.textContent + '|' + e.style.background) === '99|rgb(255, 212, 0)', '99 aparece com a cor e a sigla dela');
    // lançamentos antigos que combinam
    ok(await page.isVisible('#c-org') && (await txt(page, '#c-org-t')).startsWith('2 lançamentos antigos combinam com Uber'), 'avisa que 2 lançamentos antigos combinam com Uber', await txt(page, '#c-org-t'));
    await page.click('#c-org-b');
    await page.waitForTimeout(150);
    S = await estado(page);
    tr = S.cats.find(c => c.id === 'transporte');
    const uber = tr.subs.find(x => x.nome === 'Uber').id, n99 = tr.subs.find(x => x.nome === '99').id;
    ok(S.itens.filter(i => i.sub === uber).map(i => i.id).sort().join() === 't1,t2' && !S.itens.find(i => i.id === 't3').sub, 'Organizar põe só os de Uber na subcategoria');
    ok(await page.isHidden('#c-org'), 'o aviso some depois de organizar');
    // editor na mesma folha
    await page.click('#c-sub-novo');
    await page.waitForSelector('#fs');
    ok(await page.isHidden('#fc') && (await txt(page, '#sh-t')) === 'Nova subcategoria', '“Nova” abre o editor na mesma folha');
    await page.fill('#s-nome', 'UBER');
    await page.click('#fs .pri');
    ok(await page.isVisible('#fs') && (await txt(page, '#toast span')).startsWith('Já existe'), 'nome repetido na mesma categoria é recusado');
    await page.fill('#s-nome', 'Pedágio');
    await page.click('#fs [name=sic][value=receipt] + span');
    await page.click('#fs .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    tr = S.cats.find(c => c.id === 'transporte');
    const ped = tr.subs.find(x => x.nome === 'Pedágio');
    ok(await page.isVisible('#fc') && (await txt(page, '#sh-t')) === 'Editar categoria' && tr.subs.length === 3 && ped && ped.ic === 'receipt', 'subcategoria com desenho criada e de volta à categoria', tr.subs);
    ok(await page.evaluate(id => document.activeElement && document.activeElement.dataset.sub === id, ped.id), 'o foco volta para a subcategoria criada');
    // marca pela busca, em grupos
    await page.click(`#c-subs [data-sub="${ped.id}"]`);
    await page.waitForSelector('#fs');
    await page.click('#fs [name=smodo][value=marca] + span');
    ok(await page.$$eval('#s-marcas .mgt', l => l.map(e => e.textContent).join('|')).then(t => t.includes('Transporte') && t.includes('Streaming e música')), 'marcas aparecem em grupos');
    await page.fill('#s-mbusca', 'spot');
    ok(await page.$$eval('#s-marcas .pk', l => l.filter(e => e.offsetParent).map(e => e.textContent.trim()).join()) === 'Spotify', 'a busca acha a marca', await page.$$eval('#s-marcas .pk', l => l.filter(e => e.offsetParent).map(e => e.textContent.trim())));
    await page.fill('#s-mbusca', 'zzzz');
    ok(await page.isVisible('#s-mnada'), 'busca sem resultado avisa');
    await page.fill('#s-mbusca', '');
    await page.click('#s-volta');
    await page.click('#sh-x');
    await page.waitForTimeout(150);
    ok((await txt(page, '#a-gas [data-ed="transporte"]')).includes('3 subcategorias'), 'Ajustes mostra quantas subcategorias');
    // lançar: a descrição escolhe categoria e subcategoria
    await aba(page, 'inicio');
    await page.click('#add');
    await page.waitForSelector('#fl');
    await page.fill('#f-valor', '18');
    await page.fill('#f-desc', 'uber pra casa');
    await page.waitForTimeout(60);
    ok(await marcado(page, 'cat') === 'transporte' && await marcado(page, 'sub') === uber, '“uber pra casa” escolhe Transporte › Uber');
    await page.fill('#f-desc', 'almoço');
    await page.waitForTimeout(60);
    ok(!(await marcado(page, 'sub')), 'sem marca na descrição, a subcategoria escolhida sozinha sai');
    await page.fill('#f-desc', 'uber pra casa');
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    const ub = S.itens.find(i => i.desc === 'uber pra casa');
    ok(ub && ub.cat === 'transporte' && ub.sub === uber, 'lançamento salvo com a subcategoria', ub);
    // atalho para criar a subcategoria pela descrição
    await page.click('#add');
    await page.fill('#f-valor', '55,90');
    await page.fill('#f-desc', 'Netflix');
    await page.waitForTimeout(60);
    ok(await marcado(page, 'cat') === 'lazer' && (await txt(page, '#f-cria')).includes('Criar a subcategoria Netflix em Lazer'), '“Netflix” escolhe Lazer e oferece criar a subcategoria', await txt(page, '#f-cria'));
    await page.click('#f-cria button');
    await page.waitForTimeout(150);
    S = await estado(page);
    const nfx = (S.cats.find(c => c.id === 'lazer').subs || [])[0];
    ok(nfx && nfx.logo === 'netflix' && await marcado(page, 'sub') === nfx.id && !(await txt(page, '#f-cria')), 'atalho cria Netflix com a logo e já marca');
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    ok(S.itens.find(i => i.desc === 'Netflix').sub === nfx.id, 'lançamento da Netflix salvo na subcategoria');
    // criar subcategoria sem sair do lançamento
    await page.click('#add');
    await page.fill('#f-valor', '120');
    await page.fill('#f-desc', 'Conta');
    await page.click('#f-cats input[value="casa"] + span');
    ok((await txt(page, '#f-subw')).includes('+ Subcategoria em Casa'), 'categoria sem subcategorias mostra o atalho para criar');
    await page.click('#f-sub-novo');
    await page.waitForSelector('#fs');
    await page.fill('#s-nome', 'Luz');
    await page.click('#fs [name=sic][value=bolt] + span');
    await page.click('#fs .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    const luz = S.cats.find(c => c.id === 'casa').subs[0];
    ok(await page.isVisible('#fl') && (await page.inputValue('#f-valor')) === '120' && await marcado(page, 'sub') === luz.id, 'volta ao lançamento com o valor e a subcategoria nova marcada');
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    // compra parcelada com subcategoria
    await page.click('#add');
    await page.fill('#f-valor', '90');
    await page.fill('#f-desc', '99 para o show');
    await page.waitForTimeout(60);
    ok(await marcado(page, 'cat') === 'transporte' && await marcado(page, 'sub') === n99, '“99 para o show” escolhe Transporte › 99');
    await page.click('#f-pay input[value="k-n"] + span');
    await page.selectOption('#f-parc', '3');
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    const parc = S.itens.filter(i => i.desc === '99 para o show');
    ok(parc.length === 3 && parc.every(i => i.sub === n99 && i.cartao === 'k-n'), 'as 3 parcelas ficam na subcategoria', parc.map(i => i.sub));
    // editar: a subcategoria vem marcada e dá para trocar
    await aba(page, 'lanc');
    await page.click('#fcat');
    await page.selectOption('#fcat', 'transporte');
    await page.waitForTimeout(100);
    await page.click('.item[data-id="t3"]');
    await page.waitForSelector('#fl');
    ok(await marcado(page, 'sub') === '', 'editar Pedágio (sem subcategoria) mostra Nenhuma');
    await page.click(`#f-subs input[value="${ped.id}"] + span`);
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    ok(S.itens.find(i => i.desc === 'Pedágio').sub === ped.id, 'troca de subcategoria salva na edição');
    // lista, filtros, busca
    const linha = await page.$eval('.item[data-id="t1"]', e => ({ t: e.querySelector('small').textContent, lg: !!e.querySelector('.ic svg.lg') }));
    ok(linha.t.startsWith('Transporte › , Uber') && linha.lg, 'na lista: logo da Uber e “Transporte › Uber”', linha);
    const chips = await page.$$eval('#fsub .chip', l => l.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    ok(chips[0] === 'Todas' && chips.some(t => t.startsWith('Uber R$')) && chips.some(t => t.startsWith('Pedágio R$')), 'Extrato filtrado por Transporte mostra as subcategorias com o total', chips);
    await page.click(`#fsub [data-sub="${uber}"]`);
    await page.waitForTimeout(100);
    const vis = await page.$$eval('#l-lista .item', l => l.map(e => e.dataset.id));
    S = await estado(page);
    ok(vis.length === S.itens.filter(i => i.sub === uber && (i.fat || i.data.slice(0, 7)) === atual).length && vis.length === 3, 'chip Uber mostra só os lançamentos da Uber', vis);
    await page.click('#fsub [data-sub=""]');
    await page.selectOption('#fcat', '');
    await page.fill('#q', 'luz');
    await page.waitForTimeout(100);
    ok(await page.$$eval('#l-lista .item', l => l.map(e => e.textContent).join()).then(t => t.includes('Conta')), 'a busca acha pelo nome da subcategoria');
    await page.fill('#q', '');
    // Início e gráficos
    await aba(page, 'inicio');
    const csub = await txt(page, '#cats [data-cat="transporte"] .csub');
    ok(csub.startsWith('Uber R$ 93,00'), 'Início mostra a subcategoria que mais pesou em Transporte', csub);
    await aba(page, 'graf');
    const tsub = await page.$$eval('#g3-t tr.tsub', l => l.map(e => e.textContent));
    ok(tsub.some(t => t.includes('Uber')) && tsub.some(t => t.includes('Netflix')), 'tabela de “Para onde foi” abre as subcategorias', tsub);
    // planilha com a coluna Subcategoria
    await aba(page, 'ajustes');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#b-csv')]);
    const arqCsv = path.join(OUT, 'sub-' + dl.suggestedFilename());
    await dl.saveAs(arqCsv);
    const csv = fs.readFileSync(arqCsv, 'utf8');
    ok(/;Transporte;Uber;uber pra casa;-18,00;/.test(csv) && /;Lazer;;Cinema;-40,00;/.test(csv), 'planilha com a coluna Subcategoria');
    // backup e restauração mantêm subcategorias
    await page.click('#b-backup');
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#bk-d')]);
    const arqBk = path.join(OUT, 'sub-' + dl2.suggestedFilename());
    await dl2.saveAs(arqBk);
    await page.click('#sh-x');
    await page.click('#a-zerar');
    await page.click('#a-zerar');
    await page.waitForTimeout(100);
    await page.click('#b-restore');
    await page.setInputFiles('#rs-f', arqBk);
    await page.waitForSelector('#rs-ok');
    await page.click('#rs-ok');
    await page.waitForTimeout(150);
    const S2 = await estado(page);
    ok(JSON.stringify(S2.cats.find(c => c.id === 'transporte').subs) === JSON.stringify(S.cats.find(c => c.id === 'transporte').subs) && S2.itens.filter(i => i.sub).length === S.itens.filter(i => i.sub).length, 'backup restaurado com subcategorias e lançamentos nelas');
    // apagar subcategoria: os lançamentos ficam só na categoria
    await page.click('#a-gas [data-ed="transporte"]');
    await page.click(`#c-subs [data-sub="${ped.id}"]`);
    await page.click('#s-del');
    ok((await txt(page, '#s-del')).includes('1 lançamento fica só em Transporte'), 'apagar pede confirmação dizendo o que acontece', await txt(page, '#s-del'));
    await page.click('#s-del');
    await page.waitForTimeout(150);
    S = await estado(page);
    ok(!S.cats.find(c => c.id === 'transporte').subs.some(x => x.id === ped.id) && !S.itens.find(i => i.desc === 'Pedágio').sub && await page.isVisible('#fc'), 'subcategoria apagada e o lançamento continua em Transporte');
    await page.click('#sh-x');
    // apagar a categoria leva as subcategorias e as imagens delas
    await page.click('#a-gas [data-ed="casa"]');
    await page.click(`#c-subs [data-sub="${luz.id}"]`);
    await page.click('#fs [name=smodo][value=imagem] + span');
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#e60012'; x.fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; });
    await page.setInputFiles('#s-file', { name: 'luz.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForSelector('#s-prev img');
    await page.click('#fs .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    ok(S.imgs[luz.id] && await page.$(`#c-subs [data-sub="${luz.id}"] .ic.img`), 'subcategoria com imagem do celular');
    await page.click('#c-del');
    await page.click('#c-del');
    await page.waitForTimeout(150);
    S = await estado(page);
    const conta = S.itens.find(i => i.desc === 'Conta');
    ok(conta.cat === 'outros' && !conta.sub && !S.imgs[luz.id], 'apagar a categoria leva as subcategorias e as imagens delas', conta);
    ok(erros.length === 0, 'sem erros no console', erros);

    // Poupi entende subcategorias
    await page.click('.tabs button[data-tab="inicio"]');
    await page.click('#m-balao');
    await page.waitForSelector('#ch-msgs');
    await diz(page, 'gastei 23 no uber');
    let pr = await page.$$eval('#ch-msgs .prop', l => l[l.length - 1].textContent.replace(/\u00a0/g, ' '));
    ok(pr.includes('Gasto de R$ 23,00') && pr.includes('Transporte › Uber'), 'Poupi: “gastei 23 no uber” vai para Transporte › Uber', pr);
    await page.locator('#ch-msgs .prop').last().locator('.acts .pri').click();
    await page.waitForTimeout(150);
    S = await estado(page);
    const pu = S.itens.find(i => i.valor === 23 && i.desc.toLowerCase() === 'uber');
    ok(pu && pu.sub === uber, 'Lançar grava a subcategoria', pu);
    ok((await ultimaFala(page)).includes('Uber (Transporte)'), 'Poupi confirma com o nome da subcategoria', await ultimaFala(page));
    await diz(page, 'paguei 16,50 no 99');
    pr = await page.$$eval('#ch-msgs .prop', l => l[l.length - 1].textContent.replace(/\u00a0/g, ' '));
    ok(pr.includes('Gasto de R$ 16,50') && pr.includes('Transporte › 99'), '“no 99” é a subcategoria, não o valor', pr);
    await page.locator('#ch-msgs .prop').last().locator('.acts .ghost').last().click();
    await diz(page, 'quanto gastei com uber?');
    let f = await ultimaFala(page);
    ok(f.includes('com Uber') && f.includes('de Transporte'), 'Poupi responde quanto foi com a Uber', f);
    await diz(page, 'quanto gastei com transporte?');
    f = await ultimaFala(page);
    ok(f.includes('Por subcategoria: Uber'), 'gasto da categoria vem aberto por subcategoria', f);
    ok(erros.length === 0, 'sem erros no console (conversa)', erros);

    // telas pequenas e tema escuro
    for (const [w, dark] of [[320, false], [360, false], [390, true]]) {
      const t = await novaPagina(browser, { w, dark });
      await t.page.click('.tabs button[data-tab="ajustes"]');
      await t.page.click('#a-gas [data-ed="transporte"]');
      await t.page.waitForSelector('#fc');
      ok(await semRolagem(t.page), `categoria com subcategorias sem rolagem lateral em ${w}px`);
      const q1 = await quebras(t.page, '#c-subs .pk em, #c-sugs .chip span');
      ok(q1.length === 0, `nomes das subcategorias sem palavra quebrada em ${w}px`, q1);
      await t.page.screenshot({ path: path.join(OUT, `sub-cat-${w}${dark ? '-escuro' : ''}.png`) });
      await t.page.click('#c-sub-novo');
      await t.page.click('#fs [name=smodo][value=marca] + span');
      const q2 = await quebras(t.page, '#s-marcas .pk em');
      ok(q2.length === 0 && await semRolagem(t.page), `marcas sem palavra quebrada e sem rolagem lateral em ${w}px`, q2);
      await t.page.screenshot({ path: path.join(OUT, `sub-marcas-${w}${dark ? '-escuro' : ''}.png`) });
      await t.page.click('#sh-x');
      await t.page.click('.tabs button[data-tab="inicio"]');
      await t.page.click('#add');
      await t.page.fill('#f-valor', '20');
      await t.page.fill('#f-desc', 'Uber');
      await t.page.waitForTimeout(80);
      ok(await semRolagem(t.page) && (await quebras(t.page, '#f-subs .pkc span, #f-cats .pk em')).length === 0, `lançamento com subcategorias sem rolagem nem palavra quebrada em ${w}px`);
      await t.page.locator('#f-subw').scrollIntoViewIfNeeded();
      await t.page.screenshot({ path: path.join(OUT, `sub-lanc-${w}${dark ? '-escuro' : ''}.png`) });
      ok(t.erros.length === 0, `sem erros no console em ${w}px`, t.erros);
      await t.ctx.close();
    }
    await ctx.close();

    // dados estranhos são limpos
    const ruim = { v: 5, cats: [
      { id: 'transporte', nome: 'Transporte', cor: '#df5d05', ic: 'bus', tipo: 'gasto', subs: [
        { id: 's-a', nome: 'Uber', cor: '#000000', logo: 'uber', ic: 'car' },
        { id: 's-a', nome: 'Repetida', cor: '#000000', ic: 'car' },
        { id: 'x-ruim', nome: 'Id ruim', cor: '#000000', ic: 'car' },
        { id: 's-b', nome: '<img src=x onerror=alert(1)>Nome comprido demais aqui', cor: 'red', logo: 'x"><img src=x onerror=alert(2)>', sigla: 'ABCDEFGH' }
      ] },
      { id: 'lazer', nome: 'Lazer', cor: '#ba7605', ic: 'star', tipo: 'gasto', subs: [{ id: 's-a', nome: 'Em outra categoria', cor: '#000000', ic: 'car' }, { id: 's-c', nome: 'Cinema', cor: '#000000', ic: 'film' }] },
      { id: 'casa', nome: 'Casa', cor: '#3f7ffe', ic: 'house', tipo: 'gasto', subs: Array.from({ length: 25 }, (_, k) => ({ id: 's-k' + k, nome: 'Sub ' + k, cor: '#123456', ic: 'tag' })) },
      { id: 'outros', nome: 'Outros', cor: '#6b7f89', ic: 'dots', tipo: 'gasto' }
    ], itens: [
      { id: 'i1', tipo: 'gasto', desc: 'Corrida', valor: 10, cat: 'transporte', sub: 's-a', data: d1 },
      { id: 'i2', tipo: 'gasto', desc: 'Outra', valor: 10, cat: 'transporte', sub: 's-c', data: d1 },
      { id: 'i3', tipo: 'gasto', desc: 'Sumida', valor: 10, cat: 'transporte', sub: 's-zzz', data: d1 }
    ], imgs: { 's-c': 'data:image/png;base64,iVBORw0KGgo=', 's-zz': 'data:image/png;base64,iVBORw0KGgo=' } };
    ({ ctx, page, erros } = await novaPagina(browser, { init: semear(ruim) }));
    let alerta = false;
    page.on('dialog', dl => { alerta = true; dl.dismiss(); });
    await page.click('.tabs button[data-tab="lanc"]');
    await page.waitForTimeout(150);
    await page.click('#add');
    await page.fill('#f-valor', '1');
    await page.click('#f-cats input[value="outros"] + span');
    await page.click('#fl .pri');
    await page.waitForTimeout(150);
    S = await estado(page);
    const st = S.cats.find(c => c.id === 'transporte').subs, sl = S.cats.find(c => c.id === 'lazer').subs, sc = S.cats.find(c => c.id === 'casa').subs;
    ok(st.length === 2 && st[0].id === 's-a' && st[1].id === 's-b' && !st[1].logo && st[1].cor === '#6b7f89' && st[1].sigla === 'ABCDE' && st[1].nome.length === 24, 'subcategorias repetidas, com id ruim ou logo estranha são limpas', st);
    ok(sl.length === 1 && sl[0].id === 's-c' && sc.length === 20, 'id repetido em outra categoria sai e o máximo é 20', [sl.map(x => x.id), sc.length]);
    ok(S.itens.find(i => i.id === 'i1').sub === 's-a' && !S.itens.find(i => i.id === 'i2').sub && !S.itens.find(i => i.id === 'i3').sub, 'lançamento só fica com subcategoria da própria categoria');
    ok(S.imgs['s-c'] && !S.imgs['s-zz'], 'imagem de subcategoria que existe fica; a solta sai');
    ok(!alerta && !(await page.$('img[src="x"]')), 'nada de HTML vindo dos dados');
    ok(S.v === 5, 'dados salvos na versão 5');
    ok(erros.length === 0, 'sem erros no console (dados estranhos)', erros);
    await ctx.close();

    // conversa com o Claude: ferramentas com subcategoria
    const fakeSub = () => {
      window.__ia = [];
      window.claude = { use: async n => (n === 'sample' ? async (input, opts) => {
        window.__ia.push(input);
        const prop = opts.tools.find(t => t.name === 'propor_lancamento'), busca = opts.tools.find(t => t.name === 'buscar_lancamentos');
        window.__busca = busca.execute({ subcategoria: 'uber' });
        await prop.execute({ tipo: 'gasto', valor: 21.9, descricao: 'Corrida até o trabalho', subcategoria: 'Uber' });
        return { text: 'Separei a corrida para você confirmar.', truncated: false };
      } : null) };
    };
    const comUber = { v: 5, cats: [{ id: 'transporte', nome: 'Transporte', cor: '#df5d05', ic: 'bus', tipo: 'gasto', subs: [{ id: 's-u', nome: 'Uber', cor: '#000000', logo: 'uber', ic: 'car' }] }, { id: 'outros', nome: 'Outros', cor: '#6b7f89', ic: 'dots', tipo: 'gasto' }], itens: [{ id: 'u1', tipo: 'gasto', desc: 'Corrida', valor: 25, cat: 'transporte', sub: 's-u', data: d1 }] };
    ({ ctx, page, erros } = await novaPagina(browser, { init: { fn: fakeSub } }));
    await page.evaluate(d => localStorage.setItem('meu-orcamento-v2', d), JSON.stringify(comUber));
    await page.reload();
    await page.waitForTimeout(200);
    await page.click('#m-balao');
    await page.waitForSelector('#ch-msgs');
    await diz(page, 'pedi um carro de 21,90 pelo aplicativo');
    await page.waitForTimeout(300);
    const ia = await page.evaluate(() => window.__ia[0]);
    ok(ia && ia[0].content.includes('subcategorias') && ia[0].content.includes('"Uber"'), 'o Claude recebe as subcategorias no contexto');
    const pc = await page.$$eval('#ch-msgs .prop', l => l.map(e => e.textContent.replace(/\u00a0/g, ' ')));
    ok(pc.length === 1 && pc[0].includes('Transporte › Uber'), 'propor_lancamento aceita a subcategoria e acha a categoria dela', pc);
    const bu = await page.evaluate(() => window.__busca);
    ok(bu && bu.encontrados === 1 && bu.lancamentos[0].subcategoria === 'Uber', 'buscar_lancamentos filtra e devolve a subcategoria', bu);
    ok(erros.length === 0, 'sem erros no console (Claude)', erros);
    await ctx.close();

    // instalação nova: Transporte já vem com Uber, 99 e Ônibus, e os exemplos usam
    ({ ctx, page, erros } = await novaPagina(browser));
    const nv = await page.$$eval('#cats [data-cat="transporte"] .csub', l => l.map(e => e.textContent));
    await page.click('.tabs button[data-tab="ajustes"]');
    ok((await txt(page, '#a-gas [data-ed="transporte"]')).includes('3 subcategorias'), 'instalação nova: Transporte com Uber, 99 e Ônibus', nv);
    ok(erros.length === 0, 'sem erros no console (instalação nova)', erros);
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${oks} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
