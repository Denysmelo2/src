# Handover para o Claude Code — 18/12/2026 (f): busca sem login mostra a 3ª rota, sem NX

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (18/12, 19:51)

> "O usuário consegue escrever o nome de uma loja e aparece a melhor rota. Porém quero fazer um ajuste: como o NX é geralmente nossa estratégia mais valiosa, porque garante 10%, ela não deve aparecer para cliente que não fizer o login. Então o usuário que não faz login vê a terceira melhor opção, e para ver a 1ª e a 2ª opção ele deve clicar no botão. Melhore a frase e deixe atrativa para o usuário sentir vontade de clicar."

## O que existe hoje (main em `8eb0304`)

- **`PublicBestRoute.jsx`** (landing) chama a Edge Function **`public-best-route`**.
- Ela devolve **só a melhor rota** de uma loja, para um exemplo de £50, mais `others` (0 a 3).
- Monta a resposta com `src/lib/publicBestRoute.js`:
  - `loadPublicBestRoute` chama `bestRouteForStore`, depois `publicRouteResult`;
  - `publicRouteResult` monta `publicRouteView(best)` e `others`.
- `others` vira cartões borrados com o botão "Create a free account to see every route and save your stores".
- `engine.js` da função é o bundle (`npm run build:edge`). `tests/edgeEngine.test.js` falha se estiver velho.

## Regra nova (só para quem não está logado)

1. **Nenhuma rota com NX Rewards chega ao visitante.**
   - Vale se o NX está em qualquer camada da rota (`strategy.layers[].platform`) ou no título de uma rota curada.
   - Em loja da rede NX (`in_nx_network`), o NX nunca aparece, nem como nome, nem como taxa, nem como link.
2. **O visitante vê a 3ª melhor rota**, contando todas as rotas com dinheiro (`gbpReturn > 0`), NX incluído, na ordem do motor.
   - Se a 3ª tiver NX, mostra a próxima sem NX.
3. **As 2 melhores ficam trancadas.**
   - Elas não saem do servidor: só a contagem.
   - `locked` = quantas rotas são melhores que a mostrada, no máximo 2.
4. **Loja com 1 ou 2 rotas (ou nenhuma sem NX abaixo das 2 primeiras):**
   - `route: null`;
   - `locked` = quantas existem (1 ou 2);
   - a página mostra só os cartões trancados e o botão. Nada de "não temos taxa".
5. **Seja honesto no rótulo.**
   - O cartão visível diz **"3rd best route today"** (ou "4th…" quando pulou uma NX), nunca "Best route today".
   - Mostrar a melhor rota com outro rótulo seria enganar o visitante.
6. **O que não muda:**
   - `/compare` e a página da loja para quem está logado (teste ou assinante);
   - o e-mail diário;
   - os alertas.
   O usuário logado continua vendo todas as rotas, NX incluído.

### No servidor

Em `publicRouteResult`:

- escolher a rota pela regra acima;
- devolver `{ store, amount, route, rank, locked }`:
  - `rank` 1-based da rota mostrada;
  - `locked` de 0 a 2;
- **tirar** o `others` antigo, ou manter como alias de `locked` por um deploy, como preferir.

Depois, `npm run build:edge` para gerar o `engine.js` novo.

**Teste de unidade:**

- loja com NX em 1º, outra em 2º, outra em 3º → mostra a 3ª, `locked` 2;
- NX em 3º → mostra a 4ª, `rank` 4, `locked` 2;
- só 2 rotas → `route` null, `locked` 2;
- nenhuma rota → `route` null, `locked` 0;
- **nenhum caso devolve "NX" em parte alguma do JSON.**

### Na página (`PublicBestRoute.jsx`)

1. O cartão visível com o rótulo "{rank} best route today" (ordinal em inglês: 3rd, 4th…).
2. **Em cima** do cartão visível, os cartões trancados (`locked`), borrados.
   - Assim a pessoa vê que existe algo melhor **acima**, sem ver o quê.
   - No cartão, um selo **"Pays more"** sem número.
3. **Texto do bloco trancado** (substitui o `SIGNUP_TEXT` nesse lugar):
   - Título: **"{locked} better routes at {store}"** (singular: "1 better route at {store}").
   - Botão: **"Unlock the best routes, free"**.
   - Linha embaixo, menor: **"Free account in 30 seconds · No card needed"**.
4. Com `route` null e `locked` > 0: o mesmo bloco, com título **"We found {locked} routes at {store}"**.
5. `trackEvent('public_route_view', …)` ganha `rank` e `locked`; o clique no botão manda `source: 'locked_routes'`.

**Por que essa frase:** diz o que a pessoa ganha (as melhores rotas da loja que ela acabou de escolher), tira as duas objeções (preço e tempo) e não promete um número que pode não valer para aquela loja.

**"No card needed":** só use se continuar verdade. Hoje a landing diz "Free 7-day trial · No card needed". Se mudar, tire essa parte.

## Entrega

Um PR com:

- `publicBestRoute.js`;
- `engine.js` refeito;
- `PublicBestRoute.jsx`;
- os testes.

No corpo do PR, liste para o Cowork: publicar a `public-best-route` (index.ts + engine.js) **antes** do site novo, porque a página nova lê `locked`. Ou faça a página aceitar `others` também, e a ordem não importa.
