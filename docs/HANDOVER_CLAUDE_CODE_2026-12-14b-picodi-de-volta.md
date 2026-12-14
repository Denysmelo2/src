# Handover para o Claude Code — 14/12/2026 (b): a Picodi de volta, devagar e sem disfarce

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (14/12, 20:39)

Religar a Picodi no robô, enquanto a EverUp está fora (handover de 14/12, "everup-bloqueada").

## Estado hoje

- **Banco:** 891 linhas da Picodi em `cashback_offers`, **todas desligadas**. A última leitura foi em 03/11, quando a Picodi saiu da lista das 08:00 por decisão do dono.
- **Site da Picodi:** as páginas públicas abrem normalmente (`/uk/<loja>` responde 200). Exemplos de 14/12: ASOS "Up To 0.8%" e Boots "Up To 0.5%"; Argos e Currys sem cashback.
- **Robô:** `scrapers/picodi.js` existe e a correção do falso 30% da Temu (73c8857) está nele. Mas ele **contorna o limite do site**:
  - troca o contexto do navegador a cada 30 lojas "to stay under that radar";
  - quando recebe 3 respostas 403 seguidas, troca o contexto e tenta de novo.

  Isso não pode continuar. A regra é a mesma da EverUp: se o site barrar, o robô para.

## O que fazer (repo `snapgain-scraper`)

1. **Tirar a evasão.** Apagar `RECYCLE_EVERY`, a função `recycle()` e a troca de contexto depois de 403. Um contexto de navegador só, do começo ao fim. Ao primeiro 403 ou 429:
   - parar a leitura;
   - gravar o que já foi lido;
   - terminar com a mensagem "Picodi is limiting automated requests — stopped after N pages".
2. **Ler em rodízio, dentro do limite.** O site dá 403 depois de cerca de 50 páginas por sessão, então a rodada diária lê **no máximo 40 lojas** (`PICODI_DAILY_LIMIT`, padrão 40), com pelo menos **3 s** entre as páginas.
   - **Quais 40:** as que têm a leitura mais antiga (`last_verified_at` mais velho, `null` primeiro), entre as lojas da Picodi já conhecidas pela `affiliate_link`.
   - **Ciclo:** com cerca de 340 lojas que têm cashback, cada loja é relida a cada 9 dias, mais ou menos. Isso fica dentro da regra de 30 dias do site.
   - **Lojas novas:** uma vez por semana, no domingo, ler a página `/uk/retailers` (é uma página só) e acrescentar à fila as lojas que não estão no banco.
3. **Sem varredura.** Como a rodada é parcial, o `sweepStaleOffers` não pode desligar quem não foi lido. Uma oferta só é desligada quando a página da própria loja foi lida e não mostra cashback.
4. **"Up to".** A Picodi só mostra "Up To X%". Gravar com `conditions = 'Up to'`, como já é feito, para o site mostrar "até".
5. **Antes de gravar:** rodar à mão com `PICODI_DRY_RUN=1` e pôr no resumo do job 10 lojas com o nome, o % lido e o link, para o Cowork conferir com o site da Picodi.
6. **Workflow:** acrescentar `picodi` ao valor padrão de `scrapers` em `scrape-daily.yml` e tirar o caso especial do "known only de segunda a sábado" (o rodízio substitui isso).

## Do lado do `src`

- **`source-alert`:** acrescentar `picodi` ao `WATCHED`, na rodada das 04:30. Com o rodízio, a loja lida mais recentemente é sempre de hoje, então o alerta só dispara se a Picodi parar de vez.

## Depois do merge (Cowork)

1. Conferir o teste sem gravação: 10 lojas contra o site.
2. Acrescentar `picodi` à lista do job `daily-scrape-dispatch` no banco, que hoje é `jamdoughnut,studentbeans,unidays`.
3. Publicar a `source-alert`.
4. Conferir no dia seguinte quantas lojas da Picodi voltaram e se a rodada terminou verde.
