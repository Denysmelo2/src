# Handover Cowork → Code: Student Beans e UNiDAYS com todas as lojas (11/12/2026)

## Decisão do dono (11/12/2026, 02:06)

"O robô deve ler todas as lojas do UNiDAYS e do Student Beans, sem deixar
nenhuma de fora."

Isto **substitui** a regra de 17/11 (handover "estudantes", tarefa 2: "gravar
só o desconto de estudante geral") e a decisão sobre a Flying Tiger ("deixa
como está"). Toda marca com um desconto de estudante ativo tem que aparecer no
SnapGain para quem marcou "I'm a student".

## Como está hoje (rodada de 10/12)

| Plataforma | Páginas de marca lidas | Ofertas gravadas | Fora |
|---|---|---|---|
| Student Beans | 6.882 | 2.052 | ~4.830 |
| UNiDAYS | 1.052 | 269 | ~783 |

Ficam de fora as marcas cujo desconto não é "N% em tudo": por exemplo
"20% off mains", "£5 off over £40", "Up to 30% off", "Two Months Free Trial".

O caso que o dono achou foi o **Franco Manca**, que aparece na Student Beans
como "20% off food and drink" (na loja, com o iD, de domingo a quinta). O
**snapgain-scraper#81** já aceita "food and drink", "food" e "your bill" como
desconto da conta toda. Esse PR continua valendo e entra antes deste trabalho.

A UNiDAYS não tem página pública do Franco Manca: ele não está no
`sitemap-partners.xml`. O robô só lê o que está ali.

## Tarefas (um PR em cada repositório)

### 1. Banco (src, migração 0056)

Em `public.student_offers`:
- `discount_pct` passa a aceitar `null`, para ofertas sem percentual;
- `is_general boolean not null default true`: true só quando o percentual
  vale para a compra inteira (a regra de hoje, `generalStudentPct`);
- `discount_gbp numeric null`: para "£5 off" e semelhantes;
- `conditions text null`: a linha de baixo da oferta na Student Beans (por
  exemplo "Sunday - Thursday"), ou o equivalente na UNiDAYS.

As linhas que já existem ficam com `is_general = true`.

### 2. Robôs (snapgain-scraper: `lib/studentOffer.js`, `lib/studentRun.js`)

Para cada marca, considerar só as ofertas **de estudante** e **ativas**, com o
mesmo filtro de hoje (`closedConsumerGroup` estudante e não vencida). Depois,
gravar uma linha por marca e por plataforma:

1. Se houver uma oferta geral, grava ela como hoje, com `is_general = true`.
2. Se não houver, grava a oferta com o **maior percentual**, mesmo que seja de
   uma categoria ("20% off mains") ou "up to". Leva `discount_pct` com esse
   percentual, `is_general = false` e `title` com o texto da oferta como está
   na página.
3. Se nenhuma oferta tiver percentual, mas houver um valor em £, grava
   `discount_gbp` com o valor, `discount_pct = null` e `is_general = false`.
4. Se não houver nem percentual nem £ ("Free trial", "Free delivery"), grava
   `discount_pct = null`, `is_general = false` e o `title` da oferta.
5. Se a página não tiver nenhuma oferta de estudante ativa, não grava nada e
   só conta no resumo.

Também:
- `channel` e `conditions` saem de cada oferta escolhida.
- A varredura (`sweepStaleOffers`) e a trava de "não desligar mais que a
  fração habitual" continuam. Ajuste os limites se a quantidade de ofertas
  mudar muito.
- O resumo do log passa a mostrar: marcas lidas, gravadas gerais, gravadas
  não gerais, gravadas sem percentual e marcas sem oferta de estudante.
  Inclua 5 exemplos de cada tipo.

**Testes:**
- Franco Manca, "20% off food and drink" → 20, geral (depois do #81);
- uma marca só com "20% off mains" → 20, não geral, com o título;
- "£5 off over £40" → 5 em `discount_gbp`, percentual null;
- "Two Months Free Trial" → percentual null, título guardado;
- ASOS continua 10, geral.

### 3. Site (src)

Só para quem tem `is_student = true`, como hoje:

**Busca e lista**
- Toda loja com oferta de estudante aparece. Isso inclui as que não têm
  cashback, como o Franco Manca.

**Selo**
- Oferta geral: "Student −20%", como hoje.
- Oferta não geral: o texto curto da oferta, por exemplo "Student: 20% off
  mains" ou "Student: £5 off".

**Página da loja**
- Mostra o título, as `conditions`, o canal (online, na loja ou os dois) e a
  plataforma.

**`/compare` e `studentMath`**
- Só usam ofertas com `is_general = true` e com `discount_pct` preenchido.
- Uma oferta não geral nunca entra na conta, porque "20% off mains" não é 20%
  da compra inteira.
- Entre Student Beans e UNiDAYS continua valendo a maior de hoje, comparando
  só as ofertas gerais. Sem oferta geral, a página mostra as duas ofertas em
  texto.

### 4. Depois do merge (Cowork)

- Aplicar a 0056.
- Rodar `studentbeans` e `unidays` à mão e conferir o resumo.
- Conferir no site, com uma conta de estudante, o Franco Manca, a Flying
  Tiger e 5 lojas que só tenham oferta não geral.
- Avisar o dono.
