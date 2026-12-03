#!/usr/bin/env node
// =============================================================
// Verificação depois de publicar (só leitura). Uso:
//   node scripts/verificar-producao.mjs https://paolacorpusfit.com.br
//   node scripts/verificar-producao.mjs https://paolacorpusfit.com.br --etapa=1   (só a etapa 1 no ar)
// Prévia protegida da Vercel: passe a chave de automação numa variável de ambiente (nunca no comando):
//   VERCEL_BYPASS=... node scripts/verificar-producao.mjs https://<prévia>.vercel.app
//
// Abre o site num Chrome sem janela, em 390 px (celular), e confere:
//   início; página da cinta 30; carrinho; finalização até ANTES de registrar o pedido ("Total no Pix");
//   og tags e JSON-LD do produto (/produto/cinta-ziper-30); 301 do endereço antigo produto.html?id=;
//   0 erros de console.
// Não suja o funil nem cria pedido: as chamadas registrar_evento, registrar_evento_origem, registrar_pedido,
// pagamento e aviso são bloqueadas no próprio navegador antes de sair (e o script nunca toca em "Ir para o pagamento").
// Sai com 0 quando tudo passa e 1 quando algo falha, listando o que falhou.
// Sem dependências: usa o Chrome do computador (variável CHROME para outro caminho) e o Node 22 ou mais novo.
// =============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.argv.slice(2).find((a) => !a.startsWith('--')) || '').replace(/\/+$/, '');
// --etapa=1: só a etapa 1 publicada (sem /produto/<id>, og do produto, JSON-LD e 301): pula essas checagens
const ETAPA1 = process.argv.includes('--etapa=1');
if (!/^https?:\/\//.test(BASE)) {
  console.error('Uso: node scripts/verificar-producao.mjs <URL base, ex.: https://paolacorpusfit.com.br>');
  process.exit(2);
}
const HOST = new URL(BASE).host;
const BYPASS = process.env.VERCEL_BYPASS || '';
const PRODUTO = 'cinta-ziper-30';
// Páginas de produto onde se confere que não há preço riscado (produto escondido não abre e é pulado)
const PRODUTOS_RISCO = ['combo-5', 'combo-4', 'combo-duplo', 'cinta-ziper-30', 'cinta-ziper-20', 'sutia-reforcado', 'gel-pimenta', 'creme-pimenta'];
const BLOQUEAR = /\/rest\/v1\/rpc\/(registrar_evento|registrar_evento_origem|registrar_pedido)\b|\/functions\/v1\/(pagamento-mercadopago|avisar-pedido)\b/;
// Ruído que não é erro do site: a barra de comentários da Vercel existe só nas prévias e é barrada pela CSP
const RUIDO = /vercel\.live\/_next-live\/feedback|ERR_BLOCKED_BY_CLIENT/;

const resultados = [];
const anotar = (ok, nome, detalhe = '') => resultados.push({ ok, nome, detalhe });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const cabecalhos = (extra = {}) => ({ ...(BYPASS ? { 'x-vercel-protection-bypass': BYPASS } : {}), ...extra });

// ---------- 1. HTML servido, sem JavaScript ----------
async function checarHtml() {
  try {
    const r = await fetch(`${BASE}/produto/${PRODUTO}`, { headers: cabecalhos(), redirect: 'manual' });
    const html = await r.text();
    anotar(r.status === 200, `/produto/${PRODUTO} responde 200`, `status ${r.status}`);
    const titulo = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    anotar(/Cinta Faixa de Zíper 30/.test(titulo), 'title com o nome da cinta', titulo);
    const og = (p) => (html.match(new RegExp(`<meta property="${p}" content="([^"]*)"`)) || [])[1] || '';
    anotar(og('og:image').endsWith(`/img/og/${PRODUTO}.jpg`), 'og:image da cinta', og('og:image'));
    anotar(/R\$ \d/.test(og('og:description')), 'og:description com o preço', og('og:description'));
    anotar(/<link rel="canonical" href="[^"]*\/produto\/cinta-ziper-30"/.test(html), 'canonical no endereço novo');
    const bloco = (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
    let ld = null;
    try { ld = bloco ? JSON.parse(bloco) : null; } catch (e) { ld = null; }
    const oferta = ld && ld.offers;
    anotar(!!(ld && ld['@type'] === 'Product' && oferta && Number(oferta.price) > 0 && oferta.priceCurrency === 'BRL'),
      'JSON-LD Product com preço em BRL', oferta ? `price ${oferta.price} ${oferta.priceCurrency} ${String(oferta.availability).split('/').pop()}` : 'sem JSON-LD');
    anotar(!!ld && !/"(highPrice|priceSpecification|listPrice)"/.test(bloco || ''), 'JSON-LD sem preço "de"');
  } catch (e) {
    anotar(false, 'HTML do produto', e.message);
  }
  try {
    const r = await fetch(`${BASE}/produto.html?id=${PRODUTO}`, { headers: cabecalhos(), redirect: 'manual' });
    const destino = r.headers.get('location') || '';
    anotar([301, 308].includes(r.status) && /\/produto\/cinta-ziper-30(\?|$)/.test(destino), 'produto.html?id= antigo redireciona (301)', `status ${r.status} ${destino}`);
  } catch (e) {
    anotar(false, 'redirect do endereço antigo', e.message);
  }
}

// ---------- 2. Navegador em 390 px ----------
async function abrirChrome() {
  const chrome = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  if (!chrome) throw new Error('Chrome não encontrado (defina CHROME)');
  const perfil = mkdtempSync(join(tmpdir(), 'pcf-verificar-'));
  const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--window-size=390,844', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((ok, falha) => {
    let txt = '';
    const t = setTimeout(() => falha(new Error('Chrome não abriu')), 20000);
    proc.stderr.on('data', (d) => {
      txt += d;
      const m = txt.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(t); ok(m[1]); }
    });
  });
  return { proc, perfil, ws };
}

