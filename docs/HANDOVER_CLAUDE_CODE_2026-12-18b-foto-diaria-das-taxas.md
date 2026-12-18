# Handover para o Claude Code — 18/12/2026 (b): foto diária das taxas, para o histórico ficar exato

De: Cowork. Para: Claude Code. O dono faz o merge.

## Por quê

O histórico de taxas (0064, #236) está no ar, e o dono aprovou o gráfico (18/12, 11:26). Só que ele sai de `booster_events`, que só registra **entrada e saída de boost**. Mudança de taxa fora de boost não fica gravada, e aparecem vales e platôs falsos.

**Exemplo real: Boots na Quidco, print do dono em 18/12.**

- 01/12: o evento `left_boost` gravou **1,5%**.
- Hoje a Quidco mostra **6%**.
- O gráfico desenha 1,5% de 01/12 a 17/12 e sobe para 6% hoje. O mais provável é que a taxa estivesse em 6% o período todo.
- Antes de 27/11 a linha mostra ~10%, mas o evento de 27/11 diz `old_rate = 6`.

O "melhor já visto" (20% em 28/11) está certo. O que pode sair errado são os dias entre um evento e outro.

## O que fazer (repo `src`)

### 1. Tabela `rate_snapshots` (migration `0065`)

| coluna | tipo |
| --- | --- |
| `day` | date (dia de Londres) |
| `store_id` | uuid |
| `offer_table` | text (`cashback`, `gift_card` ou `points`) |
| `platform` | text (para pontos, a companhia, por exemplo `British Airways Avios`) |
| `rate` | numeric |

- Chave primária: `(day, store_id, offer_table, platform)`.
- RLS ligada. Leitura só para quem está logado, como em `booster_events` desde a 0062. Escrita só pelo service role.

### 2. A foto do dia

Uma função `snapshot_rates()`, `security definer`, só para o service role. Ela grava **uma linha por loja e fonte ativa**, com a taxa de hoje:

- vale só oferta **ativa** e **lida hoje** (`last_verified_at` no dia de Londres);
- deixa de fora as plataformas aposentadas, a mesma lista da 0064;
- faz `on conflict do update`, para poder rodar de novo no mesmo dia.

**Quando roda:** pelo `pg_cron`, todo dia às **07:15 de Londres**. Nessa hora as rodadas das 03:00 e das 04:30 já terminaram: a das 03:00 acaba perto das 05:45.

**Volume:** dá umas 8 mil linhas por dia (hoje: ~5.600 cashback, ~800 gift cards e ~1.700 pontos ativos). Guardar **400 dias** e apagar o que for mais velho no mesmo job.

### 3. `store_rate_history` passa a usar a foto

A partir do primeiro dia com foto, a taxa de cada dia sai de `rate_snapshots`:

- dia sem foto daquela fonte (por exemplo, a fonte não foi lida) continua com a última foto, **no máximo 3 dias**; depois disso, a linha para;
- antes da primeira foto, continua como hoje, pelos eventos.

Os `boosts` continuam contados de `booster_events`.

**Aviso embaixo do gráfico:** trocar para "History starts on 1 June 2026. Before 19 December 2026 only boosts were recorded, so older lines can miss changes made outside a boost." Usar a data real da primeira foto.

### 4. Testes

- `snapshot_rates()` rodada duas vezes no mesmo dia não duplica linhas.
- `store_rate_history` com foto num dia e evento no mesmo dia: vale a foto.

## Depois do merge (Cowork)

- Aplicar a 0065 e rodar `snapshot_rates()` uma vez à mão.
- Conferir a contagem de linhas e a Boots na Quidco (6% hoje).
- No dia seguinte, conferir que o job das 07:15 rodou.
