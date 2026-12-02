-- =============================================================
-- Funil por página e origem (preparado em 02/12/2026 na branch melhorias-0212).
-- NÃO APLICADO. Aplicar só com o OK do Thales, no SQL Editor do Supabase ou com:
--   sb-pessoal db query --remote=jtqxvxghgncqiyougsgs --yes -f supabase/funil-origem.sql
-- Pode rodar mais de uma vez. Não mexe em nada que já existe: o contador antigo (eventos_dia)
-- continua sendo somado, então o painel atual segue igual.
-- Sem dado pessoal: só contadores por dia.
-- =============================================================

create table if not exists public.eventos_funil (
  dia date not null,
  -- visita: uma por sessão, na página de entrada. pagina: uma por sessão e página.
  -- sacola: pôs no carrinho. checkout: abriu a finalização. pagamento: foi para o pagamento com o pedido registrado
  tipo text not null check (tipo in ('visita', 'pagina', 'sacola', 'checkout', 'pagamento')),
  pagina text not null check (pagina in ('links', 'inicio', 'loja', 'produto', 'praia', 'outra')),
  origem text not null check (origem in ('bio', 'tiktok', 'instagram', 'parceira', 'direto', 'outra')),
  -- Cupom da parceira quando a visita veio do link dela (/?cupom=CODIGO); vazio nas outras origens
  cupom text not null default '' check (cupom = '' or cupom ~ '^[A-Z0-9]{3,20}$'),
  total int not null default 0,
  primary key (dia, tipo, pagina, origem, cupom)
);
alter table public.eventos_funil enable row level security;
revoke all on public.eventos_funil from anon, authenticated;

create or replace function public.registrar_evento_origem(p_tipo text, p_pagina text, p_origem text, p_cupom text default '')
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_dia date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cupom text := upper(trim(coalesce(p_cupom, '')));
begin
  if p_tipo not in ('visita', 'pagina', 'sacola', 'checkout', 'pagamento')
    or p_pagina not in ('links', 'inicio', 'loja', 'produto', 'praia', 'outra')
    or p_origem not in ('bio', 'tiktok', 'instagram', 'parceira', 'direto', 'outra') then
    raise exception 'evento invalido';
  end if;
  -- Só guarda cupom de parceira que existe (link digitado errado não vira linha nova)
  if p_origem <> 'parceira' or v_cupom !~ '^[A-Z0-9]{3,20}$'
    or not exists (select 1 from public.parceiras x where x.cupom = v_cupom) then
    v_cupom := '';
  end if;
  insert into public.eventos_funil as e (dia, tipo, pagina, origem, cupom, total)
  values (v_dia, p_tipo, p_pagina, p_origem, v_cupom, 1)
  on conflict (dia, tipo, pagina, origem, cupom) do update set total = e.total + 1;
  -- O contador antigo continua valendo para o funil que o painel já mostra
  if p_tipo in ('visita', 'sacola', 'checkout') then
    insert into public.eventos_dia as d (dia, tipo, total)
    values (v_dia, p_tipo, 1)
    on conflict (dia, tipo) do update set total = d.total + 1;
  end if;
end;
$$;

-- Painel: os contadores dos últimos dias, só para quem é administrador
create or replace function public.admin_funil(p_dias int default 90)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissao'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('dia', f.dia, 'tipo', f.tipo, 'pagina', f.pagina, 'origem', f.origem, 'cupom', f.cupom, 'total', f.total)
      order by f.dia, f.tipo)
    from public.eventos_funil f
    where f.dia > (now() at time zone 'America/Sao_Paulo')::date - least(greatest(coalesce(p_dias, 90), 1), 3650)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.registrar_evento_origem(text, text, text, text), public.admin_funil(int) from public, anon, authenticated;
grant execute on function public.registrar_evento_origem(text, text, text, text) to anon, authenticated;
grant execute on function public.admin_funil(int) to authenticated;
