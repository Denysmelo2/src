# Handover para o Claude Code — 18/12/2026 (e): app instalável (PWA) e notificações push

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (18/12, 14:16)

O Code está sem tarefa. O item 10 da lista de melhorias (alerta de taxa) está feito: a 0069 foi aplicada, a `rate-alerts` v2 foi publicada e o dry run passou. O próximo item é:

> **App instalável (PWA) com notificações push dos boosts das favoritas** (Alta, Retenção)

**Referência:** desde o iOS 16.4, um web app adicionado à Tela de Início recebe push. No Reino Unido isso funciona; a restrição é só na UE. Um boost que acaba no mesmo dia chega mais rápido por push do que por e-mail.

**Como medir:** instalações, % de pessoas que aceitam push e cliques nos avisos.

## O que já existe (conferido em 18/12, main em `bf40dff`)

- **Não há manifest nem service worker.** O `index.html` tem `theme-color #7c3aed` e `apple-touch-icon` apontando para `/snapgain-mascot.png`, que mede 659×1262 e não é quadrado.
- **A CSP do `vercel.json` já permite** `worker-src 'self' blob:` e `manifest-src 'self'`. O envio do push sai da Edge Function, então a CSP não muda.
- Ícones disponíveis em `public/`:
  - `snapgain-logo.png`: 1283×1255, quase quadrado. É a melhor base.
  - `favicon.png`: 382×457.
  - `snapgain-bigger.png`: 2607×1707.
- **Boosts:** a tabela `booster_events` tem as colunas `store_id`, `platform`, `offer_table`, `event` (`entered_boost`, `left_boost`, `rate_up`, `rate_down`), `old_rate`, `new_rate` e `detected_at`.
  - Nos últimos 14 dias, quase todos os eventos foram gravados entre 00h e 07h de Londres, pelas rodadas das 03:00 e 04:30. Houve um pouco entre 10h e 12h.
- **Favoritas:** tabela `user_favourites`. Hoje só 2 pessoas têm favoritas.
- **Alertas de taxa:** a `rate-alerts` roda às 07:30 de Londres (0068/0069). A regra de disparo está em `rate-alerts/alerts.ts`: um aviso por subida.
- **E-mail diário:** `daily-boost-digest`, às 11:00. Tem versão de assinante e versão gratuita. `digest.ts` já sabe escrever "Platform: now boosted (x%)".
- **Preferências:** `user_notification_prefs`, com `daily_email_enabled`, `rate_alert_email_enabled` e outras.
- **Páginas:** `/alerts` (`AlertsPage`, "My favourites") e `SettingsPage`.

## O que fazer

### 1. Tornar o site instalável

1. **Manifest** em `public/manifest.webmanifest`:
   - `name` "SnapGain", `short_name` "SnapGain";
   - `start_url` "/home?source=pwa", `scope` "/", `display` "standalone";
   - `theme_color` "#7c3aed" e `background_color` branco;
   - ícones de 192 e 512, e uma versão `maskable` de 512.
2. **Ícones** novos em `public/icons/`, feitos a partir do `snapgain-logo.png`:
   - quadrados, com fundo sólido;
   - na versão maskable, o desenho fica dentro da área segura de 80%;
   - um `apple-touch-icon` de 180×180 quadrado, que substitui o mascote no `index.html`.
3. No `index.html`:
   - `<link rel="manifest">`;
   - `<meta name="apple-mobile-web-app-capable" content="yes">`;
   - `apple-mobile-web-app-title` "SnapGain".
4. **Service worker** em `public/sw.js`, registrado no `main.jsx` só em produção.
   - Ele cuida de três coisas: `push`, `notificationclick` e uma página offline simples.
   - **Não guardar em cache nada do Supabase nem as taxas.** Taxa velha mostrada como de hoje é pior do que tela de "sem conexão".
   - No `vercel.json`, `sw.js` e o manifest saem com `Cache-Control: no-cache`, para uma versão nova chegar logo.
5. **Instalar:**
   - **Android/Chrome:** guardar o `beforeinstallprompt` e mostrar o botão **"Install the app"**.
   - **iPhone fora do modo instalado:** mostrar os passos "Share → Add to Home Screen", com uma linha dizendo que no iPhone os avisos só funcionam depois disso.
   - Esconder tudo isso quando o site já roda instalado (`display-mode: standalone` ou `navigator.standalone`).

### 2. Banco (migration `0070_push_subscriptions`)

Tabela `push_subscriptions`:

| coluna | tipo e regra |
| --- | --- |
| `id` | uuid, chave primária |
| `user_id` | uuid, aponta para `auth.users`, com `on delete cascade` |
| `endpoint` | text, único |
| `p256dh` | text |
| `auth` | text |
| `user_agent` | text, para mostrar "iPhone", "Android" ou "Computador" na lista de aparelhos |
| `created_at` | timestamptz, padrão `now()` |
| `last_success_at` | timestamptz |
| `fail_count` | int, padrão 0 |

- **RLS:** cada pessoa lê, cria e apaga só as próprias linhas. Visitante (anon) não vê nada.
- **Limite:** 10 aparelhos por conta, aplicado num gatilho `before insert`.

Colunas novas em `user_notification_prefs`:

