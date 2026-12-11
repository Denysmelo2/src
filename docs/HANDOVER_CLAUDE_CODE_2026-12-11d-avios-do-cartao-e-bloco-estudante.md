# Handover para o Claude Code — 11/12/2026 (d): Avios do cartão na conta e o bloco de estudante ilegível

De: Cowork. Para: Claude Code. O dono faz o merge.

O dono testou `/compare` no celular (Charlotte Tilbury, £100, conta de estudante com a Barclaycard Avios salva) e mandou dois prints às 14:58.

## 1. O cartão que ganha Avios ou pontos aparece só em £

**Hoje** (`src/lib/cardEarn.js`, `withCard` / `cardInclLine` e `src/lib/explainBest.js`):
- o valor grande mostra "£24.28" e, embaixo, "incl. £0.78 from your Barclaycard Avios";
- o "Why it's the best option" mostra "… + £0.78 from your Barclaycard Avios = £24.28".

Os £0.78 estão certos: são 85 Avios (1 Avios/£ × £85 pagos no cartão) × £0.0092. Mas a pessoa não vê quantos Avios recebe.

**O dono quer** que a pessoa veja **quantos Avios vai receber**, e que os £0.78 apareçam como **o valor desses Avios quando usados em passagens aéreas**.

**Pedido:**
- **Avios** (`card_earn_unit = 'avios'`):
  - **número grande:** mostrar no mesmo formato que as rotas de Avios já usam ("£15.78 + 340 Avios"). Na rota do print fica "**£23.50 + 85 Avios**". Quando a rota já tem Avios, eles se somam: a rota 2 do print fica "£15.00 + 425 Avios".
  - **linha de baixo:** "incl. **85 Avios** from your Barclaycard Avios (≈ £0.78 when used on flights)".
  - **"Why it's the best option":** "… + 85 Avios from your Barclaycard Avios (≈ £0.78 on flights) = £24.28".
- **Pontos** (`'points'`, por exemplo Amex MR e Revolut): o mesmo, com "points" no lugar de "Avios" e o valor em £ por ponto (`card_point_value_gbp`).
- **Cartão de cashback** (`'pct'`): continua em £, como hoje.
- **Ordem das rotas:** não muda. O ranking continua usando o valor em £ (Avios × £0.0092), que é a mesma regra das outras rotas com Avios.
- **Arredondamento:** Avios e pontos em número inteiro, arredondado para baixo, como o emissor credita.
- **Testes:** Avios, pontos e % em `tests/cardEarn.test.js` e nos testes do explainBest.

## 2. O bloco "Student offers" fica ilegível no modo escuro

**Hoje** (`src/components/StudentOfferInfo.jsx`, linha 71): o fundo é `bg-sky-50/60` com borda `border-sky-200`, e os textos usam `text-muted-foreground` e a cor padrão do tema. No tema escuro (o do print), o fundo fica cinza-azulado claro e os textos claros quase somem: "Where", "How to use", a descrição e a nota do fim. Os rótulos `text-sky-800` e `text-sky-700` também têm pouco contraste.

**Pedido:**
- Dar ao bloco cores para o modo escuro, por exemplo `dark:bg-sky-950/40 dark:border-sky-800` e títulos `dark:text-sky-200` / `dark:text-sky-300`, ou usar os tokens do tema (`bg-card`, `text-foreground`) com uma borda de destaque.
- Todo texto do bloco precisa ter contraste de pelo menos 4,5:1 (WCAG AA) nos dois temas.
- Conferir também os outros lugares que usam o mesmo componente: a página da loja (`StoreDetailPage.jsx`) e o selo de estudante na busca.
- Mandar no PR um print do bloco no tema claro e no escuro, com a Charlotte Tilbury.

## Feito pelo Cowork hoje (para contexto)

- **Charlotte Tilbury:** estava cadastrada duas vezes. "Charlotte Tilbury Beauty", só com Quidco e nas favoritas do dono, foi juntada em "Charlotte Tilbury", que tem NX 10% e 15% de estudante, com `merge_store`. A favorita e a oferta do Quidco passaram para a loja certa.
- **Migração 0057 e funções:** a 0057 foi aplicada; `daily-boost-digest` e `email-unsubscribe` foram publicadas; o segredo `EMAIL_UNSUBSCRIBE_SECRET` foi criado pelo dono no painel. Foram três e-mails de teste para a conta admin, todos enviados sem erro.
