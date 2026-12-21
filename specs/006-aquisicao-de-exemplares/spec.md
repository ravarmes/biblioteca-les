# Especificação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Pasta da fatia**: `specs/006-aquisicao-de-exemplares/`
**Data**: 2026-12-21
**Status**: Especificada (aguarda aprovação do autor antes de qualquer código)
**Módulo(s)**: `acquisitions` (novo, subdomínio de suporte) · schema `acquisitions` (`mod_acquisitions`) · consome `catalog/public` (`CatalogFacade`) e `circulation/public` (`CirculationFacade`, nova) · altera `circulation` (registro do exemplar recebido e atendimento da fila de reserva) e `notices` (aviso de exemplar novo reservado)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Abrir pedido de compra a um fornecedor (`openPurchaseOrder`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária informa o nome do fornecedor e os itens do pedido: para cada item, a obra (escolhida na busca do Acervo), a quantidade e o preço unitário (`POST /api/v1/acquisitions/purchase-orders` com `{ supplierName, items: [{ workId, quantity, unitPriceCents }] }`).
2. No `prepare` (fora da transação), o sistema consulta as obras de todos os itens pela `CatalogFacade.getWorksByIds`: toda obra precisa já estar catalogada no Acervo (`RN-09`).
3. Na transação única (`mod_acquisitions`), o agregado `PurchaseOrder` nasce no estado `"open"` com `version = 1`, valida cada `PurchaseItem` (quantidade inteira ≥ 1, preço unitário inteiro ≥ 1 centavo), calcula com o objeto de valor `Money` o total de cada item (`quantity × unitPriceCents`) e o total do pedido, e guarda apenas o `workId` de cada obra, sem FK para `catalog` (`RN-09`).
4. Grava `purchase_order.opened` em `audit.events` e devolve HTTP `201` com `Location`.

**Fluxos alternativos / exceções**:
- **1a.** Usuário com papel `student` chama qualquer rota de `/api/v1/acquisitions/*` -> `403 /problems/forbidden` e `authz.denied` auditado.
- **1b.** `supplierName` vazio, só com espaços ou maior que 200 caracteres; lista de itens vazia ou com mais de 100 itens; `quantity` ou `unitPriceCents` zero, negativo ou decimal; campo desconhecido -> `400 /problems/validation-error` apontando o campo.
- **2a.** Algum `workId` (UUID válido) não existe no Acervo -> `404 /problems/not-found` indicando a obra; nenhum pedido é gravado. A obra nova é catalogada antes, no Acervo (spec 002).

**Por que esta prioridade**: sem pedido não há o que enviar nem receber; é a porta de entrada do contexto de Aquisição e a primeira conversa dele com o Acervo pela fachada.
**Teste independente**: abrir um pedido com duas obras catalogadas e conferir totais e auditoria; tentar quantidade `0` e preço `0` (recusados) e quantidade `1` e preço `1` (aceitos); tentar uma obra que não existe no Acervo; tentar abrir como aluno.

**Critérios de aceite**:

- **[1.1]** **Dado** uma bibliotecária e as obras `A` e `B` catalogadas no Acervo, **quando** envia `POST /api/v1/acquisitions/purchase-orders` com `supplierName: "  Livraria Central  "` e os itens `{ A, quantity: 1, unitPriceCents: 8990 }` e `{ B, quantity: 3, unitPriceCents: 4500 }`, **então** recebe `201` com `Location`, `status: "open"`, `version: 1`, `supplierName: "Livraria Central"`, cada item com `receivedQuantity: 0` e `totalCents` `8990` e `13500`, `totalCents` do pedido `22490`, e `purchase_order.opened` é auditado (`RN-09`).
- **[1.2]** **Dado** um item com `quantity` `0`, negativa ou decimal, ou com `unitPriceCents` `0`, **quando** a bibliotecária tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando o campo (ex.: `items[0].quantity`) e nada é gravado; com `quantity: 1` e `unitPriceCents: 1` (limite inferior) o pedido é aberto (`RN-09`).
- **[1.3]** **Dado** `supplierName` vazio ou só com espaços, ou a lista `items` vazia, **quando** tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando `supplierName` ou `items`.
- **[1.4]** **Dado** um `workId` com formato UUID válido que não existe no Acervo, **quando** tenta abrir o pedido com esse item (sozinho ou junto de obras existentes), **então** recebe `404 /problems/not-found` indicando a obra, e nenhum pedido nem item é gravado (`RN-09`).
- **[1.5]** **Dado** um aluno autenticado (`student`), **quando** chama qualquer rota de `/api/v1/acquisitions/*` (abrir, enviar, receber, cancelar, listar ou detalhar), **então** recebe `403 /problems/forbidden`, `authz.denied` é auditado e nenhum pedido muda (`RN-09`, ADR-0010).

---

### História 2 — Enviar o pedido ao fornecedor (`sendPurchaseOrder`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. Conferido o pedido, a bibliotecária confirma o envio ao fornecedor (`POST /api/v1/acquisitions/purchase-orders/{orderId}/send` com `{ version }`).
2. O agregado `PurchaseOrder` confere a `version`, passa de `"open"` para `"sent"`, registra `sentAt` e incrementa `version` (`RN-10`, ADR-0021).
3. Grava `purchase_order.sent` em `audit.events` na mesma transação e devolve `200` com o pedido.

**Fluxos alternativos / exceções**:
- **1a.** `orderId` inexistente -> `404 /problems/not-found`.
- **2a.** `version` defasada -> `409 /problems/version-conflict` com `currentVersion`.
- **2b.** Pedido fora do estado `"open"` -> `409 /problems/invalid-order-state`.

**Critérios de aceite**:

- **[2.1]** **Dado** um pedido `"open"` com `version: 1`, **quando** a bibliotecária envia `POST /api/v1/acquisitions/purchase-orders/{orderId}/send` com `{ version: 1 }`, **então** recebe `200` com `status: "sent"`, `sentAt` preenchido e `version: 2`, e `purchase_order.sent` é auditado (`RN-10`).
- **[2.2]** **Dado** um pedido em `"sent"`, `"partially-received"`, `"received"` ou `"cancelled"`, **quando** tenta enviá-lo, **então** recebe `409 /problems/invalid-order-state` e o pedido não muda (`RN-10`).
- **[2.3]** **Dado** uma `version` defasada, ou duas bibliotecárias enviando o mesmo pedido ao mesmo tempo com a mesma `version`, **quando** enviam, **então** só uma vence (`200`) e a outra recebe `409 /problems/version-conflict` com `currentVersion` (ADR-0021).

---

### História 3 — Receber exemplares lendo o código de barras (`receiveCopies`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. Com a caixa do fornecedor no balcão, a bibliotecária abre o pedido, escolhe o item de cada exemplar que chegou e lê o código de barras dele; ao terminar a leitura, confirma o recebimento (`POST /api/v1/acquisitions/purchase-orders/{orderId}/receipts` com `{ version, copies: [{ itemId, barcode }] }`).
2. No `prepare` (fora da transação), o sistema normaliza os códigos (maiúsculas, sem espaços nas pontas, ADR-0006) e pergunta à Circulação, pela `CirculationFacade.findRegisteredBarcodes`, se algum deles já pertence a um exemplar registrado (`RN-11`).
3. Na transação única (`mod_acquisitions`), o agregado `PurchaseOrder`:
   - confere a `version` e recusa pedido `"open"` (ainda não enviado) ou `"cancelled"` (`RN-10`);
   - soma, item a item, os exemplares lidos ao `receivedQuantity` e **recusa o recebimento inteiro** se algum item passar da quantidade encomendada (invariante do agregado, `RN-11`);
   - registra o `Receipt` com os códigos lidos (código único em `acquisitions.received_copies`) e o evento de domínio `CopiesReceived`;
   - recalcula o estado: falta algum exemplar em algum item -> `"partially-received"`; nada falta -> `"received"`; e incrementa `version`.
4. Grava `purchase_order.copies_received` em `audit.events` e agenda no `afterCommit` a publicação de `CopiesReceived` v1 para a `CirculationFacade.handleCopiesReceived` (História 4, `RN-12`).
5. Devolve `201` com o recebimento e o pedido atualizado.

**Fluxos alternativos / exceções**:
- **1a.** `copies` vazia ou com mais de 100 exemplares, código fora do padrão da ADR-0006 ou o mesmo código lido duas vezes na mesma confirmação -> `400 /problems/validation-error` apontando `copies[i].barcode`.
- **1b.** `orderId` inexistente, ou `itemId` que não pertence ao pedido -> `404 /problems/not-found`.
- **2a.** Código já registrado na Circulação -> `409 /problems/barcode-taken`; nada é gravado.
- **3a.** `version` defasada -> `409 /problems/version-conflict` com `currentVersion`.
- **3b.** Pedido `"open"` (ainda não enviado) ou `"cancelled"` -> `409 /problems/invalid-order-state`.
- **3c.** Algum item passaria da quantidade encomendada -> `409 /problems/receipt-exceeds-order`; nenhum exemplar da confirmação é gravado.
- **3d.** Código já recebido antes, neste ou em outro pedido -> `409 /problems/barcode-taken`.
- **4a.** Falha na transação antes do `COMMIT` -> `ROLLBACK` completo e a Circulação não é chamada.

**Por que esta prioridade**: é o caso de uso que materializa a invariante do agregado ("nunca recebe mais do que encomendou") e a fronteira transacional entre dois contextos: o recebimento fecha numa transação, e o registro do exemplar na Circulação acontece depois, em outra.
**Teste independente**: com um pedido enviado de 3 exemplares de `A` e 1 de `B`, receber 2 de `A` (pedido recebido em parte), tentar receber 2 de `A` quando só falta 1 (recusado inteiro), receber exatamente o que falta (pedido recebido), e tentar ler um código já usado.

**Critérios de aceite**:

- **[3.1]** **Dado** um pedido `"sent"` com o item `A` (`quantity: 3`) e o item `B` (`quantity: 1`), **quando** a bibliotecária confirma o recebimento de 2 exemplares de `A` com os códigos `" ab-0001 "` e `"AB-0002"`, **então** recebe `201`, o item `A` fica com `receivedQuantity: 2` e `remainingQuantity: 1`, o item `B` com `receivedQuantity: 0`, o pedido passa a `"partially-received"` com `version + 1`, os códigos são gravados normalizados (`"AB-0001"`, `"AB-0002"`), `purchase_order.copies_received` é auditado e, após o `COMMIT`, `CopiesReceived` v1 é entregue à `CirculationFacade` com os 2 códigos e o `workId` de `A` (`RN-11`, `RN-12`).
- **[3.2]** **Dado** o pedido de `[3.1]` (falta exatamente 1 exemplar de `A` e 1 de `B`), **quando** a bibliotecária recebe exatamente o que falta, um de cada, **então** os dois itens ficam com `remainingQuantity: 0` e o pedido passa a `"received"` (`RN-10`, `RN-11`).
- **[3.3]** **Dado** um item com 1 exemplar faltando, **quando** a confirmação traz 2 exemplares desse item (um a mais do que falta), **então** recebe `409 /problems/receipt-exceeds-order` e nada é gravado, nem o exemplar que caberia: `receivedQuantity`, `version` e os códigos gravados não mudam e nenhum evento é publicado; num pedido `"received"`, qualquer novo exemplar recebe o mesmo `409` (`RN-11`).
- **[3.4]** **Dado** um pedido `"open"` (ainda não enviado) ou `"cancelled"`, **quando** a bibliotecária tenta receber exemplares, **então** recebe `409 /problems/invalid-order-state` e nada é gravado (`RN-10`).
- **[3.5]** **Dado** um código de barras já recebido em outro recebimento (deste ou de outro pedido) ou já registrado como exemplar na Circulação, **quando** a bibliotecária o lê num recebimento, **então** recebe `409 /problems/barcode-taken` e nada é gravado; o mesmo código lido duas vezes na mesma confirmação recebe `400 /problems/validation-error` (ADR-0006, `RN-11`).
- **[3.6]** **Dado** um item com 1 exemplar faltando e duas bibliotecárias confirmando ao mesmo tempo, com a mesma `version`, o recebimento de 1 exemplar desse item (códigos diferentes), **quando** as duas requisições chegam em paralelo, **então** só uma vence (`201`) e a outra recebe `409 /problems/version-conflict`; o `receivedQuantity` nunca passa da `quantity`, garantido também pelo `CHECK` do banco (`RN-11`, ADR-0021).
- **[3.7]** **Dado** uma falha simulada ao gravar os códigos do recebimento, **quando** a transação aborta antes do `COMMIT`, **então** o pedido, os itens e os códigos ficam como estavam e a `CirculationFacade` não é chamada (`RN-12`).

---

### História 4 — Registrar na Circulação os exemplares recebidos e atender a fila de reserva (`registerReceivedCopies`) (Prioridade: P1)

**Ator**: Sistema (pós-`COMMIT` da Aquisição)
**Fluxo principal (Cockpit)**:
1. Após o `COMMIT` do recebimento, o Mediador executa no `afterCommit` a chamada `CirculationFacade.handleCopiesReceived(event)` com `CopiesReceived` v1: `{ eventId, schemaVersion: 1, occurredAt, purchaseOrderId, receiptId, copies: [{ workId, barcode }] }`.
2. A fachada valida o evento pelo contrato e executa o caso de uso `circulation.register-received-copies` numa transação própria (`mod_circulation`); o `prepare` busca os títulos das obras pela `CatalogFacade`.
3. Para cada exemplar, **na ordem do evento**:
   - se o código de barras já existe em `circulation.copies`, o exemplar é ignorado: nada muda e ninguém é avisado (idempotência pelo código de barras, ADR-0006, `RN-12`);
   - senão, a Circulação procura a reserva `"waiting"` mais antiga da obra (fila FIFO):
     - **havendo reserva**: o `Copy` já nasce `"reserved"`, o `Hold` passa a `"ready"` (`assignedCopyId`, `expiresAt` = agora + 3 dias) e é agendado no `afterCommit` o evento `NewCopyReserved` v1 para a `NoticesFacade` (História 5, `RN-13`);
     - **sem reserva**: o `Copy` nasce `"available"`.
4. Cada exemplar registrado grava `copy.registered` em `audit.events` com `source: "acquisition"`, `purchaseOrderId`, `receiptId` e `assignedHoldId`.

**Fluxos alternativos / exceções**:
- **1a.** Evento com `schemaVersion` diferente de `1` ou fora do contrato -> rejeitado sem gravar nada.
- **3a.** Falha ao gravar qualquer exemplar do evento -> `ROLLBACK` de todos os exemplares do evento, nenhum `Hold` muda e Avisos não é chamado; a reentrega do mesmo evento é segura (idempotência).

**Por que esta prioridade**: é aqui que o exemplar comprado vira exemplar emprestável, e que o aluno que esperava na fila é atendido, como na devolução (`RN-07`).
**Teste independente**: entregar um evento de uma obra sem fila (exemplares `"available"`), de uma obra com fila (primeiro da fila `"ready"`, exemplar `"reserved"`), com mais exemplares que reservas e com mais reservas que exemplares; reentregar o mesmo evento e confirmar que nada se duplica.

**Critérios de aceite**:

- **[4.1]** **Dado** uma obra sem reserva `"waiting"`, **quando** `CopiesReceived` v1 com 2 exemplares dessa obra é entregue à `CirculationFacade`, **então** a Circulação registra 2 `Copy` `"available"` com os códigos recebidos e o `workId` da obra, audita `copy.registered` com `source: "acquisition"` para cada um, e nenhum aviso é emitido (`RN-12`).
- **[4.2]** **Dado** uma obra com as reservas `"waiting"` dos alunos `A` (mais antiga) e `B`, **quando** chega 1 exemplar dessa obra, **então** o `Copy` nasce `"reserved"`, o `Hold` de `A` passa a `"ready"` com `assignedCopyId` do exemplar novo e `expiresAt` exatamente 3 dias depois do registro, o `Hold` de `B` continua `"waiting"`, e após o `COMMIT` `NewCopyReserved` v1 é entregue à `NoticesFacade` para `A` (`RN-07`, `RN-13`).
- **[4.3]** **Dado** uma obra com 1 reserva `"waiting"` (`A`), **quando** chegam 2 exemplares dela no mesmo evento, **então** o primeiro exemplar (na ordem do evento) nasce `"reserved"` para `A` e o segundo nasce `"available"`; **e dado** 3 reservas `"waiting"` e 2 exemplares, as duas reservas mais antigas passam a `"ready"`, cada uma com um exemplar, e a terceira continua `"waiting"` (`RN-13`).
- **[4.4]** **Dado** um evento `CopiesReceived` v1 já processado, **quando** o mesmo evento é entregue de novo (ou chega outro evento com um código já registrado na Circulação), **então** nenhum `Copy` é duplicado, nenhum `Hold` muda e a `NoticesFacade` não é chamada para os códigos já registrados (idempotência pelo código de barras, ADR-0006, `RN-12`).
- **[4.5]** **Dado** um evento com `schemaVersion: 2` ou com campo fora do contrato, **quando** entregue à `CirculationFacade`, **então** é rejeitado com `validation-error` e nada é gravado.
- **[4.6]** **Dado** um evento com 2 exemplares e uma falha simulada ao gravar o segundo, **quando** a transação aborta, **então** nenhum dos dois exemplares fica registrado, nenhum `Hold` muda e a `NoticesFacade` não é chamada; a reentrega do mesmo evento registra os dois (`RN-12`).

---

### História 5 — Avisar o aluno de que um exemplar novo foi reservado para ele (`dispatchNewCopyNotice`) (Prioridade: P1)

**Ator**: Sistema (pós-`COMMIT` da Circulação)
**Fluxo principal (Cockpit)**:
1. Após o `COMMIT` do registro, o Mediador executa no `afterCommit` a chamada `NoticesFacade.handleNewCopyReserved(event)` com `NewCopyReserved` v1: `{ eventId, schemaVersion: 1, occurredAt, copyId, barcode, workId, workTitle, assignedHold: { holdId, studentId, studentRegistration, recipientEmail, expiresAt } }`.
2. O consumidor constrói `idempotencyKey = "res-" + assignedHold.holdId`, a mesma chave do aviso da devolução (ADR-0008, ADR-0024): uma reserva gera no máximo um e-mail, venha o aviso da devolução, da baixa de reserva ou do exemplar novo.
3. Numa transação própria (`mod_notices`), grava o despacho em `notices.dispatches` com `ON CONFLICT (idempotency_key) DO NOTHING`:
   - se inseriu a linha pela primeira vez, aciona `EmailSender.send(...)` com texto em `pt-BR` que diz que **um exemplar novo chegou** (não que foi devolvido) e registra `notice.sent`;
   - se a chave já existia, devolve `"skipped"` sem enviar outro e-mail.

**Fluxos alternativos / exceções**:
- **1a.** O registro na Circulação sofre `ROLLBACK` -> o `afterCommit` não executa e nenhum aviso é gravado (`[4.6]`).
- **1b.** Evento com `schemaVersion` diferente de `1` -> rejeitado sem gravar nem enviar.

**Por que esta prioridade**: fecha o pedido do autor, "o aluno é avisado, como na devolução", reaproveitando a garantia de entrega única da spec 004.
**Teste independente**: entregar o evento uma vez (1 e-mail), reentregá-lo com outro `eventId` (nenhum e-mail a mais), e fazer o caminho completo do recebimento ao aviso pela API.

**Critérios de aceite**:

- **[5.1]** **Dado** um evento `NewCopyReserved` v1, **quando** entregue pela primeira vez à `NoticesFacade`, **então** grava em `notices.dispatches` um registro com `idempotency_key = "res-" + holdId` e `status = "sent"`, chama o `EmailSender` uma vez com assunto e corpo em `pt-BR` que trazem o título da obra, o código do exemplar, o prazo de retirada e a informação de que o exemplar é novo, e audita `notice.sent` (`RN-13`).
- **[5.2]** **Dado** o mesmo `holdId` já avisado, **quando** o evento é reprocessado (mesmo com outro `eventId`), **então** não envia novo e-mail (`status: "skipped"`) e o total de envios continua `1` (ADR-0024).
- **[5.3]** **Dado** a obra `X` com as reservas `"waiting"` de `A` e `B` e um pedido `"sent"` com 1 exemplar de `X`, **quando** a bibliotecária confirma o recebimento desse exemplar pela API, **então**, de ponta a ponta, `A` passa a ter exatamente 1 aviso em `GET /api/v1/notices` e a reserva `"ready"` com o código do exemplar em `GET /api/v1/circulation/students/{registration}/summary`, e `B` não recebe aviso (`RN-12`, `RN-13`).

---

### História 6 — Cancelar pedido antes do primeiro recebimento (`cancelPurchaseOrder`) (Prioridade: P2)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária cancela um pedido que ainda não recebeu nenhum exemplar (`POST /api/v1/acquisitions/purchase-orders/{orderId}/cancel` com `{ version }`).
2. O agregado confere a `version`, aceita o cancelamento só a partir de `"open"` ou `"sent"`, passa a `"cancelled"`, registra `cancelledAt` e incrementa `version` (`RN-10`).
3. Grava `purchase_order.cancelled` em `audit.events` e devolve `200`.

**Fluxos alternativos / exceções**:
- **2a.** Pedido que já recebeu algum exemplar (`"partially-received"` ou `"received"`) ou já cancelado -> `409 /problems/invalid-order-state`.
- **2b.** `version` defasada -> `409 /problems/version-conflict` com `currentVersion`.

**Critérios de aceite**:

- **[6.1]** **Dado** um pedido `"open"` ou `"sent"`, **quando** a bibliotecária envia `POST /api/v1/acquisitions/purchase-orders/{orderId}/cancel` com a `version` atual, **então** recebe `200` com `status: "cancelled"`, `cancelledAt` preenchido e `version + 1`, e `purchase_order.cancelled` é auditado (`RN-10`).
- **[6.2]** **Dado** um pedido `"partially-received"` (já recebeu o primeiro exemplar) ou `"received"`, **quando** a bibliotecária tenta cancelá-lo, **então** recebe `409 /problems/invalid-order-state` e o pedido não muda (`RN-10`).
- **[6.3]** **Dado** um pedido `"cancelled"`, **quando** a bibliotecária tenta cancelá-lo de novo, enviá-lo ou receber exemplares nele, **então** recebe `409 /problems/invalid-order-state`; e com `version` defasada num pedido cancelável recebe `409 /problems/version-conflict` com `currentVersion` (`RN-10`, ADR-0021).

---

### História 7 — Consultar pedidos de compra e tela da bibliotecária (`listPurchaseOrders`, `getPurchaseOrder`) (Prioridade: P2)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária abre a tela "Aquisições" ou chama `GET /api/v1/acquisitions/purchase-orders`, podendo filtrar por `status`, com `limit` (1 a 100, padrão 20) e `cursor` (ADR-0020).
2. O módulo lê apenas o schema `acquisitions` e completa o título de cada obra pela `CatalogFacade.getWorksByIds`, sem guardar cópia do título (ADR-0017).
3. Ao abrir um pedido (`GET /api/v1/acquisitions/purchase-orders/{orderId}`), vê os itens com o que foi encomendado, recebido e o que falta, os preços em reais e os recebimentos com os códigos lidos.

**Fluxos alternativos / exceções**:
- **1a.** `limit` fora de `1..100`, `cursor` malformado ou `status` desconhecido -> `400 /problems/validation-error`.
- **3a.** `orderId` inexistente -> `404 /problems/not-found`.

**Critérios de aceite**:

- **[7.1]** **Dado** pedidos em estados diferentes, **quando** a bibliotecária chama `GET /api/v1/acquisitions/purchase-orders?status=sent`, **então** recebe só os pedidos `"sent"`, em ordem `id DESC`; percorrendo as páginas por `nextCursor`, recebe cada pedido uma única vez e a última página traz `nextCursor: null`; `limit` fora de `1..100` ou `cursor` inválido -> `400 /problems/validation-error`.
- **[7.2]** **Dado** um pedido com dois recebimentos, **quando** a bibliotecária chama `GET /api/v1/acquisitions/purchase-orders/{orderId}`, **então** recebe `200` com cada item trazendo o título da obra vindo do Acervo, `quantity`, `receivedQuantity`, `remainingQuantity`, `unitPriceCents` e `totalCents`, e a lista de recebimentos com `receivedAt` e os códigos lidos; `orderId` UUID válido inexistente -> `404 /problems/not-found`.
- **[7.3]** **Dado** a tela React "Aquisições" (`/aquisicoes`), **quando** usada no navegador pela bibliotecária, **então** ela abre um pedido escolhendo obras do catálogo e informando quantidade e preço em reais (R\$), envia, cancela e recebe exemplares lendo os códigos um a um, vendo por item quanto falta, e vê em `pt-BR` as recusas de recebimento acima do pedido, código repetido, estado inválido e conflito de versão (com o componente `VersionConflict`); o aluno não vê o item "Aquisições" no menu e, se abrir a rota, vê "Esta área é exclusiva da bibliotecária." (`RN-09`).

### Casos de borda

- Quantidade `0` recusada e `1` aceita; preço `0` recusado e `1` centavo aceito -> `[1.2]`.
- Obra fora do Acervo, sozinha ou misturada com obras existentes -> `[1.4]`.
- Papel diferente de `librarian` em qualquer rota de Aquisição -> `[1.5]`.
- Receber exatamente o que falta (pedido vira `"received"`) e um exemplar a mais do que falta (recusa do lote inteiro) -> `[3.2]`, `[3.3]`.
- Cancelar depois do primeiro recebimento -> `[6.2]`; cancelar, enviar ou receber pedido cancelado -> `[6.3]`.
- Código de barras repetido: na mesma confirmação (`400`), já recebido antes ou já registrado na Circulação (`409`) -> `[3.5]`; reentrega do evento -> `[4.4]`.
- Código com espaços nas pontas e minúsculas é gravado normalizado, igual nos dois contextos -> `[3.1]`, `[4.1]`.
- Concorrência entre dois recebimentos do mesmo pedido, com `CHECK (received_quantity <= quantity)` no banco como segunda barreira -> `[3.6]`.
- Mais exemplares que reservas e mais reservas que exemplares no mesmo evento, atendidos na ordem FIFO -> `[4.3]`.
- Falha antes do `COMMIT` em cada uma das duas transações (Aquisição e Circulação): nada é publicado adiante -> `[3.7]`, `[4.6]`.
- Relógio determinístico injetado (`ClockPort`) para `sentAt`, `cancelledAt`, `receivedAt` e o prazo de 3 dias da reserva atendida -> `[2.1]`, `[4.2]`, `[6.1]`.
- Transições proibidas do `PurchaseOrder` lançam erro de invariante no domínio (`domain/`), testadas sem banco e mortas pelo Stryker -> `[2.2]`, `[3.4]`, `[6.2]`, `[6.3]`.
- A role `mod_acquisitions` não lê `circulation.copies` nem `catalog.works` (`permission denied` no PostgreSQL) -> teste de integração do plano (CS-004).

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato HTTP em `contracts/openapi/paths/acquisitions.yaml` (tag `acquisitions`), todas as rotas só para `librarian`:

| Método e rota | Caso de uso | Sucesso |
|---|---|---|
| `POST /api/v1/acquisitions/purchase-orders` | `openPurchaseOrder` | `201` + `Location` |
| `GET /api/v1/acquisitions/purchase-orders?status=&limit=&cursor=` | `listPurchaseOrders` | `200` página |
| `GET /api/v1/acquisitions/purchase-orders/{orderId}` | `getPurchaseOrder` | `200` com itens e recebimentos |
| `POST /api/v1/acquisitions/purchase-orders/{orderId}/send` | `sendPurchaseOrder` | `200` |
| `POST /api/v1/acquisitions/purchase-orders/{orderId}/receipts` | `receiveCopies` | `201` com recebimento e pedido |
| `POST /api/v1/acquisitions/purchase-orders/{orderId}/cancel` | `cancelPurchaseOrder` | `200` |

- Problemas RFC 9457 novos: `409 /problems/invalid-order-state` (operação que o estado do pedido não permite) e `409 /problems/receipt-exceeds-order` (recebimento que passaria da quantidade encomendada). Reaproveitados: `validation-error`, `forbidden`, `not-found`, `version-conflict`, `barcode-taken`.
- Dinheiro em centavos inteiros (`unitPriceCents`, `totalCents`), como no resto da API.
- Tabelas `acquisitions.*` em `contracts/db/migrations/0007_acquisitions.sql`, que também cria o schema `acquisitions` e a role `mod_acquisitions`. Nenhuma FK para `catalog.works` nem para `circulation.*`: o item guarda só o `workId`.
- Fachada nova `CirculationFacade` em `circulation/public` (`handleCopiesReceived`, `findRegisteredBarcodes`) e método novo `NoticesFacade.handleNewCopyReserved`, ambos chamados em processo.

### Eventos publicados e contratos dos eventos

Os dois eventos são contratos versionados em `packages/contract` (esquemas Zod `.strict()`), entregues após o `COMMIT` do publicador (ADR-0024, [ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md)).

| Evento | Publicador -> consumidor | Campos | Idempotência |
|---|---|---|---|
| `CopiesReceived` v1 | Aquisição -> Circulação (`CirculationFacade.handleCopiesReceived`) | `eventId`, `schemaVersion: 1`, `occurredAt`, `purchaseOrderId`, `receiptId`, `copies: [{ workId, barcode }]` (1 a 100) | Código de barras: exemplar já registrado é ignorado |
| `NewCopyReserved` v1 | Circulação -> Avisos (`NoticesFacade.handleNewCopyReserved`) | `eventId`, `schemaVersion: 1`, `occurredAt`, `copyId`, `barcode`, `workId`, `workTitle`, `assignedHold: { holdId, studentId, studentRegistration, recipientEmail, expiresAt }` | `idempotencyKey = "res-" + holdId`, a mesma do `CopyReturned` v1 |

O `CopyReturned` v1 (spec 004) não muda: continua saindo da devolução e da baixa de reserva.

### Regras de negócio, Auditoria e Telemetria

Regras novas, que a implementação acrescenta à tabela de `docs/dominio.md`:

| Regra | Enunciado |
|---|---|
| **RN-09** | Só a bibliotecária abre e opera pedidos de compra. O pedido é feito a um fornecedor e tem ao menos um item; cada item (`PurchaseItem`) aponta uma obra já catalogada no Acervo (conferida pela `CatalogFacade`), uma quantidade inteira ≥ 1 e um preço unitário em centavos ≥ 1. Obra nova é catalogada antes, no Acervo. |
| **RN-10** | Estados do pedido: `open` (aberto) -> `sent` (enviado) -> `partially-received` (recebido em parte) -> `received` (recebido). O cancelamento (`cancelled`) só é aceito em `open` ou `sent`, isto é, antes do primeiro recebimento. `received` e `cancelled` são finais. |
| **RN-11** | No recebimento, cada exemplar é identificado pelo código de barras lido no balcão, único em todo o acervo físico (ADR-0006). Pedido aberto (ainda não enviado) ou cancelado não recebe exemplar, e a quantidade recebida de um item nunca passa da encomendada: o recebimento que passaria é recusado inteiro (invariante do agregado `PurchaseOrder`). Num pedido `received` nada falta, então qualquer exemplar a mais é recusado por essa invariante. |
| **RN-12** | Os exemplares recebidos são registrados na Circulação depois do `COMMIT` da Aquisição, pelo evento `CopiesReceived` v1, numa transação da Circulação; o registro é idempotente pelo código de barras. |
| **RN-13** | Exemplar recebido de obra com fila de reserva vai para a reserva `waiting` mais antiga (FIFO): nasce `reserved`, a reserva passa a `ready` com a janela de 3 dias para retirada, e o aluno é avisado por e-mail idempotente, como na devolução (`RN-07`, `RN-08`). |

Máquina de estados do pedido de compra (`PurchaseOrder`):

```mermaid
stateDiagram-v2
  [*] --> open : abrir pedido [bibliotecária, obras no Acervo]
  open --> sent : enviar ao fornecedor
  open --> cancelled : cancelar
  sent --> cancelled : cancelar [nenhum exemplar recebido]
  sent --> partially_received : receber [ainda falta exemplar]
  sent --> received : receber [nada falta]
  partially_received --> partially_received : receber [ainda falta exemplar]
  partially_received --> received : receber [nada falta]
  received --> [*]
  cancelled --> [*]
```

> No código (ADR-0030), `PurchaseOrderStatus` é `"open" | "sent" | "partially-received" | "received" | "cancelled"`; o diagrama usa `partially_received` porque o Mermaid não aceita hífen no nome do estado.

Na Circulação, a máquina do `Copy` (`RN-07`) ganha uma entrada: `[*] --> reserved : registrar exemplar recebido [há fila de reserva]` ([ADR-0032](../../docs/adr/0032-exemplar-recebido-atende-a-fila-de-reserva.md)). A transição `available -> reserved` continua proibida.

- Eventos auditados: `purchase_order.opened`, `purchase_order.sent`, `purchase_order.cancelled`, `purchase_order.copies_received` (Aquisição); `copy.registered` com `source: "acquisition"`, `purchaseOrderId`, `receiptId` e `assignedHoldId` (Circulação); `notice.sent` (Avisos); `authz.denied` nas negações.
- Telemetria sem dado pessoal (constituição, princípio VI): spans com `purchaseOrder.id`, `receipt.id` e quantidade de exemplares, nunca o nome do fornecedor nem o e-mail do aluno.

## Decisões desta spec

Tomadas ao especificar, dentro do domínio aprovado; as duas primeiras viraram ADR.

- **Aviso do exemplar novo por evento próprio** ([ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md)): a Circulação publica `NewCopyReserved` v1 em vez de reaproveitar `CopyReturned` v1, porque nada foi devolvido e o texto do e-mail diria o contrário. A chave `res-<holdId>` é a mesma, então uma reserva continua gerando no máximo um e-mail.
- **Exemplar recebido nasce `reserved`** ([ADR-0032](../../docs/adr/0032-exemplar-recebido-atende-a-fila-de-reserva.md)): fábrica nova `Copy.registerReserved`, na mesma transação que promove o `Hold`; um `Hold` por exemplar, na ordem do evento.
- **Fornecedor mínimo**: só o nome (`supplierName`, 1 a 200 caracteres, sem espaços nas pontas), guardado no próprio pedido; não há cadastro de fornecedores.
- **`PurchaseItem` mantém o nome do glossário** e passa a apontar a obra pelo `workId` (não pelo ISBN); o fornecedor sobe do item para o pedido.
- **Recebimento parcial por item**: cada `PurchaseItem` guarda `receivedQuantity`; o estado do pedido é derivado dos itens. Cada confirmação gera um `Receipt` e é tudo ou nada.
- **Dinheiro em centavos** com objeto de valor `Money` próprio da Aquisição (nenhum módulo importa o domínio de outro); os totais são calculados, não gravados. O preço mínimo é 1 centavo: item sem preço seria doação, que o domínio aprovado não trata.
- **`version` no corpo também no recebimento** (ADR-0021), com o `CHECK (received_quantity <= quantity)` no banco como segunda barreira da invariante.
- **Código de barras conferido antes de gravar**: o `prepare` do recebimento pergunta à `CirculationFacade.findRegisteredBarcodes`, e o índice único em `acquisitions.received_copies` cobre os recebimentos.
- **Item que não pertence ao pedido e obra fora do Acervo respondem `404 /problems/not-found`**, como o `workId` inexistente em `[5.1]` da spec 003.
- **Lotes de 1 a 100** em `items` e em `copies`, a mesma convenção do `BatchWorksRequest` e do `limit` (ADR-0020).

## Questões em aberto (para o autor)

Pontos que o domínio aprovado não decide. Nenhum entrou nos critérios; a spec segue o comportamento indicado entre parênteses até o autor decidir.

1. **Pedido recebido em parte que o fornecedor não completa**: como o cancelamento só vale antes do primeiro recebimento, o pedido fica `"partially-received"` para sempre. Encerrar com falta deve existir? (Hoje não existe.)
2. **A mesma obra em dois itens do mesmo pedido**: proibir ou aceitar? (Hoje aceita; o recebimento aponta o `itemId`, então funciona nos dois casos.)
3. **Editar itens enquanto o pedido está `"open"`** (incluir, remover, mudar quantidade ou preço)? (Hoje o pedido nasce completo e só muda de estado.)
4. **Teto de quantidade por item e de preço unitário**? (Hoje só o mínimo `1`.)
5. **Entrega perdida entre os dois contextos**: se o processo cair depois do `COMMIT` do recebimento e antes do registro na Circulação, os exemplares ficam só na Aquisição. Outbox persistente ou um botão "reenviar à Circulação"? (Hoje a ADR-0031 aceita o risco, como a ADR-0024 aceitou para o aviso: a reentrega é segura e a bibliotecária pode cadastrar o exemplar à mão pelo `register-copy`.)
6. **`register-copy` manual (spec 003 `[5.1]`) não atende a fila**: o exemplar cadastrado à mão nasce `"available"` mesmo com reserva esperando. Alinhar com o recebimento? (Hoje fica como está.)
7. **Unificar os avisos de reserva pronta**: migrar a devolução e a baixa de reserva para um evento único (`HoldReady` v1) e aposentar o `CopyReturned` v1? (Hoje os dois eventos convivem, com a mesma chave de idempotência.)
8. **Cadastro de fornecedores** (CNPJ, contato)? (Hoje só o nome no pedido.)

## Critérios de sucesso *(obrigatório)*

- **CS-001**: Todos os critérios `[1.1]` a `[7.3]` verificados por testes automatizados, um teste por critério com o número no nome, e nota de mutação ≥ 80% no domínio e nas fatias de `acquisitions` e nas partes alteradas de `circulation` e `notices`.
- **CS-002**: A invariante "nunca recebe mais do que encomendou" provada em três camadas: no agregado (teste de unidade), no banco (`CHECK`) e sob concorrência real no PGlite (`Promise.all`) (`[3.3]`, `[3.6]`).
- **CS-003**: Do código de barras ao e-mail: um exemplar recebido de obra com fila gera exatamente 1 e-mail para o primeiro da fila, também quando o evento é reentregue (`[4.4]`, `[5.2]`, `[5.3]`).
- **CS-004**: Fronteiras verdes: `deps:check` aceita a Aquisição importando só `catalog/public` e `circulation/public`, e a role `mod_acquisitions` recebe `permission denied` ao ler `circulation.copies` e `catalog.works`.

## Fora do escopo

- Catalogar obra nova a partir do pedido: a obra entra antes, pelo Acervo (spec 002).
- Cadastro de fornecedores, orçamento e aprovação de compra, nota fiscal e pagamento ao fornecedor.
- Exemplar que chega avariado, devolução ao fornecedor e recebimento de exemplar que não foi encomendado.
- Tela da Aquisição para o aluno e aviso ao aluno sobre compras: ele só é avisado quando o exemplar novo atende a reserva dele.
- Modo separado (`/internal/v1/*` por HTTP) para a Aquisição e para a `CirculationFacade`: as duas fachadas novas rodam só em processo.
- Outbox persistente entre Aquisição e Circulação (questão em aberto 5).
