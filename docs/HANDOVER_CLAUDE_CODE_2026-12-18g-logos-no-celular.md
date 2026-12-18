# Handover para o Claude Code — 18/12/2026 (g): logos legíveis no celular e ícone cortado no Compartilhar

De: Cowork. Para: Claude Code. O dono faz o merge.

São dois PRs: **src** (partes A e B) e **snapgain-scraper** (parte C).

## Pedido do dono (18/12, 20:23)

> "Os logos das lojas estão muito pequenos pelo celular, não dá para enxergar, isso precisa ser corrigido. E no Safari, quando clico em compartilhar, o logo do SnapGain fica cortado; depois, na segunda parte, ele já aparece completo. Deixe como está a EverUp por enquanto."

Print do dono, iPhone, `/home`, card "Start to compare", digitando "Amazon":

- a lista de sugestões ocupa só a largura do campo de texto, uns 55% da tela, porque o campo de £ e o botão ficam ao lado;
- os logos têm 32 px (`StoreLogo size="sm"`, `w-8 h-8` com `p-1`);
- **com "I'm a student" ligado, o selo "STUDENT: 25% OFF" ocupa o lugar do nome.** O nome some: o `truncate` dele vai a zero;
- os nomes cortam: "Amazon Devi…";
- dois logos parecem um print de página: são os cartões de compartilhamento da Picodi, explicados na parte C.

## A. Lista de sugestões legível no celular (`src/components/SearchAutocomplete.jsx`)

1. **A lista ocupa a largura do formulário inteiro**, não só do campo.
   - Hoje o `<ul>` está dentro do `div.relative.flex-1` do campo.
   - Ancorar no `<form>` (que já é `relative`): `left-0 right-0` do form.
2. **Logo maior:** `size="md"` (40 px) no celular e no computador. Se ficar grande demais no computador, `md:size sm`.
   - No `StoreLogo`, trocar `p-1` por `p-0.5` nos tamanhos `sm` e `md`. O padding come um quarto do logo de 32 px.
3. **O nome nunca some:**
   - nome em `line-clamp-2`, não `truncate`;
   - o selo de estudante vai para **uma linha própria, embaixo do nome**, junto com a categoria;
   - no celular, o selo usa `max-w-full truncate` para não estourar.
4. **Linha mais alta:** `py-3` e área de toque de pelo menos 44 px, que é o mínimo da Apple.
5. **Conferir as outras listas com logo no celular:**
   - favoritas (`/alerts`);
   - resultados do `/compare`;
   - "Paying the most today";
   - lista de lojas da página inicial.

   Onde houver `StoreLogo size="xs"` ou `"sm"` numa lista de toque, subir para `md`. Ícone pequeno dentro de texto corrido pode ficar como está.
6. **Teste:**
   - print de 390 px de largura, que é o iPhone, digitando "Amazon" com o modo estudante ligado: os 5 nomes aparecem inteiros ou em 2 linhas, e o selo fica embaixo;
   - print do computador para ver que não quebrou.

## B. Ícone cortado no Compartilhar do Safari (`index.html`)

O cabeçalho do Compartilhar do Safari usa o ícone da página. Hoje o `index.html` aponta para:

- `<link rel="icon" type="image/png" href="/favicon.png">`, que mede **382×457, não é quadrado**. O iPhone corta para caber no quadrado;
- `/favicon.ico`, com 231×232.

Já a tela "Adicionar à Tela de Início" usa o `apple-touch-icon` de 180×180, que é quadrado. Por isso lá o ícone aparece inteiro.

**O que fazer:**

1. Trocar o `<link rel="icon" type="image/png" href="/favicon.png">` por ícones quadrados feitos da mesma arte de `public/icons/`:
   - `<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">`;
   - `<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">`.
2. Gerar um `favicon.ico` novo de 16, 32 e 48 px, quadrado, da mesma arte.
3. Deixar o `public/favicon.png` antigo no lugar, porque pode haver link externo para ele, mas sem uso no `index.html`.

## C. Robô da Picodi grava um "print de página" como logo (repo `snapgain-scraper`, `scrapers/picodi.js`)

`picodi.js` (por volta da linha 314) pega o `og:image` como logo. Na Picodi, isso é o **cartão de compartilhamento de 1200×630**, um print do site, e não o logo da loja. Exemplo da Amazon: `cdn.picodi.com/uk/shop/original/image_406_003_….png`.

No banco, **230 lojas ativas** têm um logo nesse formato `/uk/shop/original/image_*`. Os logos certos da Picodi têm o formato `/uk/shop/thumb_150/…` ou `/uk/shop/thumb_200/…`.

**O que fazer:**

1. Na página da Picodi, preferir a imagem do logo da loja (a `thumb_*`, ou a `img` cujo `alt` contém "logo").
2. Nunca usar um `og:image` cujo caminho contém `/shop/original/image_`.
   Se não achar logo, `logoUrl: null`: o site cai no ícone do domínio ou na inicial.
3. Em `lib/upsert.js`, recusar qualquer `logoUrl` de `cdn.picodi.com` com `/shop/original/`. Assim, outro robô velho não volta a gravar um.
4. Teste com o HTML salvo de uma página da Picodi (há exemplos em `tests/`):
   - o logo sai `thumb_*` ou `null`;
   - nunca `/shop/original/image_`.

**Depois do merge, o Cowork:**

- guarda os 230 `logo_url` atuais numa tabela de backup;
- limpa esses 230 (`logo_url = null`), para o site usar o ícone do domínio;
- as próximas rodadas preenchem logos bons onde a Picodi ou outra plataforma tiver um.

## Fora deste item

- EverUp: fica como está (pedido do dono).
- Trocar a fonte de logos em geral: só se a parte A não bastar.

## Entrega

- **PR no src (A e B)**, com os prints de 390 px no corpo.
- **PR no snapgain-scraper (C)**.

No corpo, lembre o Cowork de limpar os 230 logos depois do merge do scraper.
