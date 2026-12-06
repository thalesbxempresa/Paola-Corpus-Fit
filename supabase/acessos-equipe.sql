-- 06/12/2026: acessos da equipe e de robôs ficam separados dos das clientes.
-- Cada contador do funil ganha "publico":
--   cliente: o que conta no painel
--   equipe:  aparelho marcado (painel logado nele ou ?equipe=1), a mesma internet onde alguém abriu o painel
--            nas últimas 24 horas (pega o Instagram e o WhatsApp do mesmo celular) ou o servidor dos agentes
--   robo:    acesso de fora do Brasil (robôs do Google e da Meta que olham os anúncios) ou robô declarado
-- O endereço de internet nunca é guardado: só a impressão digital (SHA-256) das redes da equipe.
-- O servidor dos agentes entra fora deste arquivo (linha fixa em equipe_redes), para o endereço não ficar no repositório.

alter table public.eventos_funil add column if not exists publico text not null default 'cliente';
alter table public.eventos_funil drop constraint if exists eventos_funil_publico_check;
alter table public.eventos_funil add constraint eventos_funil_publico_check check (publico in ('cliente', 'equipe', 'robo'));
alter table public.eventos_funil drop constraint if exists eventos_funil_pkey;
alter table public.eventos_funil add primary key (dia, tipo, pagina, origem, cupom, publico);

-- Redes onde a equipe abriu o painel. sistema: ios, android, windows, mac ou linux ('*' = qualquer aparelho).
-- fixa: não vence (servidor dos agentes). As outras valem 24 horas para o funil e somem depois de 30 dias.
create table if not exists public.equipe_redes (
  rede text not null,
  sistema text not null,
  visto_em timestamptz not null default now(),
  fixa boolean not null default false,
  primary key (rede, sistema)
);
alter table public.equipe_redes enable row level security;
revoke all on public.equipe_redes from anon, authenticated;

-- O que dá para saber do acesso atual pelos cabeçalhos da chamada (Cloudflare na frente do Supabase)
create or replace function public.acesso_atual() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  h jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  ip text := coalesce(nullif(h ->> 'cf-connecting-ip', ''), nullif(trim(split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1)), ''), '');
  ua text := coalesce(h ->> 'user-agent', '');
begin
  return jsonb_build_object(
    'rede', case when ip = '' then '' else encode(sha256(convert_to('pcf-rede:' || ip, 'UTF8')), 'hex') end,
    'sistema', case when ua ~* '(iphone|ipad|ipod)' then 'ios' when ua ~* 'android' then 'android' when ua ~* 'windows' then 'windows'
      when ua ~* '(macintosh|mac os x)' then 'mac' when ua ~* '(linux|cros)' then 'linux' else '' end,
    'pais', coalesce(h ->> 'cf-ipcountry', ''),
    'robo', ua = '' or ua ~* '(bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|adsbot|mediapartners|google-)'
  );
end $$;
revoke all on function public.acesso_atual() from public, anon, authenticated;

create or replace function public.publico_do_acesso(p_equipe boolean default false) returns text
language plpgsql stable security definer set search_path to '' as $$
declare
  a jsonb := public.acesso_atual();
begin
  if coalesce(p_equipe, false) then return 'equipe'; end if;
  if a ->> 'rede' <> '' and exists (
    select 1 from public.equipe_redes r
    where r.rede = a ->> 'rede'
      and (r.fixa or (r.sistema in ('*', a ->> 'sistema') and r.visto_em > now() - interval '24 hours'))
  ) then
    return 'equipe';
  end if;
  if (a ->> 'robo')::boolean or (a ->> 'pais' <> '' and a ->> 'pais' <> 'BR') then return 'robo'; end if;
  return 'cliente';
end $$;
revoke all on function public.publico_do_acesso(boolean) from public, anon, authenticated;

-- O painel chama ao abrir e a cada atualização: a internet de quem é admin vira "equipe" por 24 horas
create or replace function public.admin_marcar_rede() returns void
language plpgsql security definer set search_path to '' as $$
declare
  a jsonb := public.acesso_atual();
begin
  if not public.eh_admin() then raise exception 'sem permissao'; end if;
  if a ->> 'rede' = '' then return; end if;
  insert into public.equipe_redes as r (rede, sistema, visto_em)
  values (a ->> 'rede', coalesce(nullif(a ->> 'sistema', ''), '*'), now())
  on conflict (rede, sistema) do update set visto_em = now();
  delete from public.equipe_redes where not fixa and visto_em < now() - interval '30 days';
end $$;
revoke all on function public.admin_marcar_rede() from public, anon;
grant execute on function public.admin_marcar_rede() to authenticated;

-- p_equipe: o aparelho se declara da equipe (medir.js). Chamadas antigas, com 4 parâmetros, continuam valendo
drop function if exists public.registrar_evento_origem(text, text, text, text);
create or replace function public.registrar_evento_origem(p_tipo text, p_pagina text, p_origem text, p_cupom text default '', p_equipe boolean default false)
returns void language plpgsql security definer set search_path to '' as $$
declare
  v_dia date := (now() at time zone 'America/Sao_Paulo')::date;
  v_cupom text := upper(trim(coalesce(p_cupom, '')));
  v_publico text;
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
revoke all on function public.registrar_evento_origem(text, text, text, text, boolean) from public;
grant execute on function public.registrar_evento_origem(text, text, text, text, boolean) to anon, authenticated;

-- Contador antigo (sites com o medir.js de antes): também só conta clientes
create or replace function public.registrar_evento(p_tipo text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if p_tipo not in ('visita', 'sacola', 'checkout') then
    raise exception 'evento invalido';
  end if;
  if public.publico_do_acesso(false) <> 'cliente' then return; end if;
  insert into public.eventos_dia as e (dia, tipo, total)
  values ((now() at time zone 'America/Sao_Paulo')::date, p_tipo, 1)
  on conflict (dia, tipo) do update set total = e.total + 1;
end $$;

create or replace function public.admin_funil(p_dias int default 90) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.eh_admin() then raise exception 'sem permissao'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('dia', f.dia, 'tipo', f.tipo, 'pagina', f.pagina, 'origem', f.origem, 'cupom', f.cupom, 'publico', f.publico, 'total', f.total)
      order by f.dia, f.tipo)
    from public.eventos_funil f
    where f.dia > (now() at time zone 'America/Sao_Paulo')::date - least(greatest(coalesce(p_dias, 90), 1), 3650)
  ), '[]'::jsonb);
end $$;

notify pgrst, 'reload schema';
