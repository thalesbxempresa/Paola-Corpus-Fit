# Publicar as melhorias de 02/12/2026, em duas etapas

Tudo está pronto em branches locais sobre o `main` atual (`60e2e21`), com merge direto (fast-forward), sem conflito. Nada está no ar.

- **Etapa 1, `ensaio-etapa-1`:** finalização, Pix, confiança, CEP e velocidade. Não depende de migração nem do endereço novo do produto.
- **Etapa 2, `ensaio-etapa-2`:** começa da etapa 1 e acrescenta a medição por origem e o endereço próprio de cada produto. O resultado é o mesmo código da `melhorias-0212`.
- Dá para publicar só a etapa 1, as duas em dias diferentes, ou as duas de uma vez (passos 1 e 2 seguidos).

## O que muda para a cliente

| Etapa | Commit | O que ela vê |
|---|---|---|
| 1 | `94e24ab` | Na finalização, com Pix marcado, o total já sai com os 5% de desconto ("Total no Pix R$ 351,49") e mostra a economia. Com o prazo para postar preenchido, o frete mostra a data de chegada. Os botões da página de links nunca ficam invisíveis. |
| 1 | `641fbd1` | A loja e a página do produto não "pulam" enquanto carregam no celular. |
| 1 | `f6c9d96` | As primeiras fotos da loja carregam sem atraso. No painel, pedido parado há mais de 1 hora sem pagar ganha uma mensagem pronta de retomada (a Paola envia se quiser). |
| 1 | `88afa5b` | Junto do preço: Mercado Pago, 7 dias para desistir e a loja com CNPJ. Prazo de entrega por estado antes do CEP. Depoimentos só aparecem com autorização; hoje não há nenhum. |
| 1 | `cf07f68` | A finalização vai direto para o pagamento, sem a tela "Crie sua conta" no meio. Trocar o CEP apaga o endereço antigo. **Atenção: "Ir para o pagamento" passa a registrar o pedido na hora.** |
| 1 | `45cda0c` e seguintes | Script de checagem depois de publicar (`scripts/verificar-producao.mjs`) e este arquivo. A cliente não vê nada disso. |
| 2 | (1º da etapa 2) | Botão "Dúvida no tamanho? Chame a Paola no WhatsApp" com a mensagem pronta. No painel, o quadro "De onde vêm as visitas", que precisa da migração. |
| 2 | (2º da etapa 2) | Cada produto com endereço próprio (`/produto/cinta-ziper-30`): o link no WhatsApp e no Instagram mostra a foto, o nome e o preço, e o Google lê preço e disponibilidade. Os links antigos `produto.html?id=` levam ao endereço novo (301). |

## Etapa 1 (cerca de 5 minutos)

```
cd /home/thales/projetos/paola-corpus-fit
git switch main
git merge --ff-only ensaio-etapa-1
git push                                   # a Vercel publica sozinha em cerca de 1 minuto
node scripts/verificar-producao.mjs https://paolacorpusfit.com.br --etapa=1
```

O script precisa terminar com "Tudo certo" (código 0). Ele não registra visita nem pedido, porque bloqueia essas chamadas no navegador.

## Etapa 2 (cerca de 10 minutos, depois da etapa 1)

```
cd /home/thales/projetos/paola-corpus-fit
sb-pessoal db query --remote=jtqxvxghgncqiyougsgs --yes -f supabase/funil-origem.sql
sb-pessoal db query --remote=jtqxvxghgncqiyougsgs --read-only "select to_regclass('public.eventos_funil')"
#   ^ deve responder eventos_funil
git switch main
git merge --ff-only ensaio-etapa-2
git push
node scripts/verificar-producao.mjs https://paolacorpusfit.com.br
```

O script precisa terminar com "Tudo certo". Sem a etapa 2 no ar, ele acusa o endereço novo, as og tags, o JSON-LD e o 301.

**As duas de uma vez:** rode a migração, depois `git merge --ff-only ensaio-etapa-2`, depois `git push`, e por fim o script sem `--etapa=1`.

## Como desfazer

- **Site:** volte ao deploy anterior. Na etapa 1, é o `paolacorpusfit-mcbjvv59e` (commit `60e2e21`). Na etapa 2, é o deploy da etapa 1 (o 2º em `vercel ls --prod`).
  ```
  vercel rollback https://paolacorpusfit-mcbjvv59e-thales-projects-7b3b59ec.vercel.app --yes
  ```
  Ou pelo git: `git switch main && git revert --no-edit 60e2e21..HEAD && git push`. Para desfazer só a etapa 2, use `git revert --no-edit <último commit da etapa 1>..HEAD`.
- **Migração:** apaga só os contadores novos; o site volta sozinho ao contador antigo.
  ```
  drop function if exists public.registrar_evento_origem(text, text, text, text);
  drop function if exists public.admin_funil(int);
  drop table if exists public.eventos_funil;
  ```

## Branches opcionais

- `sem-preco-riscado`: **publicada em 03/12/2026** (commit `ccc2079` na `main`). Para mostrar o preço riscado de novo, só com prova de venda pelo preço cheio: `MOSTRAR_PRECO_DE = true` em `js/app.js` (ou `git revert ccc2079`). A arte de Natal do topo (com "de R$ 1.089" escrito) também saiu do `index.html`; para voltar, recoloque o bloco `<picture class="hero-campanha">` que está no `index.html` do commit `ccc2079`.
- **Sem frete grátis desde 04/12/2026** (pedido do Thales): todo pedido paga o frete do CEP. RJ R$ 32,50 e Sudeste/Sul R$ 44, a média do que a Paola paga nos envios reais; as outras faixas seguem a consulta de 23/11. Banco: `supabase/frete-0412-media.sql`. Para voltar a ter frete grátis, basta pôr um valor no painel, em Loja > Vendas > "Frete grátis acima de" (vazio = sem frete grátis).
- `frete-gratis-279`: **não publicada.** (Superada em 04/12: não há mais frete grátis.) Decisão do Thales em 03/12/2026: manter o frete grátis acima de R$ 299. Se mudar de ideia, `git cherry-pick a4fbcfd` entra sem conflito, mas o que liga de verdade é o valor no painel (veja a opção A).

