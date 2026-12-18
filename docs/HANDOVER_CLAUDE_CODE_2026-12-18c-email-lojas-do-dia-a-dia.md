# Handover para o Claude Code — 18/12/2026 (c): "Paying the most today" só com lojas do dia a dia

De: Cowork. Para: Claude Code. O dono faz o merge.

## O problema

Na prévia do e-mail novo (v18, 18/12), a seção **"Paying the most today"** saiu assim:

- Private Internet Access VPN, até 75%;
- Surfshark, 73,5%;
- Which? Tech Support, até 67,5%;
- Which? Travel, até 67,5%;
- ExpressVPN, até 60%.

As taxas são reais, mas não servem para quem faz compra do dia a dia, que é o público do SnapGain. O dono aprovou mudar (18/12, 13:21: "sim").

## O que testei no banco (18/12)

- **Categoria não resolve.** As VPNs estão em `electronics`/`office`, e os estacionamentos de aeroporto em `travel-and-leisure`. Filtrando por categoria, a lista continuou com Surfshark, CyberGhost, Nord VPN, Bitdefender e outras.
- **"Tem gift card à venda" resolve.** É uma oferta ativa em `gift_card_offers`, lida nos últimos 30 dias, de JamDoughnut, EverUp ou Quidco Gift Cards. Isso separa as lojas de rua e as grandes marcas. Com esse filtro, mais `is_featured` ou favorita de algum usuário, os 12 primeiros de hoje são:

  | Loja | Taxa |
  | --- | --- |
  | Red Letter Days | até 22,5% |
  | Virgin Experience Days | até 21% |
  | Buyagift | até 21% |
  | LOOKFANTASTIC | até 20% |
  | Argos | até 18% |
  | Currys | até 15% |
  | Harry's | até 15% |
  | Selfridges | 12% NX |
  | Cult Beauty | 12% NX |
  | Iceland | até 12% |
  | Hotels.com | 12% NX |
  | TUI | 12% NX |

## O que fazer (`daily-boost-digest`)

Em `payingToday()` / `payingMost()`, a loja só entra se cumprir **pelo menos uma** destas condições:

1. tem gift card ativo, lido nos últimos 30 dias, em qualquer plataforma não aposentada;
2. `stores.is_featured = true`;
3. é favorita de algum usuário (`user_favourites`).

Continua valendo:

- tirar as lojas que já estão em "Boosted today";
- no máximo 5 lojas;
- mostrar o "up to" quando houver;
- na versão gratuita, só o nome da loja e a taxa.

O filtro vale **só** para "Paying the most today". O "Boosted today" fica como está.

**Para ler isso sem pesar a função**, buscar uma vez por rodada:

- os `store_id` com gift card ativo;
- os `store_id` com `is_featured`;
- os `store_id` favoritados.

Montar um `Set` com eles e filtrar as 300 maiores taxas que já são lidas hoje. Se sobrarem menos de 5, subir o limite da consulta para 1.000 antes de desistir.

**Teste:** uma VPN sem gift card fica de fora. Argos (gift card + `is_featured`) entra.

## Depois do merge (Cowork)

Publicar a `daily-boost-digest`, rodar `dry_run=1` por usuário e conferir a prévia da seção.
