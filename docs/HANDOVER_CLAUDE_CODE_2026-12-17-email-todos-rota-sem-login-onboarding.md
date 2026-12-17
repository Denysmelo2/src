# Handover para o Claude Code — 17/12/2026: e-mail para todos, rota sem login e cadastro em 3 passos

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (17/12, 10:50)

Três mudanças da nova lista de melhorias:

- **A.** Mandar o e-mail de alertas **todos os dias para todos os usuários**, de qualquer tipo de login, com boosts, lojas que mais pagam, estratégia e dicas para começar.
- **B.** Mostrar a melhor rota de **uma loja sem precisar de login**.
- **C.** **Cadastro em 3 passos** que termina na primeira economia em £.

---

## A. E-mail diário para todos

### Decisões do dono

**17/12, 10:50 — todas as contas, inclusive as antigas.** Perguntei sobre o PECR: as contas antigas nunca tiveram a opção de recusar no cadastro. A resposta foi **ligar para todos, inclusive as contas que já existem**, porque "a maioria são e-mails de testes". Continuam valendo:

- o link de cancelar em todo e-mail (`email-unsubscribe`);
- o interruptor em Settings.

**17/12, 11:01 — as regras completas:**

1. **Todo tipo de cadastro e login entra.** Hoje são três, e todos criam a linha em `auth.users`:
   - e-mail e senha (`AuthForm`);
   - Google (`OAuthButtons`);
   - convite do `stripe-webhook` (`inviteUserByEmail`), para quem assina antes de criar a conta.

   Um provedor novo no futuro (Apple, por exemplo) tem que entrar sem mudar nada.
2. **Todo mundo recebe**, todos os dias:
   - alertas;
   - boosts do dia;
   - instruções de como começar a usar as técnicas do SnapGain para economizar e converter em passagens aéreas (Avios), com dicas.
3. **"Só favoritas" só vale quando a pessoa escolhe.** Só quem mudar a notificação para "só minhas favoritas" passa a receber apenas o que marcou.
4. **Sem favoritas, recebe o e-mail geral**, mesmo com "só favoritas" marcado. Ele diz:
   - quais lojas estão com boost;
   - qual loja está pagando mais;
   - qual estratégia usar.

### O que o Cowork já fez no banco (17/12)

- Criou a linha em `user_notification_prefs` para as 10 contas confirmadas que não tinham, com estes valores:
  - `favourites_email_enabled = true`;
  - `boost_email_enabled = true`;
  - `student_email_enabled = user_profiles.is_student`.
- `list_daily_email_recipients()` devolve 12 (antes eram 2). A conta que ainda não confirmou o e-mail entra quando confirmar (veja o item 1 abaixo).

### Como está hoje

Rodei a `daily-boost-digest` em teste (`dry_run=1`) às 10:55. Com 12 candidatos:

| Resultado | Contas |
| --- | --- |
| Enviado (`sent`) | 1 |
| Pulado: não assinante (`skipped_not_premium`) | 8 |
| Pulado: sem novidade (`skipped_empty`) | 3 |

O e-mail de hoje só fala das favoritas.

### O que fazer (repo `src`)

#### 1. Ninguém fica de fora, qualquer que seja o login

Migration `0061_daily_email_for_everyone.sql`.

**Recebe por padrão.** A `list_daily_email_recipients()` passa a usar `LEFT JOIN user_notification_prefs` e devolve toda conta que cumpre as três condições:

- tem `email`;
- tem `email_confirmed_at` preenchido (Google e convite já vêm confirmados);
- **não desligou o e-mail**.

Conta sem linha de preferências conta como **ligada**. Assim não importa por onde a pessoa entrou, nem se um gatilho falhou.

**Desligar tem que ser explícito.** Coluna nova `daily_email_enabled boolean not null default true`, que é o interruptor geral.

- Na migration, copiar o estado atual para ela: `daily_email_enabled = favourites_email_enabled or student_email_enabled`. Hoje são 12 contas, todas ligadas.
- O link de cancelar "all" e o interruptor de Settings passam a gravar nela.

**Cadastro.** A `handle_new_user_email_prefs()` cria a linha para **toda** conta nova. O e-mail fica ligado, a não ser que `raw_user_meta_data->>'daily_email' = 'false'`.

