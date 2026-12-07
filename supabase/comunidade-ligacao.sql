-- 07/12/2026: pedido pago com kit (ou com o acesso à comunidade) libera o app Comunidade Corpos Fit by Paola.
-- As regras (quais kits, quantos meses) e a função comunidade_liberar_pedido são do app
-- (repositório privado comunidade-corpos-fit, tabelas comunidade_). Aqui fica só o gatilho da loja.
-- Erro no app nunca atrapalha a loja: o pedido segue normal e o banco só registra um aviso.
create or replace function public.pedido_comunidade() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  begin
    if public.comunidade_pedido_pago(new.status) then
      perform public.comunidade_liberar_pedido(new.id);
    end if;
  exception when others then
    raise warning 'comunidade: pedido % não liberou o acesso: %', new.numero, sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.pedido_comunidade() from public, anon, authenticated;

drop trigger if exists pedido_comunidade on public.pedidos;
create trigger pedido_comunidade after insert or update of status on public.pedidos
for each row execute function public.pedido_comunidade();
