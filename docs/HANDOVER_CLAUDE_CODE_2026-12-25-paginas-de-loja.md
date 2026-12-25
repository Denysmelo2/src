# Handover para o Claude Code — 25/12/2026: páginas públicas de loja para o Google

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono

Item 12 da lista de melhorias:

> **Páginas públicas de loja feitas para o Google: melhor taxa de hoje, histórico, perguntas frequentes e dados estruturados** (Alta, Crescimento)

**Por quê:** quem pesquisa "Boots cashback" cai na página da loja. É assim que Quidco e TopCashback trazem visitas.

**Como medir:** cliques do Google por página de loja, no Search Console.

### Decisões do dono (25/12)

1. **A página mostra o mesmo que a busca sem login** (handover 18f):
   - só a 3ª melhor rota, com o rótulo "3rd best route today";
   - as 2 melhores trancadas, com o botão "Unlock the best routes, free";
   - **nunca NX**: nem nome, nem taxa, nem link;
   - nenhum número das 2 melhores rotas em lugar nenhum da página: texto, título, descrição, dados estruturados ou gráfico.
2. **Só as lojas com 3 ou mais plataformas sem NX ganham página.** Hoje são **452**, contando ofertas ativas lidas nos últimos 30 dias, sem as plataformas aposentadas e sem NX.
   - Assim sempre existe uma 3ª rota para mostrar.
   - Loja fora da lista: 404 com `noindex`.

## O que existe hoje (main em `d864758`)

- Site Vite/React (SPA) na Vercel. O Google recebe o mesmo `index.html` vazio para toda rota.
- `/store/:storeId` é `ProtectedRoute`: só para quem está logado.
- `public/sitemap.xml` é estático, com 10 URLs. `public/robots.txt` não aponta para o sitemap.
- Tabelas de oferta: só logado lê, desde a 0062. O visitante só recebe dados pela Edge Function **`public-best-route`** (handover 18f).
  - Ela já monta a 3ª rota, sem NX, com `rank` e `locked`.
  - Usa `src/lib/publicBestRoute.js`, empacotado em `engine.js` (`npm run build:edge`).
- Histórico de taxas: `rate_snapshots` (foto diária, 0067) e `store_rate_history` (0064).
- Lojas: 4.914 com oferta, todas com `slug` único e limpo (`^[a-z0-9-]+$`).

## O que fazer

### 1. Dados da página (Supabase)

Estender a **`public-best-route`**, ou criar `public-store-page`, como preferir, mas com o mesmo motor e as mesmas regras.

**Entrada:** `{ slug }`, além do `store_id` de hoje.

**Saída:**

| Campo | O que tem |
| --- | --- |
| `store` | `{ id, slug, name, category, logo_url, domain }` |
| `amount` | `50` |
| `route` | `{ title, steps, display, pct, link }`. A rota mostrada, igual à busca: a 3ª melhor sem NX. |
| `rank`, `locked` | Iguais à busca. |
| `history` | Até 90 dias da taxa **da plataforma da rota mostrada**, só dela. |
| `changes90` | Quantas vezes a taxa da loja mudou em 90 dias, em todas as plataformas. **Só a contagem**, sem número de taxa. |
| `student` | `true` ou `false`: tem desconto de estudante hoje. Sem código, sem link e sem plataforma (regra de sempre). |
| `related` | Até 6 lojas da mesma categoria que também estão entre as 452: só `{ slug, name }`. |
| `updated_at` | Quando a oferta da rota mostrada foi lida. |

- **Lista para o sitemap:** `{ list: true }` devolve as 452 lojas elegíveis com `{ slug, updated_at }`.
- **Teste de unidade:**
  - nenhum campo da resposta contém "NX";
  - nenhum número das 2 melhores rotas aparece;
  - `history` é só da plataforma mostrada;
  - loja com 2 plataformas não entra na lista e devolve 404.

### 2. Página servida pelo servidor (Vercel Function)

**Rota pública:** `/cashback/:slug`, por exemplo `snapgain.uk/cashback/boots`.

- Rewrite no `vercel.json` para uma Vercel Function, por exemplo `api/cashback.js`, que:
  - chama a função do passo 1;
  - devolve **HTML completo já preenchido**, não o `index.html` vazio.
