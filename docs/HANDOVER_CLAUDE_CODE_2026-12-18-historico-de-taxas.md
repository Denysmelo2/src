# Handover para o Claude Code — 18/12/2026: histórico de taxas por loja

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (18/12, 10:32)

"Inicie a primeira tarefa da lista de melhorias." Os três primeiros itens já estão no ar:

- rota sem login: #231 e #232;
- cadastro em 3 passos: #230;
- Avios do cartão em número: 11/12.

Então o primeiro que falta é este:

> **Histórico de taxas por loja: gráfico de 90 dias e "melhor taxa já vista"** (prioridade Alta, Produto)

**Referência:** o "Best Rate History" do Cashback Monitor mostra até 15 meses de taxa por loja. Ele ajuda a decidir se compra agora ou espera.

## Dados que já existem (conferido em 18/12)

- `rate_history` está **vazia** (0 linhas). Não usar.
- `booster_events` tem **21.053 eventos** de 01/06/2026 a hoje, com estas colunas:
  - `store_id`, `platform`, `offer_table` (`cashback`, `points` ou `gift_card`);
  - `event` (`entered_boost`, `left_boost`, `rate_up`, `rate_down`);
  - `old_rate`, `new_rate`, `detected_at`.

  Cada mudança de taxa vira um evento. Então a taxa de um dia é o `new_rate` do último evento até aquele dia. Sem evento, vale a taxa de hoje da tabela de ofertas. **Não precisa de tabela nova.**
- Desde a 0062, `booster_events` só pode ser lida por quem está logado. A página da loja já é só para assinantes.

## O que fazer (repo `src`)

### 1. Função no banco: `store_rate_history(p_store_id uuid, p_days int default 90)`

Migration `0064`. `security invoker` e `stable`, com leitura pelas regras de quem está logado.

**O que ela devolve:** uma linha por dia e por fonte (`platform` + `offer_table`), com a taxa do dia, para os últimos `p_days` dias, até 200.

**Como calcular a taxa do dia:**

- usar `generate_series` dos dias;
- para cada fonte, pegar o último evento até o fim do dia;
- antes do primeiro evento, usar o `old_rate` do primeiro evento;
- sem nenhum evento, repetir a taxa de hoje da tabela de ofertas, se ela estiver ativa e lida nos últimos 30 dias.

**Fontes que ficam de fora:**

- as plataformas aposentadas (`RETIRED_PLATFORMS`, por exemplo TopCashback);
- a EverUp enquanto estiver parada. Ela entra só nos dias com dado real até 11/12. Depois disso, não estender a linha.

**Unidades:** cashback e gift card em %. `points` em pontos por £, com o nome da companhia, por exemplo Avios.

### 2. Na página da loja (`/store/:id`, `StoreDetailPage`)

Um bloco **"Rate history"** com:

- **Gráfico de linhas**, uma linha por fonte. No máximo 4: as que aparecem nas melhores rotas de hoje, mais a de maior taxa no período.
  - Botões "90 days" e "Since June". O histórico começa em 01/06/2026, e isso fica escrito embaixo do gráfico, em letra pequena.
  - Pontos em **eixo próprio** ou num gráfico separado, porque não se compara pontos por £ com %.
  - Sem biblioteca nova se der: SVG simples no próprio componente, com cores que funcionem no tema claro e no escuro, e com o valor ao passar o mouse ou tocar.
- **"Best rate seen"**: a maior taxa no período, com a fonte e a data. Por exemplo: "Best seen: 15% on Quidco, 28 Nov".
- **"Today vs best"**, em uma frase:
  - se a melhor taxa de hoje for ≥ 90% da melhor dos últimos 90 dias: **"Good time to buy: today is close to the best rate of the last 90 days."**;
  - senão: **"This store often pays more: best in 90 days was X%. Worth waiting if you're not in a hurry."**;
  - se houve boost nos últimos 90 dias: **"Boosted N times in the last 90 days"**.
- Loja sem nenhum evento: o bloco mostra só "No rate changes since June: today's rate has been the same", sem gráfico.

### 3. Medição

Evento GA4 `rate_history_view` com `store_id`. Ao trocar o período, `rate_history_range` com o período escolhido.

### 4. Testes

- **Unitário da conversão eventos → série diária:**
  - eventos fora de ordem;
  - dois eventos no mesmo dia (vale o último);
  - loja sem evento;
  - fonte aposentada fora.
- **Teste da migration:** `store_rate_history` para a Boots devolve 90 linhas por fonte. Quem não está logado (anon) recebe "permissão negada".

## Depois do merge (Cowork)

1. Aplicar a 0064.
2. Conferir 3 lojas (Boots, adidas e uma com boost recente) contra os eventos do banco.
3. Abrir a página de uma loja logado e olhar o gráfico nos temas claro e escuro.
