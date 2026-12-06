// =============================================================
// Funil por página e origem, sem nenhum dado da pessoa: só contadores por dia no banco.
// - origem: descoberta na primeira página da visita e guardada até a aba fechar
//   (bio do Instagram, TikTok, Instagram, link de parceira com ?cupom=, direto ou outra)
// - tipos: visita (uma por sessão, na página de entrada), pagina (uma por sessão e página),
//   sacola, checkout e pagamento (foi para o pagamento com o pedido registrado)
// - aparelho da equipe conta à parte ("equipe"): painel logado neste navegador ou ?equipe=1 (?equipe=0 desfaz).
//   O banco também separa a internet onde o painel foi aberto (24 h), o servidor dos agentes e robôs/fora do Brasil
// Sem a função nova no banco (migração supabase/funil-origem.sql), cai no contador antigo
// =============================================================
(() => {
  let ss = null;
  let ls = null;
  try { ss = sessionStorage; ls = localStorage; } catch (e) { /* navegador sem armazenamento: conta sem lembrar */ }
  const busca = new URLSearchParams(location.search);
  try {
    if (busca.get('equipe') === '1') ls.setItem('pcf-equipe', '1');
    if (busca.get('equipe') === '0') ls.removeItem('pcf-equipe');
  } catch (e) { /* ok */ }
  const equipe = () => {
    try { return ls.getItem('pcf-painel') === '1' || ls.getItem('pcf-equipe') === '1'; } catch (e) { return false; }
  };

  const PAGINAS = { inicio: 'inicio', loja: 'loja', produto: 'produto', praia: 'praia', links: 'links' };
  const pagina = PAGINAS[document.body.dataset.pagina] || 'outra';

  function descobrirOrigem() {
    const cupom = (busca.get('cupom') || '').trim().toUpperCase();
    if (/^[A-Z0-9]{3,20}$/.test(cupom)) return { origem: 'parceira', cupom };
    const fonte = (busca.get('utm_source') || '').toLowerCase();
    const meio = (busca.get('utm_medium') || '').toLowerCase();
    if (fonte === 'instagram' && meio === 'bio') return { origem: 'bio', cupom: '' };
    if (fonte.includes('tiktok')) return { origem: 'tiktok', cupom: '' };
    if (fonte.includes('instagram') || fonte === 'ig') return { origem: 'instagram', cupom: '' };
    if (fonte) return { origem: 'outra', cupom: '' };
    // A página de links só existe para a bio do Instagram
    if (pagina === 'links') return { origem: 'bio', cupom: '' };
    let ref = '';
    try { ref = new URL(document.referrer).hostname; } catch (e) { /* sem origem informada */ }
    if (!ref || ref === location.hostname) return { origem: 'direto', cupom: '' };
    if (ref.endsWith('instagram.com')) return { origem: 'instagram', cupom: '' };
    if (ref.endsWith('tiktok.com')) return { origem: 'tiktok', cupom: '' };
    return { origem: 'outra', cupom: '' };
  }

  let origem = null;
  try { origem = JSON.parse(ss.getItem('pcf-origem')); } catch (e) { /* primeira página */ }
  const nova = descobrirOrigem();
  // Link de parceira vale mesmo se ela chegou antes por outro caminho: é a parceira que trouxe a venda
  if (!origem || !origem.origem || (nova.origem === 'parceira' && origem.cupom !== nova.cupom)) {
    origem = nova;
    try { ss.setItem('pcf-origem', JSON.stringify(origem)); } catch (e) { /* ok */ }
  }

  const umaVez = (chave) => {
    try {
      if (ss.getItem(chave)) return false;
      ss.setItem(chave, '1');
    } catch (e) { /* conta do mesmo jeito */ }
    return true;
  };
  const enviar = (fn, corpo) => {
    // config.js declara PCF_SUPABASE com const: existe pelo nome, mas não como window.PCF_SUPABASE
    const cfg = typeof PCF_SUPABASE !== 'undefined' ? PCF_SUPABASE : null;
    if (!cfg || !cfg.url || !cfg.chave) return Promise.reject(new Error('sem banco'));
    return fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: cfg.chave, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    }).then((r) => { if (!r.ok) throw new Error(String(r.status)); });
  };

  function evento(tipo) {
    if (!umaVez(tipo === 'pagina' ? `pcf-ev-pagina-${pagina}` : `pcf-ev-${tipo}`)) return;
    const daEquipe = equipe();
    const corpo = { p_tipo: tipo, p_pagina: pagina, p_origem: origem.origem, p_cupom: origem.cupom || '' };
    if (daEquipe) corpo.p_equipe = true;
    enviar('registrar_evento_origem', corpo)
      .catch(() => {
        // Banco ainda sem a migração: os três passos antigos continuam contando (só para clientes)
        if (!daEquipe && ['visita', 'sacola', 'checkout'].includes(tipo)) enviar('registrar_evento', { p_tipo: tipo }).catch(() => {});
      });
  }

  window.Medir = { evento, pagina, origem: () => origem, equipe };

  // A página de links não carrega o resto da loja: conta a visita aqui mesmo
  if (pagina === 'links') {
    evento('visita');
    evento('pagina');
  }
})();