- **Cabeçalho:** `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.

**Conteúdo da página (inglês britânico):**

- `<title>`: **"{Store} cashback today: best way to save | SnapGain"**.
- `<meta name="description">`: "Compare cashback, gift-card discounts and Avios at {Store}. See today's routes and unlock the best ones free." Sem número de taxa no título nem na descrição.
- `canonical` para `https://snapgain.uk/cashback/{slug}`. Open Graph com o logo do SnapGain.
- **H1:** "{Store} cashback and discounts today".
- **Bloco da rota:**
  - a 3ª rota, com os passos e o "£x on £50";
  - "Last checked {data}";
  - os 2 cartões trancados com "Pays more" e o botão **"Unlock the best routes, free"**, levando a `/auth/signup?from=cashback_{slug}`;
  - a linha "Free account in 30 seconds · No card needed".
- **Histórico:** um gráfico simples (SVG no servidor, sem JS) da taxa da plataforma mostrada em 90 dias, mais a frase "Rates at {Store} changed {changes90} times in the last 90 days. We check them every day."
- **Perguntas frequentes**, 4 ou 5, geradas dos dados, sem número das rotas trancadas. Por exemplo:
  - "How do I get cashback at {Store}?"
  - "Can I combine a gift card with cashback at {Store}?" A resposta segue a regra do motor: Rakuten e NX nunca empilham com gift card.
  - "Is there a student discount at {Store}?" Sim ou não, sem código.
  - "How often do {Store} cashback rates change?"
- **Lojas parecidas:** links para os `related`.
- **Rodapé:** igual ao do site. Link para a landing e para `/pricing`.

**Dados estruturados (JSON-LD):** `BreadcrumbList` (Home › Cashback › {Store}) e `FAQPage` com as mesmas perguntas.

- **Não** usar `Offer`, `Product` nem `AggregateRating`: não vendemos o produto da loja e não temos avaliações.

**Visual:** CSS inline leve, com as cores e a fonte do site (roxo `#7c3aed`). Rápido no celular, logo da loja com 48 px ou mais (handover 18g).

**Loja fora das 452, ou slug que não existe:** 404 com `<meta name="robots" content="noindex">` e um link para a busca na landing.

**Analytics:** o mesmo GA4 do site, respeitando o consentimento de cookies que já existe. Evento `store_page_view` com `slug`; o clique no botão vira `source: 'store_page'`.

### 3. Sitemap e robots

- Trocar o `public/sitemap.xml` estático por uma função (rewrite de `/sitemap.xml`): as 10 URLs de hoje mais as 452 `/cashback/{slug}`, com `lastmod`.
  - **Apagar o arquivo estático:** a Vercel serve o arquivo antes do rewrite.
- `robots.txt`: acrescentar `Sitemap: https://snapgain.uk/sitemap.xml` e manter os `Disallow` de hoje.

### 4. Links internos

- **Landing:** uma seção **"Popular stores"** com links para as 24 lojas mais conhecidas das 452. Use as que mais aparecem nas favoritas e nas buscas; se não houver dado, use uma lista fixa (Boots, Argos, Currys, ASOS, M&S, Nike…).
- **Busca sem login:** depois de mostrar a rota, um link "See {Store} page" para `/cashback/{slug}`.

### 5. Testes

- Unidade: a montagem do HTML, com o título e a descrição certos e sem NX; o JSON-LD válido; o sitemap com 462 URLs.
- No PR, prints da página da Boots e de uma loja com histórico curto, no celular (390 px) e no computador.
- Rodar o Rich Results Test do Google na prévia da Vercel e colar o resultado no PR.

## Entrega

Um PR no src. No corpo, liste para o Cowork:

1. o que publicar, com os arquivos da função;
2. as variáveis de ambiente que a Vercel Function usa.
   - Prefira as que já existem (`VITE_SUPABASE_URL` e a chave publicável): a Vercel deu 403 quando o Cowork tentou criar variável.
   - Se precisar de uma nova, diga, e o dono cria pela tela.
3. a ordem: função do Supabase antes do site.

**Depois do merge, o Cowork:**

- publica e confere 5 lojas (Boots, Argos, ASOS, Currys e uma pequena) sem NX;
- guia o dono no **Google Search Console**: verificar o domínio e enviar o sitemap.

## Fora deste item

- Página para as lojas com menos de 3 plataformas.
- Textos escritos à mão por loja.
- Páginas por categoria (`/cashback/fashion`): pode ser o próximo passo se as de loja derem cliques.
