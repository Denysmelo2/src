# Handover para o Claude Code — 11/12/2026 (b): a checagem da fonte acusa erro falso nas ofertas de estudante

De: Cowork. Para: Claude Code. O dono faz o merge.

## O que aconteceu

Depois do merge de src #213 e scraper #82, apliquei a migração 0056 e rodei `scrape-daily` à mão com `scrapers=studentbeans,unidays` (run 48699743439, 02:38–03:54 UTC).

**A gravação deu certo.** Student Beans gravou 4409 ofertas e UNiDAYS gravou 587, sem nenhuma falha. As contagens no banco batem com o resumo.

| | Geral (entra na conta) | Outra com % | Sem % (£ ou nada) | Marcas sem oferta |
|---|---|---|---|---|
| Student Beans | 2063 | 1729 | 617 | 2474 |
| UNiDAYS | 268 | 253 | 66 | 466 |

**Mesmo assim, o run ficou vermelho.** Quem acusou o erro foi a checagem da fonte (`lib/sourceCheck.js`):

- studentbeans: Currys ("database has 40, the source showed 0") e John Lewis ("database has 50, the source showed 0");
- unidays: Currys 30, Boots 11 e Amazon 10, todos com "the source showed 0".

**É alarme falso.** Conferi no banco: as cinco linhas são **não gerais** (`is_general = false`), estão ativas, foram gravadas neste run e têm o percentual certo do título. Exemplos:

- Currys: "Up to 40% offf on 100s of deals";
- John Lewis: "Up to 50% off Levis";
- Boots UNiDAYS: "Extra 11% Off sitewide".

## A causa

`upsertStudentOffer` (lib/upsert.js, perto da linha 673) passa ao guard de colisões `rate = 0` quando `isGeneral === false`. Isso está certo para a regra "geral sempre ganha de não geral".

O problema é que a checagem usa esse mesmo `rate` como "o que a fonte mostrou" (`expectedRate`) e compara com `discount_pct` do banco. Como a linha não geral grava o percentual de verdade (40, 50…), a comparação 0 ≠ 40 sempre falha.

## Pedido

1. **Corrigir a checagem para `student_offers`.** Ela precisa comparar o que foi realmente gravado:
   - `discount_pct` (ou null), contra o percentual lido;
   - `is_general`, contra o tipo lido.

   A ordem do guard (geral > não geral) não muda. Uma saída é o candidato guardar também `pct` e `isGeneral` reais, além do `rate` usado para escolher. Escreva um teste com Currys não geral 40% para provar que passa, e com geral 10% no banco contra fonte 15% para provar que falha.
2. **Urgência.** Enquanto isso não entrar, todo `scrape-daily` das 04:30 vai sair vermelho por causa de studentbeans e unidays, mesmo com os dados certos. Os outros robôs do mesmo run continuam rodando e gravando normalmente.
3. **Lacuna em `merge_store(p_canonical, p_loser)`, no banco.** A função não move `student_offers`. Se um dia ela juntar duas lojas, as ofertas de estudante ficam na perdedora, que não aparece no site. Basta uma migração que acrescente o mesmo padrão das outras tabelas, com chave (platform).

## Para o dono decidir (não é bug)

- **Boots no UNiDAYS: "Extra 11% Off sitewide".** Foi classificada como não geral porque "Extra" costuma somar com liquidação. Se o dono quiser "sitewide" como geral, a regra muda em `offerKind`.
- **1214 lojas novas.** Foram criadas neste run, com Franco Manca (20%, só na loja) e "Flying Tiger Copenhagen" entre elas. A maioria não tem logo nem categoria.
  - Quem não é estudante não vê essas lojas: o site esconde loja cuja única oferta é de estudante.
  - A loja antiga "Flying Tiger" já estava inativa e sem nenhuma oferta, então não há duplicata visível.

## Conferido pelo Cowork

Rodei as funções do site (`src/lib/studentDiscount.js`) sobre as linhas reais de 8 lojas: Franco Manca, Flying Tiger Copenhagen, Currys, Amazon, Abercrombie & Fitch, Reverb, Airtasker e Holafly.

- **Oferta completa.** Todas mostram título, onde vale e como usar. Descrição, termos e data de fim aparecem quando existem.
- **Nenhuma conta.**
  - Franco Manca é geral, mas a loja não tem cashback.
  - As outras sete só têm oferta não geral. A Currys tem cashback, mas as duas ofertas dela são não gerais.