## Opções para o Thales (decisões de negócio, nenhuma é obrigatória)

### A. Frete grátis a partir de R$ 279,99 (branch `frete-gratis-279`)
*Decidido em 03/12/2026: fica acima de R$ 299. A análise abaixo fica para consulta.*

Hoje o frete é grátis acima de R$ 299. Só a **Cinta 20 (R$ 279,99)** fica abaixo disso; todos os outros produtos à venda já têm frete grátis.

- **O que realmente liga:** o valor fica no banco (o painel e a conta do pedido leem de lá). O jeito mais simples é o painel: **Loja > "Frete grátis acima de" = 279,99 > Salvar**. Vale na hora, sem publicar o site; para desfazer, volte a 299.
- **A branch `frete-gratis-279`** (1 commit sobre a `melhorias-0212`) só deixa o código igual: troca o valor de reserva em `js/dados.js`, usado quando o banco está fora do ar, e traz `supabase/frete-gratis-279.sql`, que faz a mesma troca no banco pelo terminal. Fazer só o merge **não** muda o frete do site.
- **Cupom de parceira:** o frete grátis é calculado depois do desconto do cupom. Com cupom de 10%, a Cinta 20 cai para R$ 251,99 e continua pagando frete.

**Quanto a Paola deixa de receber por pedido da Cinta 20:** é o frete que a cliente paga hoje e que passa a sair do bolso dela.

| Região | Por pedido da Cinta 20 |
|---|---|
| RJ (inclusive Macaé) | R$ 29,80 |
| Sudeste e Sul (MG, SP, ES, PR, SC) | R$ 43,40 |
| DF, GO, RS, BA, MS | R$ 71,00 |
| SE, TO, MT, AL, PE, PB, PI | R$ 97,20 |
| RN, CE, MA, PA | R$ 115,30 |
| Norte (AP, RO, AM, AC, RR) | R$ 155,10 |

**Quantas vendas a mais por mês pagam esse custo:** `vendas a mais = (pedidos da Cinta 20 no mês × frete da região) ÷ lucro da Paola por Cinta 20`. O lucro por cinta **não está no projeto**; a Paola precisa informar.

*Exemplo com números de mentira (lucro de R$ 100 por cinta e 10 pedidos da Cinta 20 no mês):*

| Região | Custo no mês | Vendas a mais que pagam |
|---|---|---|
| Só RJ | 10 × 29,80 = R$ 298 | 3 |
| Só Sudeste/Sul | R$ 434 | 5 |
| Só Norte | R$ 1.551 | 16 |

Hoje o site não teve nenhuma venda paga em 30 dias, então o custo começa em R$ 0 e só aparece quando a Cinta 20 vender.

### B. Retirada na loja (só proposta; o endereço ainda não foi confirmado)
1. **No site:** uma opção "Retirar na loja" na finalização, com frete R$ 0 e sem pedir endereço de entrega. No banco, o pedido precisa aceitar a retirada (pequena migração), e no painel aparece "Retirada" no lugar do rastreio, com uma mensagem pronta de "pronto para retirar".
2. **A Paola confirma:** o endereço certo (Rua Milne Ribeiro, 100 ou Rua 15 de Março, 10), os dias e horários, para quais cidades oferecer (por exemplo Conceição de Macabu e Macaé), se outra pessoa pode retirar e em quanto tempo o pedido fica pronto.
3. **Depois disso,** dá para fazer em uma branch à parte, como as opções acima, sem mexer no resto.


## O que a Paola precisa fazer

1. **Prazo para postar:** Painel > Loja > Frete > "Prazo para postar (dias úteis depois do pagamento)". Com ele, o site mostra a data de chegada, e dá para usar a frase de Natal (veja o relatório de validação).
2. **Aparelhos dela fora da conta:** abrir uma vez `paolacorpusfit.com.br/?equipe=1` em cada celular e navegador dela e de quem mexe no site. O painel logado no aparelho já faz isso.
3. **TikTok:** pôr na bio o link `https://paolacorpusfit.com.br/links?utm_source=tiktok`.
4. **Endereço certo:** o site mostra "Rua Milne Ribeiro, 100 - Loja 8 - Centro, Conceição de Macabu", e o TikTok também mostra "Rua 15 de Março, 10". Confirmar qual é o certo e, se for preciso, corrigir em Painel > Loja > "Endereço que aparece no site".
5. **Preço riscado:** saiu do site em 03/12/2026. Para voltar, guardar prova de venda pelo preço cheio (notas, prints de anúncio com data).
6. **Marca:** o JSON-LD dos produtos saiu sem "marca", porque o projeto não diz se a cinta e o sutiã são marca própria da Paola (o gel é Néctar e o creme é Rhenuks). Se forem marca própria, dá para incluir.
7. **Tabela de tamanhos:** o comentário em `js/dados.js` diz "P veste 38/40", mas a tabela do site põe P = 36 e 38, M = 40. A Paola precisa confirmar qual está certa (pergunta nº 13 na mensagem para ela).
8. **Pendentes:** link do convite do grupo do WhatsApp (para a página de links) e, depois do prazo para postar, a frase de Natal.

Validação completa, prints e testes: `/home/thales/OpenBot/Shared/validacao-0212/paola/RELATORIO-ciclo1.md`.
