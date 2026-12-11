# Handover para o Claude Code — 11/12/2026 (e): links de indicação novos (Avios, Monzo, Revolut)

De: Cowork. Para: Claude Code. O dono faz o merge.

## O que o dono pediu (11/12, 15:57)

1. Conferir se, ao clicar em Avios, o usuário passa pelo link de indicação dele.
2. Trocar os links de indicação do Monzo e do Revolut pelos novos.

Links novos (vale o que está aqui, não o que está no repositório):
- **Avios:** `https://avios.mention-me.com/me/referee/registerko/216557336/882528930/em/618c93a2e26644f98c35cae7f629a05a04c6e29d/ol/cw?epr=1`
- **Monzo:** `https://join.monzo.com/c/8tndnvxb`
- **Revolut:** `https://revolut.com/referral/?referral-code=denysfxts!DEC1-26-AR-SAV-H3&geo-redirect`

## O que o Cowork já fez no banco

- **`platform.affiliate_url`:** os novos links do Monzo e do Revolut foram gravados nas linhas `monzo`, `MONZO_FLEX`, `revolut`, `REVOLUT_METAL` e `REVOLUT_ULTRA`. Pela regra de 24/11, o banco vale mais que o arquivo.
- **`curated_strategies.steps`:** o link antigo do Avios (`…/m/ol/yv2wt-denys-…`), o Monzo antigo (`s2rr0z7`) e o Revolut antigo (`NOV1-25-…`) foram trocados pelos novos em 10 estratégias. Nenhum link antigo sobrou.

## O que falta (código)

1. **`src/lib/affiliateLinks.js`:** trocar no arquivo de reserva:
   - `MILES_AFFILIATE_LINKS.avios` pelo link novo do Avios. Não existe linha do Avios na tabela `platform`, então é esse arquivo que vale para o Avios, por exemplo em `/learn/platforms` e nos passos ao vivo das estratégias.
   - `CARD_AFFILIATE_LINKS.monzo` e `.revolut` pelos novos, para o arquivo bater com o banco.
2. **Rotas de Avios em `/compare`:** hoje o botão "Open British Airways Avios" abre a página da loja no **Avios eStore** (`point_offers.affiliate_link`, por exemplo `avios.com/…/retailers/<loja>/`).
   - **Não trocar esse botão** pelo link de indicação. É ele que faz os Avios da compra serem creditados.
   - **Acrescentar** no primeiro passo da rota de pontos do Avios (`buildStrategySteps`, `strategy.type === 'points'`, em `src/lib/strategies.js`) uma linha para quem ainda não tem conta: "No Avios account yet? Join here first", com o link de indicação do Avios. Pode usar o mesmo componente `ReferralCode` / `referral` que as outras plataformas usam.
   - Hoje `refFor(layer)` só mostra algo quando existe `referral_code`. Para o Avios não há código, só o link, então a linha precisa aparecer também quando houver só a URL.
   - **Teste:** rota de Avios com o botão do eStore e a linha de indicação.

## Para depois

O dono quer acrescentar a **TOTUM** (cartão de desconto de estudante) aos robôs. Isso vai num handover separado, depois que ele mandar os detalhes.