`signupEmailMetadata()` passa a mandar `{ daily_email: false }` quando a caixa é desmarcada. Hoje manda `{}`. Atualizar o teste.

#### 2. O que a pessoa escolhe

Coluna nova `daily_email_scope text not null default 'all' check (daily_email_scope in ('all','favourites'))`.

| Escolha | O que recebe |
| --- | --- |
| `all` (padrão de todo mundo) | o **e-mail geral** do item 3, com as favoritas no topo se a pessoa tiver alguma |
| `favourites` | **só** as novidades das lojas favoritas, mais a parte de estudante se ela estiver ligada |
| `favourites` com **0 favoritas** | o e-mail geral, igual a `all` (regra 4 do dono) |

**Onde a pessoa escolhe:**

- em Settings, um seletor de três opções:
  - "Everything: boosts, top stores, strategies and tips" (padrão);
  - "Only my favourite stores";
  - "Off";
- na página de favoritas (`/alerts`, "My favourites"), um atalho "Email me only about these stores", que grava `favourites`.

O link de cancelar no rodapé continua igual.

#### 3. O e-mail geral (`daily-boost-digest`)

Um e-mail por dia por pessoa, com estas seções, nesta ordem:

1. **Your stores**, só se a pessoa tiver favoritas com novidade: o que já existe hoje.
2. **Boosted today**: as lojas com boost novo ou que acaba hoje, até 8, ordenadas pelo ganho.
3. **Paying the most today**: as 5 lojas com a maior taxa do dia. Usar o `bestCashback` de sempre, que já respeita "até X%" e a regra de não somar Rakuten ou NX com gift card.
4. **Strategy to try**: uma estratégia de `curated_strategies` por dia, em rodízio, com uma frase de quando ela vale a pena.
5. **Getting started tip**: uma dica por dia, numa sequência contada a partir do cadastro (dia 1, dia 2…). O tema é começar a economizar e transformar em Avios e passagens. Por exemplo:
   - pôr os cartões na carteira;
   - o primeiro cashback;
   - como funciona o boost;
   - gift card + cashback;
   - o cartão Barclaycard Avios (1 Avios por £1);
   - juntar Avios;
   - trocar Avios por voo (Reward Flight Saver);
   - os erros que fazem o cashback não ser registrado.

   Guardar numa tabela `email_tips (day int, title, body, link)`. A primeira leva sai do playbook, do `/learn/platforms` e do e-book. **O dono revisa o texto antes de ir ao ar**; o Cowork confere.

   Depois da última dica, recomeçar com dicas avançadas ou repetir as melhores.
6. **Students**, só para quem é estudante: o que já existe hoje.

**Nunca pular por falta de novidade.** As seções 2 a 5 sempre têm conteúdo. `skipped_empty` só fica para o caso de o banco não responder.

#### 4. Quem não assina recebe também, mas sem entregar o que o site cobra

Hoje o e-mail pula quem não assina (`skipped_not_premium`). O dono quer que todos recebam. Quem não assina, fora do teste grátis, ganha uma versão com estas regras:

- **Boosted today** e **Paying the most today**: nome da loja e a taxa.
  - Sem a rota completa: sem a ordem das plataformas e sem gift card.
  - Em cada loja, o botão "See the best route", que leva a `/pricing` ou ao teste grátis.
- **Strategy to try**: o nome da estratégia e a frase de quando ela vale a pena. Os passos ficam no site.
- **Getting started tip**: completa. É conteúdo de ensino, já aberto em `/learn/platforms` e `/library`.
- No log: `sent`, com `extra.version = 'free'`.

#### 5. Volume e testes

- Hoje são 12 contas. O plano grátis da Resend permite 100 e-mails por dia. Pôr no resumo da função um aviso quando `candidates > 80`.
- Testes unitários do `digest.ts` para cinco casos:
  - assinante com favoritas;
  - assinante sem favoritas;
  - `scope = favourites` com favoritas;
  - `scope = favourites` sem favoritas (tem que cair no e-mail geral);
  - não assinante.
- Um teste da migration: uma conta criada pelo Google, sem `raw_user_meta_data.daily_email`, aparece em `list_daily_email_recipients()`.

