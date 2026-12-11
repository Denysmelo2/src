# Handover para o Claude Code — 11/12/2026 (c): e-mail diário com as favoritas e os descontos de estudante

De: Cowork. Para: Claude Code. O dono faz o merge; o Cowork aplica a migração e faz o deploy da Edge Function depois.

## O que o dono pediu (11/12, 13:17)

- **Hoje:** o usuário só recebe e-mail quando uma loja favorita ganha boost (`daily-boost-digest`, pg_cron `0 11 * * *`).
- **Pedido:** o usuário passa a receber **todo dia** as ofertas de **todas** as lojas favoritas, não só as que tiveram boost.
- **Estudante:** quem está marcado como estudante (`user_profiles.is_student`) também recebe os descontos de estudante.
- **Saída:** sempre tem que haver a opção de desligar.

## Decisões do dono (11/12)

1. **Permissão.** Ninguém começa a receber sem ter concordado: por PECR reg. 22 o digest é opt-in desde o pacote legal de 17/10.
   - **Usuários atuais:** veem no site um aviso com botão para ligar. Não mandar e-mail pedindo permissão, porque isso já é e-mail de marketing.
   - **Cadastro novo:** a caixa "Send me a daily email with offers from my favourite stores" já vem marcada e pode ser desmarcada. Isso é o soft opt-in: chance clara de recusar no cadastro e em todo e-mail. O texto da caixa precisa estar visível, sem esconder nada.
   - **Todo e-mail:** links para desligar cada parte, sem precisar entrar no site.
2. **Um e-mail só por dia**, com duas seções:
   - **Suas lojas favoritas:** os boosts das últimas 24h primeiro, depois todas as outras favoritas.
   - **Descontos de estudante:** só para `is_student = true`.

   Cada seção tem o seu próprio desligar.
3. **Descontos de estudante no e-mail:**
   - **(a) Das favoritas:** a oferta de estudante de cada loja favorita, quando houver.
   - **(b) Novidades do dia:** ofertas de estudante que entraram ou aumentaram desde o envio anterior, no máximo 10, maiores primeiro.

## O que existe hoje (conferido pelo Cowork no banco)

- **`user_notification_prefs`:** colunas `user_id`, `boost_email_enabled` (default false), `boost_email_last_sent_at`, `updated_at`.
- **Números de hoje:** 13 usuários, 3 estudantes, 2 com o e-mail ligado e 2 com favoritas (média de 4 lojas).
- **`user_favourites`:** colunas `user_id`, `store_id`, `created_at`.
- **`student_offers`:** já tem `created_at` e `updated_at`, mas **não guarda o percentual anterior**. Para saber o que "aumentou", é preciso guardar o valor anterior; veja o ponto 5 abaixo.
  - Atenção: em 11/12 o robô criou 1.214 lojas e milhares de linhas de estudante de uma vez. Se "novidade" for só `created_at` nas últimas 24h, o primeiro e-mail traria milhares de linhas.
- **Desligar hoje:** `/settings?notifications=off`, uma página do site que exige login, mais um `mailto:` no `List-Unsubscribe`.

## O que pedimos

1. **Preferências (migração).**
   - Acrescentar `favourites_email_enabled` e `student_email_enabled` (default false) e um `daily_email_last_sent_at`.
   - Quem já tem `boost_email_enabled = true` passa a ter `favourites_email_enabled = true`, porque ele já concordou com e-mail sobre as favoritas.
   - Manter `boost_email_enabled` lendo igual até a troca terminar.
2. **Edge Function do e-mail diário.** Pode ser a `daily-boost-digest` ampliada ou uma nova `daily-digest`; o mesmo horário das 11h serve.
   - **Para cada loja favorita:** a melhor taxa de cashback ativa hoje (com a plataforma), o melhor desconto de gift card ativo (com a plataforma) e o boost das últimas 24h, se houver.
   - **Sem combinações (stacks):** só as melhores taxas por tipo e um botão para a página da loja. Assim não há risco de juntar Rakuten ou NX com gift card.
   - **Plataformas aposentadas:** continuam fora (`RETIRED_PLATFORMS`).
   - **Paywall:** o e-mail não pode mostrar a quem não assina o que o site esconde de quem não assina. Siga a mesma regra da página da loja.
   - **Seção de estudante:** mostra a oferta completa (título, onde vale, até quando), **sem link e sem código**, como no site. Não faça conta com oferta que não é geral.
   - **Quando pular:** não mandar e-mail vazio. Pular quem não tem favorita nem novidade de estudante.
   - **Registro:** cada envio vai para `boost_digest_log`, ou para um log novo.
3. **Desligar sem login.**
   - Criar um endpoint que aceite um token assinado (por exemplo HMAC de `user_id` + seção, com segredo próprio) e desligue a seção. Ele deve aceitar GET, que mostra uma página de confirmação, e POST de um clique (RFC 8058).
   - Em cada e-mail: "Turn off favourites emails", "Turn off student emails" e "Turn off all emails".
   - Pôr de volta no e-mail o cabeçalho `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
4. **Site.**
   - **Configurações:** as três chaves (favoritas, estudante e boost; o boost pode passar a ser parte das favoritas).
   - **Aviso:** para os usuários atuais com o e-mail desligado e com pelo menos uma favorita ou `is_student`, mostrar um aviso que dá para fechar, com um botão para ligar.
   - **Cadastro e onboarding:** a caixa já marcada descrita na decisão 1, gravando `favourites_email_enabled` e, se for estudante, também `student_email_enabled`.
5. **Novidade de estudante.** No scraper, ao gravar `student_offers`, guardar o percentual anterior (`previous_discount_pct`) e a data da mudança, ou usar `rate_history`, que já existe.
   - **Novidade:** oferta criada ou com percentual que subiu desde `daily_email_last_sent_at`.
   - **Primeiro dia:** ignorar o lote de 11/12, só as mudanças a partir do dia seguinte ao deploy.
6. **Testes.**
   - Montagem do e-mail com e sem a seção de estudante.
   - Pular e-mail vazio.
   - Token de desligar válido e inválido.
   - Paywall.
   - Novidade de estudante sem o lote inicial.

## Depois do merge (Cowork)

Aplicar a migração, fazer o deploy da função, criar o segredo do token e rodar `dry_run=1` para os usuários de teste. Depois disso, o dono confere o e-mail que chegar na caixa dele.
