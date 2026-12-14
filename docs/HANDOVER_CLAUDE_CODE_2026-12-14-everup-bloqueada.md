# Handover para o Claude Code — 14/12/2026: EverUp bloqueia robôs; tirar a EverUp por enquanto

De: Cowork. Para: Claude Code. O dono faz o merge.

## O que aconteceu

A EverUp não é atualizada desde **11/12 às 06:31**. No banco há 343 ofertas ativas com essa data.

- Nas rodadas de 12, 13 e 14/12, `scrapers/everup.js` leu só 5 ou 6 das 371 páginas de marca e parou com "only 6/371 brand pages parsed — format change or blocking". A trava funcionou e o banco não foi tocado.
- **A causa não é mudança de formato.** O Cowork testou em 14/12 e o `parseBrandPage` lê normalmente uma página que chega inteira.
- **A causa é bloqueio.** Desde 12/12 a EverUp põe as páginas atrás do AWS WAF. Depois de cerca de 6 pedidos, a resposta passa a ser **HTTP 202** de 2,5 KB, com o cabeçalho `x-amzn-waf-action: challenge`: um desafio em JavaScript para separar pessoas de robôs. Uma pausa de 3 s entre os pedidos não muda nada.
- `fetchText` trata 202 como sucesso (`res.ok`), por isso o log diz "unparsed" e não "blocked".

**Decisão do dono (14/12):** tirar a EverUp do robô por enquanto. Ele vai pedir os dados à própria EverUp. **Não contornar a proteção**: nada de imitar um navegador, de rodar o desafio, de trocar IP ou contexto para não ser barrado.

## Já feito pelo Cowork no banco

O job `daily-scrape-dispatch` (04:30) agora manda `"scrapers":"jamdoughnut,studentbeans,unidays"`, sem `everup`. Foi feito com `cron.alter_job` e `replace`, como na 0059.

## Pedido

1. **Migração `0060_daily_scrape_without_everup.sql`.** Só para o histórico: faz o mesmo `replace` só se a lista antiga ainda estiver lá; se já estiver aplicada, não muda nada. Rollback nos comentários.
2. **`source-alert`.** Tirar `everup` do `WATCHED`, com um comentário de data e motivo. Assim o alerta diário para de citar a EverUp. O Cowork publica a função depois do merge.
3. **`snapgain-scraper/.github/workflows/scrape-daily.yml`.** Tirar `everup` do valor padrão do input `scrapers`, para uma rodada manual não pôr a EverUp de volta. O robô continua no repositório e pode ser rodado à mão com `scrapers=everup`.
4. **`scrapers/everup.js`, mensagem clara.** Tratar a resposta `202` ou o cabeçalho `x-amzn-waf-action` como **bloqueio**, contar à parte ("blocked N") e terminar com "EverUp is blocking automated requests (AWS WAF challenge) — database left untouched". **Não** tentar passar pelo desafio.
5. **As ofertas que já estão no banco** ficam como estão: o site mostra a data e esconde as ofertas com mais de 30 dias, por volta de 10/01/2027. Não desligar nada agora.

## Outras fontes que o dono pediu para avaliar (só para registro, nada a fazer agora)

| Fonte | O que o Cowork viu em 14/12 | Conclusão |
|---|---|---|
| **Tuck** (tuckapp.co) | O site inteiro, até a página inicial, responde **403 "Just a moment…"** (desafio do Cloudflare) | Mesmo caso da EverUp: só com autorização ou dados deles |
| **Purpl Discounts** | As ofertas só aparecem para membros logados e verificados. O sitemap público só tem blog e páginas institucionais. Há programa de afiliados pela Partnerize | Ler a área de membros não; caminho: programa de afiliados / feed |
| **Cheddar** | Continua mostrando só o "up to" do marketing; a taxa real fica no app | Fica desligada, como decidido em 21/11 |
| **Picodi** | Páginas públicas abrem (200). Mostram "Up To 0.5%–0.8%" (ASOS, Boots); Argos e Currys sem cashback. O robô existe e o erro dos 30% da Temu foi corrigido | Dá para religar se o dono quiser; antes, tirar de `picodi.js` a troca de contexto de navegador "to stay under that radar" e ler só devagar, aceitando parar se o site bloquear |