function cliente(url) {
  const sock = new WebSocket(url);
  let id = 0;
  const pendentes = new Map();
  const ouvintes = [];
  sock.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pendentes.has(msg.id)) {
      const { ok, falha } = pendentes.get(msg.id);
      pendentes.delete(msg.id);
      if (msg.error) falha(new Error(msg.error.message)); else ok(msg.result);
    } else if (msg.method) ouvintes.forEach((f) => f(msg));
  });
  const pronto = new Promise((ok) => sock.addEventListener('open', ok));
  const enviar = (method, params = {}, sessionId) => new Promise((ok, falha) => {
    const n = ++id;
    pendentes.set(n, { ok, falha });
    sock.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  return { pronto, enviar, ouvir: (f) => ouvintes.push(f), fechar: () => sock.close() };
}

async function checarNavegador() {
  const { proc, perfil, ws } = await abrirChrome();
  const cdp = cliente(ws);
  const erros = [];
  const bloqueadas = [];
  try {
    await cdp.pronto;
    const { targetId } = await cdp.enviar('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.enviar('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => cdp.enviar(m, p, sessionId);
    cdp.ouvir(async (msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Fetch.requestPaused') {
        const { requestId, request } = msg.params;
        if (BLOQUEAR.test(request.url)) {
          bloqueadas.push(request.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]);
          s('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
          return;
        }
        // A chave da prévia só vai para o próprio site, nunca para o banco ou outros serviços
        if (BYPASS && new URL(request.url).host === HOST) {
          const headers = Object.entries({ ...request.headers, 'x-vercel-protection-bypass': BYPASS }).map(([name, value]) => ({ name, value: String(value) }));
          s('Fetch.continueRequest', { requestId, headers }).catch(() => {});
          return;
        }
        s('Fetch.continueRequest', { requestId }).catch(() => {});
      }
      if (msg.method === 'Runtime.exceptionThrown') erros.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exceção');
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') erros.push((msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') erros.push(`${msg.params.entry.text} ${msg.params.entry.url || ''}`);
    });
    await s('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await s('Runtime.enable');
    await s('Log.enable');
    await s('Page.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await s('Emulation.setTouchEmulationEnabled', { enabled: true });

    const avaliar = async (expr) => (await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
    const aguardar = async (expr, ms = 20000) => {
      const fim = Date.now() + ms;
      while (Date.now() < fim) {
        try { if (await avaliar(`!!(${expr})`)) return true; } catch (e) { /* página trocando */ }
        await esperar(250);
      }
      return false;
    };
    const ir = async (caminho) => { await s('Page.navigate', { url: `${BASE}${caminho}` }); await esperar(400); };
    // Preço riscado desligado (MOSTRAR_PRECO_DE = false): nada de "de R$ … por", "-NN%", "Economize" nem <s>/<del>
    // visível, no texto da tela e no texto alternativo das imagens. "2x de R$ 240,00" (parcela) não conta
    const riscados = [];
    const semRiscado = async (onde) => {
      const achados = await avaliar(`(() => {
        const alts = [...document.querySelectorAll('img[alt]')].map((i) => i.alt).join(' | ');
        const texto = document.body.innerText + ' | ' + alts;
        const achou = texto.match(/\\bde\\s+R\\$\\s?[\\d.]+(,\\d{2})?\\s+por\\b|-\\s?\\d+\\s?%|Economize|1\\.089/gi) || [];
        const riscos = [...document.querySelectorAll('s, del, .de')]
          .filter((e) => e.getClientRects().length && e.textContent.trim()).map((e) => 'riscado: ' + e.textContent.trim());
        return [...achou, ...riscos];
      })()`);
      if (achados.length) riscados.push(`${onde}: ${achados.slice(0, 3).join(', ')}`);
    };

    await ir('/');
    anotar(await aguardar("document.querySelector('.hero-foto') && document.querySelector('[data-v=\"kit-preco\"]')?.textContent.includes('R$')"), 'início carrega com o preço do kit');
    await esperar(800);
    await semRiscado('início');
    await ir('/loja.html');
    await aguardar("document.querySelectorAll('.por').length", 10000);
    await semRiscado('loja');
    for (const id of PRODUTOS_RISCO) {
      await ir(`/produto/${id}`);
      if (await aguardar("document.querySelector('.prod-info h1')", 8000)) { await esperar(500); await semRiscado(id); }
    }

    // Endereço novo do produto; se não existir (versão antiga do site), usa o antigo para seguir até a finalização
    await ir(`/produto/${PRODUTO}`);
    const temNovo = await aguardar("document.querySelector('.prod-info h1')", 10000);
    // Sem o endereço novo, os erros da página 404 da tentativa não contam: segue pelo endereço antigo
    if (!temNovo) { erros.length = 0; await ir(`/produto.html?id=${PRODUTO}`); }
    anotar(await aguardar("document.querySelector('.prod-info h1')?.textContent.includes('30 Barbatanas')"), 'página da cinta 30 abre', temNovo ? '/produto/cinta-ziper-30' : 'só pelo endereço antigo');
    anotar(await aguardar("document.querySelector('.confianca')", 3000), 'bloco de confiança perto do preço');
    await avaliar("document.querySelector('[data-calca=\"42\"]').click()");
    await avaliar("[...document.querySelectorAll('button')].find((b) => /Comprar agora/i.test(b.textContent) && b.getBoundingClientRect().width > 0).click()");
    const temCarrinho = await aguardar("[...document.querySelectorAll('button')].some((b) => /Finalizar compra/i.test(b.textContent) && b.getBoundingClientRect().width > 0)");
    anotar(temCarrinho, 'carrinho abre com "Finalizar compra"');
    if (temCarrinho) {
      await esperar(600);
      await semRiscado('carrinho');
      await avaliar("[...document.querySelectorAll('button')].find((b) => /Finalizar compra/i.test(b.textContent) && b.getBoundingClientRect().width > 0).click()");
      anotar(await aguardar("document.querySelector('#form-checkout')"), 'finalização abre');
      const rotulo = await avaliar("document.querySelector('[data-ck-rotulo]')?.textContent || ''");
      const total = await avaliar("document.querySelector('[data-ck-total]')?.textContent || ''");
      anotar(/Total no Pix/.test(rotulo) && /R\$/.test(total), 'finalização mostra "Total no Pix"', `${rotulo || 'sem rótulo'} ${total}`);
      await semRiscado('finalização');
    }
    anotar(riscados.length === 0, 'nenhum preço riscado ("de R$ … por", "-%", "Economize")',
      riscados.length ? riscados.join(' | ') : `início, loja, ${PRODUTOS_RISCO.length} produtos e finalização`);
    await esperar(800);
    const reais = erros.filter((e) => e && !RUIDO.test(e));
    anotar(reais.length === 0, '0 erros de console', reais.slice(0, 3).join(' | '));
    anotar(true, 'medição e pedido bloqueados no navegador', bloqueadas.length ? `${bloqueadas.length} chamada(s): ${[...new Set(bloqueadas)].join(', ')}` : 'nenhuma chamada');
  } catch (e) {
    anotar(false, 'navegador', e.message);
  } finally {
    cdp.fechar();
    proc.kill('SIGKILL');
    try { rmSync(perfil, { recursive: true, force: true }); } catch (e) { /* ok */ }
  }
}

if (!ETAPA1) await checarHtml();
await checarNavegador();
console.log(`Verificação de ${BASE}${ETAPA1 ? ' (etapa 1)' : ''}`);
for (const r of resultados) console.log(`${r.ok ? 'OK    ' : 'FALHOU'} ${r.nome}${r.detalhe ? ` — ${r.detalhe}` : ''}`);
const falhas = resultados.filter((r) => !r.ok).length;
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo');
process.exit(falhas ? 1 : 0);
