# Meu orçamento

App de orçamento pessoal para celular: lançamentos de entradas e gastos, categorias e subcategorias com logos, cartões de crédito com faturas e parcelas, limites por mês e por categoria, gráficos, conselheiro de poupança e o Poupi, o cofrinho com quem dá para conversar.

Funciona sem internet. Os dados ficam só no aparelho de quem usa: nada vai para o GitHub nem para outro lugar.

**Abrir e instalar:** https://lumipeyzzz-droid.github.io/meu-orcamento/

No Android, toque em "Instalar o app" no Início (ou no menu ⋮ do Chrome, "Instalar app"). No iPhone, abra no Safari, toque em Compartilhar e em "Adicionar à Tela de Início".

## Como está organizado

| Arquivo | O que é |
|---|---|
| `app.html` | O app inteiro (HTML, CSS e JavaScript). Toda mudança começa aqui. |
| `build.mjs` | Gera `docs/` (o site instalável) e `Meu-orcamento.html` (o app num arquivo só, para usar solto ou como artefato no Claude). |
| `manifest.webmanifest` | Nome, ícones e atalhos do app instalado. |
| `sw.js` | Service worker: guarda o app no aparelho para abrir sem internet e baixa as versões novas. |
| `icones/` | Ícones PNG, gerados por `ferramentas/gera-icones.cjs` a partir do desenho do Poupi. |
| `fontes/` | Inter e Space Grotesk (SIL Open Font License 1.1), embutidas na página. |
| `testes/` | Testes com Playwright: `teste-app.cjs` (o app) e `teste-site.cjs` (instalar, sem internet, atualizar). |
| `docs/` | O site publicado pelo GitHub Pages. É gerado pelo build: não edite à mão. |

## Para publicar uma mudança

1. Edite `app.html`. Se a mudança aparece para quem usa, aumente `VERSAO_APP`.
2. Gere o site e o arquivo: `node build.mjs`
3. Teste: `node testes/teste-app.cjs && node testes/teste-site.cjs`
4. Faça commit e push na `main`, incluindo `docs/`.

O GitHub Pages publica em cerca de um minuto. Quem tem o app instalado vê "Chegou uma versão nova!" com o botão Atualizar na próxima vez que abrir o app com internet. A versão do service worker muda sozinha a cada build (é um resumo do conteúdo), então não há cache para limpar à mão.

Mudou o desenho do Poupi? Rode `node ferramentas/gera-icones.cjs` antes do build.

## Dados e backup

Os dados ficam no navegador de cada aparelho (`localStorage`, chave `meu-orcamento-v2`). Para levar para outro aparelho, ou do artefato do Claude para o app instalado, use Ajustes › Fazer backup num lugar e Ajustes › Restaurar backup no outro.

## Créditos

Logos de bancos e serviços: [Simple Icons](https://simpleicons.org) (CC0). As marcas pertencem aos seus donos, e este app não tem ligação com eles. Fontes: Inter e Space Grotesk, SIL Open Font License 1.1.
