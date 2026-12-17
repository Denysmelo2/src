# Handover para o Claude Code — 17/12/2026: e-mail para todos, rota sem login e cadastro em 3 passos

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (17/12, 10:50)

Três mudanças da nova lista de melhorias:

- **A.** Mandar o e-mail de alertas **todos os dias para todos os usuários**.
- **B.** Mostrar a melhor rota de **uma loja sem precisar de login**.
- **C.** **Cadastro em 3 passos** que termina na primeira economia em £.

---

## A. E-mail diário para todos

### Decisão do dono

Perguntei sobre o PECR: as contas antigas nunca tiveram a opção de recusar no cadastro. A resposta foi **ligar para todos, inclusive as contas que já existem**, porque "a maioria são e-mails de testes". Continuam valendo:

- o link de cancelar em todo e-mail (`email-unsubscribe`);
- o interruptor em Settings.

### O que o Cowork já fez no banco (17/12)

- Criou a linha em `user_notification_prefs` para as 10 contas confirmadas que não tinham, com estes valores:
  - `favourites_email_enabled = true`;
  - `boost_email_enabled = true`;
  - `student_email_enabled = user_profiles.is_student`.
- A conta sem e-mail confirmado ficou de fora.
- As 2 linhas que já existiam ficaram como estavam.
- Resultado: `list_daily_email_recipients()` devolve **12** (antes eram 2).

### O que ainda impede "todos os dias para todos"

Rodei a `daily-boost-digest` em teste (`dry_run=1`) às 10:55. Com 12 candidatos:

| Resultado | Contas |
| --- | --- |
| Enviado (`sent`) | 1 |
| Pulado: não assinante (`skipped_not_premium`) | 8 |
| Pulado: sem novidade (`skipped_empty`) | 3 |

Ligar o interruptor não basta. A função precisa mudar.

### O que fazer (repo `src`)

1. **Migration `0061_daily_email_default_on.sql`.** A `handle_new_user_email_prefs()` passa a ligar o e-mail **por padrão**: só não liga quando `raw_user_meta_data->>'daily_email' = 'false'`.
   - Assim, quem entra pelo Google (OAuth) também recebe. Hoje essas contas ficam sem linha de preferências e nunca recebem.
   - Manter `student_email_enabled = is_student`.
2. **`signupEmailMetadata(dailyEmail)`** (`src/lib/emailPrefs.js`) manda `{ daily_email: false }` quando a caixa é desmarcada. Hoje ele manda `{}`, o que viraria "ligado" com a migration nova. Atualizar o teste.
3. **`daily-boost-digest` para não assinantes:** em vez de pular, mandar uma versão gratuita.
   - Ela mostra **só o que o site já mostra para quem não assina**. A regra de não revelar nada que o site esconde continua valendo.
   - Por exemplo: os boosts do dia que aparecem para quem não assina, com uma linha "Start your free trial / upgrade to see the best route for each store".
   - Status do log: `sent_free`, ou `sent` com `extra.version = 'free'`.
4. **Sem favoritas ou sem novidade nas favoritas:** em vez de `skipped_empty`, mandar "Today's top boosts", com os maiores boosts do dia no site todo.
   - `skipped_empty` fica só para o caso raro de o site inteiro não ter nada novo no dia.
5. **Prompt no site (`DailyEmailPrompt`):** com o e-mail ligado por padrão, ele quase não aparece mais. Deixe como está; não precisa apagar.
6. **Volume:** são 12 contas hoje. O plano grátis da Resend permite 100 e-mails por dia. Pôr no resumo da função um aviso quando `candidates > 80`, para o dono trocar de plano a tempo.
7. Testes: unitários do `digest.ts` para:
   - a versão gratuita;
   - o "top boosts" de quem não tem favoritas.

### Depois do merge (Cowork)

- Aplicar a 0061.
- Publicar a `daily-boost-digest`, colando o `index.ts` inteiro.
- Rodar `dry_run=1` e conferir que as 12 contas aparecem como enviadas.
- Conferir uma prévia de cada versão (assinante, gratuita, sem favoritas).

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
   - a caixa do e-mail diário, **já marcada** e com texto claro para desmarcar. É a opção de recusar que o PECR pede, importante para quem entrou pelo Google.
3. **Sua primeira economia.** Para a primeira favorita, mostrar a melhor rota com uma compra de exemplo de £50: "You'd get back £X.XX at <loja>".
   - Usar os cartões do passo 1 e o mesmo motor do `/compare`.
   - Botão "See the full route", que abre o `/compare` dessa loja.
   - Se a pessoa pulou o passo 2, usar uma loja popular (por exemplo, a que tiver o maior boost do dia).

### Medição (GA4)

- Os eventos `onboarding_step_1`, `onboarding_step_2`, `onboarding_step_3` e `first_compare`.
- Isso também atende o item "Funil no Google Analytics" da lista de melhorias.

---

## Ordem sugerida

**A** primeiro: é o mais curto e já tem dados no banco. Depois **C**, e por último **B**, porque B pede a RPC nova.

**B e C podem usar a mesma função** de "melhor rota de uma loja". Vale escrevê-la uma vez só.
