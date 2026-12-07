-- 07/12/2026: o funil passa a contar, na página de pagamento, quem apertou Pagar (pag_tentou)
-- e quem teve erro (pag_erro: cartão recusado, formulário que não abriu ou resposta de erro do servidor).
-- Até aqui só dava para ver "foi para o pagamento", e quatro clientes pararam ali sem dar para saber onde.
alter table public.eventos_funil drop constraint if exists eventos_funil_tipo_check;
alter table public.eventos_funil add constraint eventos_funil_tipo_check
  check (tipo in ('visita', 'pagina', 'sacola', 'checkout', 'pagamento', 'pag_tentou', 'pag_erro'));

create or replace function public.registrar_evento_origem(p_tipo text, p_pagina text, p_origem text, p_cupom text default '', p_equipe boolean default false)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_dia date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cupom text := upper(trim(coalesce(p_cupom, '')));
  v_publico text;
begin
  if p_tipo not in ('visita', 'pagina', 'sacola', 'checkout', 'pagamento', 'pag_tentou', 'pag_erro')
    or p_pagina not in ('links', 'inicio', 'loja', 'produto', 'praia', 'outra')
    or p_origem not in ('bio', 'tiktok', 'instagram', 'parceira', 'direto', 'outra') then
    raise exception 'evento invalido';
  end if;
  -- Só guarda cupom de parceira que existe (link digitado errado não vira linha nova)
  if p_origem <> 'parceira' or v_cupom !~ '^[A-Z0-9]{3,20}$'
    or not exists (select 1 from public.parceiras x where x.cupom = v_cupom) then
    v_cupom := '';
  end if;
  v_publico := public.publico_do_acesso(p_equipe);
  insert into public.eventos_funil as e (dia, tipo, pagina, origem, cupom, publico, total)
  values (v_dia, p_tipo, p_pagina, p_origem, v_cupom, v_publico, 1)
  on conflict (dia, tipo, pagina, origem, cupom, publico) do update set total = e.total + 1;
  -- O contador antigo (funil do resumo no painel) só conta clientes
  if v_publico = 'cliente' and p_tipo in ('visita', 'sacola', 'checkout') then
    insert into public.eventos_dia as d (dia, tipo, total)
    values (v_dia, p_tipo, 1)
    on conflict (dia, tipo) do update set total = d.total + 1;
  end if;
end $$;
