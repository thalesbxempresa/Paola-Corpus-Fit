// =============================================================
// Página do produto com endereço próprio (/produto/<id>) e metadados já no HTML servido:
// título, descrição, imagem de compartilhamento, canonical e JSON-LD Product. Assim o link colado no
// WhatsApp ou no Instagram mostra o produto, e o Google lê nome, preço e disponibilidade sem JavaScript.
//
// O preço vem da mesma fonte do site: o catálogo do banco (rpc catalogo_publico), com o js/dados.js de
// reserva se o banco não responder. Por isso é uma função lida na hora (com cache curto), e não HTML gerado
// no build: preço mudado no painel aparece aqui em até 5 minutos, sem publicar de novo.
// O resto da página é o mesmo produto.html: o JavaScript da loja continua montando tudo como antes.
// Sem preço "de" (riscado) e sem promessa de resultado: a descrição é a frase curta do produto.
// =============================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const RAIZ = process.cwd();
const SITE = 'https://paolacorpusfit.com.br';
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const MODELO = ler('produto.html');

// Endereço e chave pública do Supabase: os mesmos do site (js/config.js)
const CONFIG = (() => {
  const t = ler('js/config.js');
  return { url: (t.match(/url:\s*'([^']+)'/) || [])[1], chave: (t.match(/chave:\s*'([^']+)'/) || [])[1] };
})();

// Catálogo de reserva: o js/dados.js do site, lido num contexto isolado
const RESERVA = (() => {
  try {
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(`${ler('js/dados.js')}\n;this.__d = { PRODUTOS, KITS, LOJA };`, ctx, { timeout: 500 });
    return ctx.__d;
  } catch (e) {
    return { PRODUTOS: [], KITS: [], LOJA: {} };
  }
})();

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const absoluta = (u) => (/^https?:\/\//.test(u) ? u : `${SITE}/${String(u || '').replace(/^\/+/, '')}`);
const temOg = (id) => fs.existsSync(path.join(RAIZ, 'img', 'og', `${id}.jpg`));

async function catalogo() {
  if (!CONFIG.url || !CONFIG.chave) return null;
  const ctrl = new AbortController();
  const tempo = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(`${CONFIG.url}/rest/v1/rpc/catalogo_publico`, {
      method: 'POST',
      headers: { apikey: CONFIG.chave, 'Content-Type': 'application/json' },
      body: '{}',
      signal: ctrl.signal,
    });
    return r.ok ? await r.json() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

// Mesmo critério do site: o que está no banco vale; o dados.js completa o que faltar
function acharItem(cat, id) {
  const daReserva = [...(RESERVA.PRODUTOS || []), ...(RESERVA.KITS || [])].find((x) => x.id === id);
  const doBanco = cat ? [...(cat.produtos || []), ...(cat.kits || [])].find((x) => x.id === id) : null;
  if (!daReserva && !doBanco) return null;
  return { ...(daReserva || {}), ...(doBanco || {}) };
}

// Esgotado só quando a loja conta estoque e todos os tamanhos do produto estão zerados
function disponibilidade(cat, it) {
  const linha = cat && cat.estoque && cat.estoque.itens ? cat.estoque.itens[it.id] : null;
  const qtds = linha ? Object.values(linha).filter((n) => Number.isFinite(Number(n))) : [];
  return qtds.length && qtds.every((n) => Number(n) <= 0) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock';
}

function montarPagina(it, cat, id) {
  const url = `${SITE}/produto/${id}`;
  const vende = Number.isFinite(Number(it.preco)) && Number(it.preco) > 0;
  const preco = vende ? Number(it.preco).toFixed(2) : null;
  const titulo = `${it.nome} | Paola Corpus Fit`;
  const loja = (cat && cat.loja) || RESERVA.LOJA || {};
  const pix = Number(loja.pix);
  const descricao = [
    it.frase || it.desc || '',
    vende ? `R$ ${preco.replace('.', ',')}${pix > 0 ? `, com ${Math.round(pix * 100)}% de desconto no Pix` : ''}.` : 'Vem nos combos da Paola Corpus Fit.',
    'Envio para todo o Brasil.',
  ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const imagem = temOg(id) ? `${SITE}/img/og/${id}.jpg` : absoluta(it.img);

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: it.nome,
    sku: id,
    image: [imagem, ...(it.img ? [absoluta(it.img)] : [])].filter((v, i, a) => a.indexOf(v) === i),
    description: descricao,
    url,
  };
  if (vende) {
    ld.offers = {
      '@type': 'Offer',
      url,
      priceCurrency: 'BRL',
      price: preco,
      availability: disponibilidade(cat, it),
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Paola Corpus Fit' },
    };
  }
  const json = JSON.stringify(ld).replace(/</g, '\\u003c');

  const meta = [
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="${temOg(id) ? 1200 : 630}">`,
    `<meta property="og:image:alt" content="${esc(it.nome)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    ...(vende ? [`<meta property="product:price:amount" content="${preco}">`, '<meta property="product:price:currency" content="BRL">'] : []),
    `<script type="application/ld+json">${json}</script>`,
  ].join('\n  ');

  return MODELO
    // Os caminhos da página são relativos: com /produto/<id> no endereço, a base volta para a raiz do site
    .replace('<head>', '<head>\n  <base href="/">')
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(titulo)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(descricao)}">`)
    .replace(/<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="${vende ? 'product' : 'website'}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(titulo)}">`)
    .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(descricao)}">`)
    .replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(imagem)}">`)
    .replace('</head>', `  ${meta}\n</head>`);
}

module.exports = async (req, res) => {
  const id = String((req.query && req.query.id) || '').toLowerCase();
  const cat = /^[a-z0-9-]{2,40}$/.test(id) ? await catalogo() : null;
  const it = /^[a-z0-9-]{2,40}$/.test(id) ? acharItem(cat, id) : null;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!it || it.ativo === false) {
    // Produto que não existe (ou escondido no painel): página genérica, fora do Google
    res.statusCode = 404;
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    res.end(MODELO.replace('<head>', '<head>\n  <base href="/">\n  <meta name="robots" content="noindex">'));
    return;
  }
  // 5 minutos no cache da Vercel; depois disso, a próxima visita busca o preço de novo
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${cat ? 300 : 60}, stale-while-revalidate=86400`);
  res.statusCode = 200;
  res.end(montarPagina(it, cat, id));
};

// Para testar no terminal sem a Vercel
module.exports.montarPagina = montarPagina;
module.exports.acharItem = acharItem;
module.exports.catalogo = catalogo;
