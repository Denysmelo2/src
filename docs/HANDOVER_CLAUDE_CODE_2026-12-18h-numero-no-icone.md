# Handover para o Claude Code — 18/12/2026 (h): número de avisos no ícone do app

De: Cowork. Para: Claude Code. O dono faz o merge.

## Pedido do dono (18/12, 20:47)

> "Deu certo, recebi o alerta no app; apareceu na tela do celular o alerta em pop-up, mas o app não ficou com o número de notificação sinalizando que tem mensagem nova, igual outros apps aparecem quando recebem notificação e não abriram ainda."

**Conferido em 18/12, 20:47:**

- 1 iPhone (iOS 18.7) em `push_subscriptions`, com `fail_count` 0;
- 2 `push_test` com status `sent`, às 20:31 e 20:32.

O push funciona. Só falta o número vermelho no ícone.

## Por quê

O iPhone não põe número no ícone de um web app sozinho. Quem põe é o próprio app, pela **Badging API**: `navigator.setAppBadge(n)` e `navigator.clearAppBadge()`.

- No iOS ela funciona para web app instalado na Tela de Início, desde o 16.4, com a permissão de notificação dada.
- No Android/Chrome e no computador também funciona.
- `public/sw.js` hoje só chama `showNotification`.

## O que fazer

### 1. Service worker (`public/sw.js`)

No `push`, depois de mostrar o aviso:

- contar os avisos do SnapGain ainda na central (`self.registration.getNotifications()`);
- chamar `self.navigator.setAppBadge(count)`.

Contar os da central, em vez de guardar um número, porque o mesmo `tag` substitui o aviso anterior e a central é a verdade. Ver o detalhe do iOS no fim desta seção.

- Tudo dentro do `event.waitUntil`, com `try/catch`. Se não houver Badging API, segue sem número.

No `notificationclick`, depois de fechar o aviso: recontar e chamar `setAppBadge(restantes)`, ou `clearAppBadge()` se for 0.

**Detalhe do iOS:** `getNotifications()` pode não listar os avisos já entregues em todas as versões. Se a contagem vier 0 logo depois do `showNotification`, guarde um contador no IndexedDB do service worker:

- some 1 a cada push;
- zere quando o app abrir.

O critério é que o número apareça no iPhone de verdade.

### 2. Ao abrir o app (`src/lib/pwa.js` ou `main.jsx`)

Quando o app fica visível (`visibilitychange` para `visible`, e na carga):

- `navigator.clearAppBadge?.()`;
- fechar os avisos do SnapGain ainda na central (`registration.getNotifications()` e `.close()` em cada um).

Assim o número some quando a pessoa abre o app, igual aos outros apps.

### 3. Teste

- Teste de unidade da lógica de contagem, separada numa função pura se der: soma, `tag` repetida não soma, zera ao abrir.
- No PR, diga ao Cowork que o teste de verdade é no iPhone do dono:
  1. app fechado;
  2. "Send a test" duas vezes, com `tag` diferente;
  3. o ícone mostra 2;
  4. ao abrir o app, o número some.

  Para isso, o teste precisa de um `tag` diferente a cada envio. Hoje `testNotice()` usa um `tag` fixo? Se usar, inclua o horário no `tag` do teste.

## Fora deste item

- Contar avisos não lidos no servidor. Não precisa, o aparelho sabe.
