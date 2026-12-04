-- 04/12/2026 (pedido do Thales): sem frete grátis, e RJ e Sudeste/Sul pela média do que a Paola paga
-- nos envios reais (WhatsApp, 04/12): RJ "30, 35" = R$ 32,50; SP "40, 45, 47" = R$ 44.
-- As outras faixas continuam com a consulta dos Correios de 23/11.
-- Para voltar a ter frete grátis: painel > Loja > Vendas > "Frete grátis acima de".
update loja_config
set dados = jsonb_set(jsonb_set(jsonb_set(dados,
  '{loja,freteGratis}', 'null'::jsonb),
  '{loja,frete,faixas,0,valor}', '32.5'::jsonb),
  '{loja,frete,faixas,1,valor}', '44'::jsonb)
where dados #> '{loja,frete,faixas,0,ufs}' = '["RJ"]'::jsonb
  and dados #> '{loja,frete,faixas,1,ufs}' = '["MG", "SP", "ES", "PR", "SC"]'::jsonb;

-- Os combos diziam "com frete grátis" na frase e na descrição
update itens
set dados = dados
  || jsonb_build_object('frase', replace(dados->>'frase', ', com frete grátis.', '.'))
  || jsonb_build_object('desc', replace(dados->>'desc', ' E chega com frete grátis.', ''))
where id in ('combo-5', 'combo-4');