### Depois do merge (Cowork)

1. Aplicar a 0061.
2. Publicar a `daily-boost-digest` e a `email-unsubscribe`, colando os `index.ts` inteiros.
3. Rodar `dry_run=1` e conferir:
   - as 12 contas aparecem como enviadas, com nenhuma pulada;
   - uma prévia de cada versão: assinante, não assinante, sem favoritas e só favoritas.
4. Criar uma conta de teste pelo Google e conferir que ela aparece na lista de quem recebe.

---

## B. Melhor rota de 1 loja sem login

### Hoje

`/compare` e `/store/:storeId` estão atrás do `ProtectedRoute`. Quem visita a página inicial cai na tela de cadastro antes de ver qualquer número.

### Referência

O Cashback Monitor deixa pesquisar sem conta. A pessoa vê o valor antes de se cadastrar.

### O que fazer

1. **Caixa de busca na página inicial (`LandingPage`):** "See the best way to buy at any store". A pessoa escolhe **1 loja** e vê, ali mesmo:
   - o melhor caminho (as plataformas da combinação, em ordem);
   - o total em % e em £ para uma compra de exemplo de £50;
   - os outros caminhos **borrados**, com o botão "Create a free account to see every route and save your stores".
2. **Dados:** criar uma RPC `security definer`, por exemplo `public_best_route(store_id uuid)`, que o visitante anônimo pode chamar.
   - Ela devolve **só a melhor rota daquela loja**. Nada de tabela inteira, de lista de estratégias ou de taxas de outras lojas.
   - Usar **o mesmo motor do `/compare`**, para manter as regras:
     - Rakuten e NX nunca somados com gift card;
     - oferta de estudante sem link e sem código.
3. **Limite leve:** 3 buscas por visitante (`localStorage`). Na 4ª, aparece o convite para criar a conta. Não é uma trava de segurança; a RPC já só devolve uma loja por chamada.
4. **Links:** o botão da plataforma pode abrir o link de afiliado, igual ao `/compare`.
5. **Medição (GA4):** os eventos `public_route_view` e `public_route_signup_click`.

---

## C. Cadastro em 3 passos até a primeira economia

### Hoje

Em 17/05 a Bárbara reduziu o `OnboardingPage` a **1 passo** (`StepWelcome`). O `StepWallet` e o `StepDone` ainda estão no arquivo. O dono pediu os 3 passos de novo, agora terminando na economia.

### Referência

Apps de finanças que entregam valor na primeira semana retêm muito mais. Segundo a Amplitude, em 3 meses os melhores retêm 19,5%; a mediana, 4,6%.

### Os 3 passos

Todos com "Skip" e com a barra de progresso que já existe.

1. **Seus cartões.** Reaproveitar o `StepWallet`: Barclaycard Avios, Amex, Monzo e outros.
2. **Suas lojas.** A pessoa escolhe até 5 favoritas de uma grade de lojas populares, com busca. Na mesma tela:
   - "I'm a student", que preenche `is_student`, se ainda não estiver marcado;
   - a caixa do e-mail diário, **já marcada** e com texto claro para desmarcar. É a opção de recusar que o PECR pede, importante para quem entrou pelo Google. Desmarcar grava `daily_email_enabled = false`.
3. **Sua primeira economia.** Para a primeira favorita, mostrar a melhor rota com uma compra de exemplo de £50: "You'd get back £X.XX at <loja>".
   - Usar os cartões do passo 1 e o mesmo motor do `/compare`.
   - Botão "See the full route", que abre o `/compare` dessa loja.
   - Se a pessoa pulou o passo 2, usar uma loja popular (por exemplo, a que tiver o maior boost do dia).

### Medição (GA4)

- Os eventos `onboarding_step_1`, `onboarding_step_2`, `onboarding_step_3` e `first_compare`.
- Isso também atende o item "Funil no Google Analytics" da lista de melhorias.

---

## Ordem sugerida

**A** primeiro: o banco já está pronto e é a prioridade do dono. Depois **C**, e por último **B**, porque B pede a RPC nova.

**B e C podem usar a mesma função** de "melhor rota de uma loja". Vale escrevê-la uma vez só.
