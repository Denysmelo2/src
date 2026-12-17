# Handover para o Claude Code — 17/12/2026 (b): o que falta no e-mail diário

De: Cowork. Para: Claude Code. O dono faz o merge.

## Por que existe este handover

O PR #227 (handover de 17/12, parte A) **recebeu o merge às 10:59**. Às 11:01 o dono completou as regras do e-mail, e eu mandei a versão nova para o mesmo branch, mas o merge já tinha acontecido. O #228 foi feito em cima da primeira versão. **Este handover traz o que ficou de fora.**

## O que já está no ar (17/12, 12:05)

- Migration 0061 aplicada.
- `daily-boost-digest` v17 publicada. Os três arquivos são idênticos aos do `main` (`bcacea9`).
- Teste sem envio (`dry_run=1`): 12 candidatos.

  | Resultado | Contas |
  | --- | --- |
  | Versão `top` | 3 |
  | Versão `free` | 8 |
  | Recebeu o e-mail às 11:00 (`skipped_recent`) | 1 |
  | `skipped_empty` / `skipped_not_premium` | 0 |

- Prévias com os dados reais de hoje: as três versões saem certas, com o rodapé, os links de cancelar e o endereço.
- Contas criadas pelo Google: cobertas pelo gatilho novo, que liga o e-mail por padrão.

## As regras do dono (17/12, 11:01)

1. **Todo tipo de cadastro e login entra:**
   - e-mail e senha;
   - Google;
   - convite do `stripe-webhook`;
   - qualquer provedor que venha depois.
2. **Todo mundo recebe todos os dias:**
   - alertas;
   - boosts;
   - qual loja está pagando mais;
   - qual estratégia usar;
   - instruções de como começar a usar as técnicas do SnapGain para economizar e converter em passagens aéreas (Avios), com dicas.
3. **"Só favoritas" só vale quando a pessoa escolhe.** Só quem mudar a notificação para "só minhas favoritas" passa a receber apenas o que marcou.
4. **Sem favoritas, recebe o e-mail geral**, mesmo com "só favoritas" marcado.

## O que fazer (repo `src`)

### 1. Ninguém fica de fora, mesmo se o gatilho falhar

Migration `0062`.

**Recebe por padrão.** `list_daily_email_recipients()` com `LEFT JOIN user_notification_prefs`. Conta sem linha de preferências conta como **ligada**.

O gatilho tem `EXCEPTION WHEN others THEN RETURN new`. Se ele falhar, a conta fica sem linha e, com o `JOIN` de hoje, nunca recebe.

**Desligar tem que ser explícito.** Coluna `daily_email_enabled boolean not null default true`, que é o interruptor geral.

- Na migration, copiar o estado atual: `= favourites_email_enabled or student_email_enabled`.
- O link "Turn off all emails", o one-click e o interruptor de Settings passam a gravar nela.
- A lista de quem recebe passa a usar só ela. Os outros dois campos viram "quais seções".

**Teste:** uma conta criada pelo Google, sem `daily_email` nos metadados, aparece em `list_daily_email_recipients()`.

### 2. A pessoa escolhe: tudo ou só favoritas

Coluna `daily_email_scope text not null default 'all' check (daily_email_scope in ('all','favourites'))`.

| Escolha | O que recebe |
| --- | --- |
| `all` (padrão) | o **e-mail geral** (item 3), com as favoritas da pessoa no topo, se houver |
| `favourites` | só as novidades das favoritas, mais a parte de estudante se estiver ligada |
| `favourites` com **0 favoritas** | o e-mail geral |

**Onde a pessoa escolhe:**

- em Settings (`#daily-email`), um seletor de três opções:
  - "Everything: boosts, top stores, strategies and tips" (padrão);
  - "Only my favourite stores";
  - "Off";
- em `/alerts` ("My favourites"), um atalho "Email me only about these stores", que grava `favourites`.

**Versão `top`.** Ela deixa de existir como versão separada: um assinante sem novidade nas favoritas recebe o e-mail geral. Pode manter o nome no log, se for mais simples.

### 3. O e-mail geral: seções novas

Uma vez por dia, nesta ordem:

1. **Your stores**, se houver novidade nas favoritas: o que já existe.
2. **Boosted today**: o `topBoosts` de hoje (até 8 a 10 lojas).
3. **Paying the most today** (nova): as 5 lojas com a maior taxa do dia, pelo `bestCashback`.
4. **Strategy to try** (nova): uma estratégia de `curated_strategies` por dia, em rodízio, com uma frase de quando ela vale a pena e o link para a página dela.
5. **Getting started tip** (nova): uma dica por dia, na ordem, contando os dias desde o cadastro. O tema é começar a economizar e chegar às passagens com Avios. Por exemplo:
   - pôr os cartões na carteira;
   - o primeiro cashback;
   - o que é um boost;
   - gift card + cashback;
   - Barclaycard Avios (1 Avios por £1);
   - juntar Avios;
   - trocar Avios por voo (Reward Flight Saver);
   - os erros que fazem o cashback não ser registrado.

   Guardar numa tabela `email_tips (day int primary key, title text, body text, link text)`. A primeira leva, de 14 a 21 dicas, sai do playbook, do `/learn/platforms` e do e-book.

   **Abrir o PR com o texto das dicas no corpo, para o dono revisar antes do merge.**

   Depois da última, recomeçar.
6. **Students**: o que já existe.

As seções 2 a 5 sempre têm conteúdo, então o e-mail sai todos os dias.

### 4. A versão gratuita

Pedido do dono: ela diz **qual loja está pagando mais e qual estratégia usar**. Hoje ela mostra só nomes de loja.

Regras:

- **Boosted today** e **Paying the most today**: nome da loja **e a taxa**.
  - Sem a plataforma, sem a rota e sem gift card.
  - Em cada loja, o botão "See the best route", que leva ao teste grátis.
- **Strategy to try**: o nome da estratégia e a frase de quando ela vale a pena. Os passos ficam no site.
- **Getting started tip**: completa.

### 5. Testes

Unitários do `digest.ts` para cinco casos:

- assinante com favoritas;
- assinante sem favoritas;
- `scope = favourites` com favoritas;
- `scope = favourites` sem favoritas (tem que cair no e-mail geral);
- não assinante.

## Depois do merge (Cowork)

1. Aplicar a 0062.
2. Publicar a `daily-boost-digest` e a `email-unsubscribe`.
3. Rodar `dry_run=1`: 12 de 12 enviadas.
4. Prévia de cada versão.
5. Criar uma conta de teste pelo Google e conferir que ela aparece na lista.