- `push_boost_enabled`, boolean, padrão `true`;
- `push_rate_alert_enabled`, boolean, padrão `true`.

Elas só valem para quem já ativou o push. Sem linha em `push_subscriptions`, nada é enviado.

**Chaves VAPID:** o Cowork guarda as duas no Vault do Supabase, com os nomes `vapid_private_key` e `vapid_public_key`, depois do merge desta tarefa e com o OK do dono.

- Função `get_vapid_keys()`, `security definer`, só para o service role. Mesmo padrão de revoke/grant e checagem final da 0068.
- O site usa a chave **pública** pela variável de ambiente `VITE_VAPID_PUBLIC_KEY`. O Cowork coloca essa variável na Vercel; a chave pública não é segredo.
- A chave privada **nunca** vai para o repositório, o chat ou um log.

### 3. Ativar o push

Na `/alerts`, perto das favoritas e dos alertas de taxa, e também nas configurações, um cartão **"Get alerts on your phone"**:

- O botão **"Turn on"**, sempre num toque da pessoa (o iPhone exige isso):
  1. chama `Notification.requestPermission()`;
  2. chama `pushManager.subscribe` com `userVisibleOnly: true` e a chave pública;
  3. grava a inscrição em `push_subscriptions`.
- **Estados do cartão:**
  - não suportado;
  - iPhone ainda não instalado (mostra os passos);
  - permissão negada (explica como liberar nos ajustes do aparelho);
  - ligado: lista os aparelhos, com "Remove" em cada um e um botão **"Send a test"**.
- **Dois interruptores:** "Boosts on my favourites" e "My rate alerts".
- **"Send a test":** chama a função nova (abaixo) com `test=1`, só para os aparelhos da própria pessoa, autenticado pelo JWT dela.

### 4. Enviar

**Função nova `push-notify`.** Mesma autenticação da `daily-boost-digest` para o cron. A rota `test=1` aceita o JWT da própria pessoa.

- **Envio Web Push com VAPID:** use `jsr:@negrel/webpush` ou `npm:web-push`, o que funcionar no Deno da Supabase. Confira num deploy de teste antes de escrever o resto.
- **Resposta 404 ou 410 do serviço de push:** apagar a inscrição.
- **Outros erros:** somar 1 em `fail_count`. Com 5 falhas seguidas, apagar a inscrição.

**a) Boosts das favoritas**

- Roda às **08:05 de Londres**. Use o mesmo truque de horário de verão da 0067: cron `5 7,8 * * *` e checar a hora.
- Pega os eventos `entered_boost` e `rate_up` desde o último envio, nas lojas favoritas de cada pessoa com `push_boost_enabled`.
  - Guardar "desde quando" num log, para não repetir nem pular nada.
- **No máximo 1 push de boost por pessoa por dia:**
  - com um boost: **"Boots is boosted: 12% on Quidco (was 6%)"**;
  - com vários: **"3 of your favourites are boosted today"**.
- **Ao tocar no aviso:** abre `/store/<slug>`, ou `/alerts` quando há vários.

**b) Alertas de taxa**

- A `rate-alerts` (07:30), quando um alerta dispara, também manda push para os aparelhos da pessoa com `push_rate_alert_enabled`.
- O texto é o mesmo do assunto do e-mail: **"Boots is paying 10% today (your alert: 8%)"**.
- O e-mail continua igual. As duas mensagens saem juntas.
- **Uma coisa só decide se o alerta disparou:** `alerts.ts`. O push só reaproveita o resultado.
- `is_above` continua sendo gravado só depois do envio do **e-mail**, como hoje. Uma falha de push não muda a regra de disparo.

**c) Versão gratuita e de assinante**

Mesma regra dos e-mails:

- **assinante:** loja, taxa e plataforma;
- **gratuita:** loja e taxa, sem a plataforma. O toque abre a página da loja, que mostra o resto conforme o plano.

**d) Log**

- No `boost_digest_log`, com `kind` `'push_boost'`, `'push_rate_alert'` ou `'push_test'`.
- Com `dry_run=1`: monta tudo, registra `dry_run` e não envia nada. Igual às outras funções.

### 5. Testes

- Testes de unidade para a montagem dos avisos: texto de um boost e de vários, versão gratuita e de assinante, o limite de 1 por dia e a limpeza com 404/410.
- Testes do cartão: os estados de iPhone instalado, iPhone não instalado, permissão negada, suportado e não suportado.

## Ordem de entrega

Um PR com:

- a migration `0070`;
- a função `push-notify`;
- a mudança na `rate-alerts`;
- o cron;
- o site: manifest, ícones, `sw.js` e o cartão.

No corpo do PR, liste para o Cowork:

1. aplicar a `0070`;
2. guardar as chaves VAPID e colocar a `VITE_VAPID_PUBLIC_KEY` na Vercel;
3. publicar `push-notify` e `rate-alerts`;
4. rodar `push-notify?dry_run=1`.

O teste de verdade num iPhone instalado é do dono. O Cowork vai guiá-lo passo a passo.

## Fora deste item

- Cache offline das taxas.
- Notificação de outras coisas: e-mail diário, dicas, estudantes.
- Push para quem não tem conta.
