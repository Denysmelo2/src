# Handover para o Claude Code — 18/12/2026 (d): alerta de taxa por loja

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (18/12, 13:40)

"Inicia a próxima tarefa." Na lista de melhorias, o próximo item é:

> **Alerta de taxa por loja: "me avise quando a Boots passar de 8%"** (Alta, Retenção)

**Referência:** o Savewise manda e-mail quando a taxa de uma loja bate o limite que a pessoa escolheu.

## O que já existe (conferido em 18/12)

- `user_favourites` (lojas favoritas) e `user_notification_prefs` (e-mail diário).
- **Nenhuma tabela de alerta de taxa.**
- `/alerts` (`AlertsPage`) é a página "My favourites".
- `rate_snapshots` (0067) tira a foto de todas as taxas às **07:15** de Londres, depois das rodadas das 03:00 e 04:30.
- O e-mail diário sai às **11:00** pela Resend. O plano grátis permite 100 e-mails por dia; hoje são 12 por dia.

## O que fazer

### 1. Banco (migration `0068_rate_alerts`)

Tabela `user_rate_alerts`:

| coluna | tipo e regra |
| --- | --- |
| `id` | uuid, chave primária |
| `user_id` | uuid, aponta para `auth.users`, com `on delete cascade` |
| `store_id` | uuid |
| `kind` | text, `'pct'` ou `'avios'` (ver abaixo) |
| `threshold` | numeric, maior que 0 |
| `is_active` | boolean, padrão `true` |
| `is_above` | boolean, padrão `false` (veja a regra de disparo, mais abaixo) |
| `last_triggered_at` | timestamptz |
| `last_triggered_rate` | numeric |
| `created_at` | timestamptz, padrão `now()` |

Os dois tipos de alerta:

- `'pct'`: a melhor taxa em % da loja hoje, cashback ou desconto de gift card, a que for maior;
- `'avios'`: Avios por £1 no Avios eStore.

Regras:

- `unique (user_id, store_id, kind)`.
- **RLS:** cada pessoa lê, cria, muda e apaga só os próprios alertas. Visitante (anon) não vê nada.
- **Limite por conta:** **1 alerta** para quem não assina e **20** para assinante, em teste grátis ou admin. Mesma regra de `can_read_pro()` da 0053. Aplicar num gatilho `before insert`, com mensagem clara.

  *Decisão provisória do Cowork:* 1 alerta grátis serve de amostra para converter. O dono pode mudar.

### 2. A taxa de hoje

Função `store_best_rates(p_store_ids uuid[])`, `security definer`, só para o service role. Para cada loja, ela devolve:

- a melhor taxa em %: o maior valor entre cashback e gift card, ativo e lido nos últimos 30 dias, sem plataformas aposentadas;
- a plataforma dessa taxa;
- se é "up to";
- o melhor Avios/£ do Avios eStore.

**Usar a mesma regra de "fresco" do resto do site.** A EverUp, parada desde 11/12, sai sozinha quando passar de 30 dias.

### 3. Quando dispara

Função nova `rate-alerts`, com `verify_jwt = false` e a mesma autenticação da `daily-boost-digest`. O `pg_cron` roda às **07:30 de Londres**, depois da foto das 07:15. Mesmo truque da 0067 para o horário de verão: rodar `30 6,7 * * *` e checar a hora.

**Regra de disparo:** um aviso por subida, sem repetir enquanto a taxa continuar acima.

- Taxa de hoje ≥ `threshold` e `is_above = false`: **manda o e-mail**, grava `is_above = true`, `last_triggered_at` e `last_triggered_rate`.
- Taxa de hoje ≥ `threshold` e `is_above = true`: não manda nada, porque já avisou.
- Taxa de hoje < `threshold`: grava `is_above = false`, e o alerta fica armado de novo.

**Um e-mail por pessoa por dia,** com todos os alertas dela que dispararam hoje.

Assunto, por exemplo: **"Boots is paying 10% today (your alert: 8%)"**. Com mais de um: **"3 of your rate alerts went off today"**.

**Conteúdo:**

- **Assinante:** loja, taxa de hoje, o limite escolhido, a plataforma e o botão **"See the best route"**, que abre a página da loja.
- **Quem não assina:** loja, taxa e limite. Sem plataforma e sem rota, a mesma regra do e-mail gratuito. Botão "Start your free trial to see the best route".

**Rodapé:**

- "Manage your alerts" (`/alerts`) e "Turn off this alert", um link assinado que desliga só aquele alerta, sem login. Reaproveitar o `_shared/emailToken.ts` com uma seção nova, por exemplo `alert:<id>`.
- Mais o link "Turn off all emails" que já existe.

**Teste sem envio:** `dry_run=1`, como no e-mail diário.

Guardar um log, em `boost_digest_log` com `kind = 'rate_alert'` ou numa tabela própria.

**Volume:** somar ao aviso de mais de 80 e-mails por dia que já existe, contando e-mail diário mais alertas.

### 4. Na tela

**Página da loja (`/store/:slug`)**, perto do bloco "Rate history":

- botão **"Alert me when this store pays X% or more"**;
- o campo já vem preenchido com o **"best seen" dos últimos 90 dias**, que a 0064 já calcula;
- um segundo campo, opcional, para Avios por £1, quando a loja tiver Avios;
- se a pessoa já tem alerta na loja, mostrar "Alert on at 8% · Edit · Remove".

**`/alerts`:** uma seção nova, **"Rate alerts"**, com a lista dos alertas. Cada um mostra:

- a loja e o limite;
- a taxa de hoje;
- a data do último aviso;
- os botões ligar/desligar, editar e apagar.

**Limite atingido:**

- quem não assina, ao tentar o 2º alerta, vê "Free accounts have 1 rate alert. Start your free trial for up to 20." com botão para `/pricing`;
- assinante no 20º vê só a mensagem.

**Medição (GA4):** `rate_alert_created` (com `kind`), `rate_alert_deleted` e `rate_alert_email_click`.

### 5. Testes

- Disparo: abaixo → acima avisa uma vez. Acima → acima não repete. Acima → abaixo → acima avisa de novo.
- Limite de 1 alerta para quem não assina e de 20 para assinante.
- RLS: uma pessoa não lê nem muda o alerta de outra.
- O e-mail gratuito não mostra plataforma.

## Depois do merge (Cowork)

1. Aplicar a 0068 e publicar a `rate-alerts`.
2. Criar 2 alertas de teste na conta do dono:
   - um abaixo da taxa de hoje (tem que disparar);
   - um acima (não pode disparar).
3. Rodar `dry_run=1` e conferir a prévia, nas versões assinante e gratuita.
4. No dia seguinte, conferir se o job das 07:30 rodou sozinho.
