-- 06/12/2026 (pedido do Thales): a Paola começou a anunciar em 05/12 e tudo antes disso foi acesso da equipe,
-- menos a cliente do pedido PCF-0412-7395 (04/12: entrou direto pelo início, pôs no carrinho, finalizou e foi pagar).
-- Roda depois de supabase/acessos-equipe.sql. Cópia dos números de antes: na pasta do agente da loja no OpenBot.

-- Funil por origem: os contadores antigos viram "equipe" (ficam guardados, fora da conta das clientes)
update public.eventos_funil set publico = 'equipe' where dia < '2026-12-05' and publico = 'cliente';

-- A cliente de 04/12 volta a contar: 1 em cada passo do caminho dela
update public.eventos_funil e set total = e.total - 1
where e.dia = '2026-12-04' and e.tipo in ('visita', 'pagina', 'sacola', 'checkout', 'pagamento')
  and e.pagina = 'inicio' and e.origem = 'direto' and e.cupom = '' and e.publico = 'equipe';
insert into public.eventos_funil (dia, tipo, pagina, origem, cupom, publico, total)
select '2026-12-04', p.tipo, 'inicio', 'direto', '', 'cliente', 1
from (values ('visita'), ('pagina'), ('sacola'), ('checkout'), ('pagamento')) p(tipo);
delete from public.eventos_funil where total <= 0;

-- Contador do resumo do painel (só clientes): antes de 05/12 fica só a cliente de 04/12
delete from public.eventos_dia where dia < '2026-12-05';
insert into public.eventos_dia (dia, tipo, total) values ('2026-12-04', 'visita', 1), ('2026-12-04', 'sacola', 1), ('2026-12-04', 'checkout', 1);
