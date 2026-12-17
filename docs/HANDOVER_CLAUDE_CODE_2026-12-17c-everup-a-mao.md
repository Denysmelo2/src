# Handover para o Claude Code — 17/12/2026 (c): EverUp à mão, teste semanal do bloqueio e "até" na busca pública

De: Cowork. Para: Claude Code. O dono faz o merge.

## Contexto

Desde 12/12 a EverUp responde com a verificação anti-robô do AWS WAF. O robô parou de ler, e a decisão do dono (14/12) foi **não contornar**.

Em 17/12 ele confirmou o plano abaixo:

1. **Atualizar à mão as lojas que mais importam.** Ele confere a taxa no app e anota numa planilha. O Cowork grava no banco.
2. **Pedir os dados à EverUp.** O e-mail para support@everup.uk já foi enviado; ele aguarda resposta.
3. **Testar uma vez por semana se o bloqueio caiu.**

Hoje há **343 ofertas da EverUp ativas**, lidas pela última vez em 11/12. A busca da página inicial (`public-best-route`) mostra a EverUp como melhor rota da adidas (12%) com esse dado antigo.

## O que fazer

### 1. Teste semanal do bloqueio (repo `snapgain-scraper`)

Um modo `EVERUP_PROBE=1` no robô da EverUp que:

- abre **uma única página de loja** (por exemplo, a da Boots), no domingo, junto da rodada das 04:30;
- **não tenta de novo, não troca de contexto e não disfarça nada.** Uma requisição e pronto;
- grava o resultado na tabela `source_freshness`, ou em outra que o `source-alert` já leia:
  - `everup_probe = 'blocked'` quando vier HTTP 202 ou a página do desafio;
  - `'open'` quando a página trouxer a taxa;
- quando der `'open'`, o `source-alert` manda um e-mail ao dono: "A EverUp voltou a abrir para o robô".

Com isso, a EverUp pode voltar no esquema da Picodi: poucas lojas por dia, parando no primeiro bloqueio. **Essa volta só com o sim do dono.**

### 2. `/admin/rates`: confirmar uma loja só (repo `src`)

Hoje só dá para salvar uma linha se o número mudar. O botão "Checked, nothing changed" marca **todas** as ofertas da fonte com a data de hoje. Com a EverUp parada, isso marcaria as 343 taxas de 11/12 como conferidas hoje.

Fazer:

- um botão por linha, **"Same today"**, que grava só `last_verified_at = now()` naquela oferta, pela função `rate-entry`;
- no "Checked, nothing changed", uma confirmação com o número de lojas, por exemplo: "This marks 343 EverUp rates as checked today. Only do this if you looked at all of them."

### 3. Busca pública: mostrar o "até" (repo `src`)

ASOS: o banco tem "até 18 Avios por £1" (`point_offers.conditions = 'Up to'`). O `public-best-route` mostra "900 Avios" sem o "até".

`publicRouteView` deve levar o `conditions` da rota e mostrar **"Up to 900 Avios"**, como o `/compare` já faz. Regerar o `engine.js` (`npm run build:edge`) e atualizar o teste.

## Depois do merge (Cowork)

- Publicar a `public-best-route` (`index.ts` + `engine.js`) e a `rate-entry`.
- Conferir o modo de teste da EverUp numa rodada manual.
