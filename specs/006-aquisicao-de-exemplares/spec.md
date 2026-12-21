# Especificação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Pasta da fatia**: `specs/006-aquisicao-de-exemplares/`
**Data**: 2026-12-21
**Status**: Especificada (aguarda aprovação do autor antes de qualquer código)
**Módulo(s)**: `acquisitions` (novo, subdomínio de suporte) · schema `acquisitions` (`mod_acquisitions`) · consome `catalog/public` e `circulation/public` · altera `circulation` (todo exemplar novo, recebido ou cadastrado, atende a fila de reserva) e `notices` (aviso de exemplar novo)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Abrir pedido de compra a um fornecedor (`openPurchaseOrder`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária informa o fornecedor e, por item, a obra (escolhida na busca do Acervo), a quantidade e o preço unitário (`POST /api/v1/acquisitions/purchase-orders` com `{ supplierName, items: [{ workId, quantity, unitPriceCents }] }`).
2. No `prepare`, o sistema confere pela `CatalogFacade.getWorksByIds` que toda obra já está catalogada no Acervo (`RN-09`).
3. Na transação (`mod_acquisitions`), o agregado `PurchaseOrder` nasce `"open"` com `version = 1`, valida cada `PurchaseItem` e calcula com o objeto de valor `Money` o total de cada item e do pedido, guardando só o `workId` da obra (sem FK para `catalog`); grava `purchase_order.opened` e devolve `201` com `Location`.

**Fluxos alternativos / exceções**:
- **1a.** Fornecedor vazio, lista de itens vazia, quantidade ou preço zero, negativo ou decimal, campo desconhecido -> `400 /problems/validation-error`.
- **2a.** Obra fora do Acervo -> `404 /problems/not-found`; a obra nova é catalogada antes, no Acervo (spec 002).

**Critérios de aceite**:

- **[1.1]** **Dado** uma bibliotecária e as obras `A` e `B` catalogadas no Acervo, **quando** envia `POST /api/v1/acquisitions/purchase-orders` com `supplierName: "  Livraria Central  "` e os itens `{ A, quantity: 1, unitPriceCents: 8990 }` e `{ B, quantity: 3, unitPriceCents: 4500 }`, **então** recebe `201` com `Location`, `status: "open"`, `version: 1`, `supplierName: "Livraria Central"`, cada item com `receivedQuantity: 0` e `totalCents` `8990` e `13500`, `totalCents` do pedido `22490`, e `purchase_order.opened` é auditado (`RN-09`).
- **[1.2]** **Dado** um item com `quantity` `0`, negativa ou decimal, ou com `unitPriceCents` `0`, **quando** a bibliotecária tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando o campo (ex.: `items[0].quantity`) e nada é gravado; com `quantity: 1` e `unitPriceCents: 1` (limite inferior) o pedido é aberto (`RN-09`).
- **[1.3]** **Dado** `supplierName` vazio ou só com espaços, ou a lista `items` vazia, **quando** tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando `supplierName` ou `items`.
- **[1.4]** **Dado** um `workId` com formato UUID válido que não existe no Acervo, **quando** tenta abrir o pedido com esse item (sozinho ou junto de obras existentes), **então** recebe `404 /problems/not-found` indicando a obra, e nenhum pedido nem item é gravado (`RN-09`).
- **[1.5]** **Dado** um aluno autenticado (`student`), **quando** chama qualquer rota de `/api/v1/acquisitions/*` (abrir, enviar, receber, cancelar, listar ou detalhar), **então** recebe `403 /problems/forbidden`, `authz.denied` é auditado e nenhum pedido muda (`RN-09`, ADR-0010).

---

### História 2 — Enviar o pedido ao fornecedor (`sendPurchaseOrder`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`), com `POST /api/v1/acquisitions/purchase-orders/{orderId}/send` e `{ version }`
**Critérios de aceite**:

- **[2.1]** **Dado** um pedido `"open"` com `version: 1`, **quando** a bibliotecária envia `POST /api/v1/acquisitions/purchase-orders/{orderId}/send` com `{ version: 1 }`, **então** recebe `200` com `status: "sent"`, `sentAt` preenchido e `version: 2`, e `purchase_order.sent` é auditado (`RN-10`).
- **[2.2]** **Dado** um pedido em `"sent"`, `"partially-received"`, `"received"` ou `"cancelled"`, **quando** tenta enviá-lo, **então** recebe `409 /problems/invalid-order-state` e o pedido não muda (`RN-10`).
- **[2.3]** **Dado** uma `version` defasada, ou duas bibliotecárias enviando o mesmo pedido ao mesmo tempo com a mesma `version`, **quando** enviam, **então** só uma vence (`200`) e a outra recebe `409 /problems/version-conflict` com `currentVersion` (ADR-0021).

---

### História 3 — Receber exemplares lendo o código de barras (`receiveCopies`) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`)
**Fluxo principal (Cockpit)**:
1. Com a caixa do fornecedor no balcão, a bibliotecária escolhe o item de cada exemplar que chegou, lê o código de barras dele e confirma (`POST /api/v1/acquisitions/purchase-orders/{orderId}/receipts` com `{ version, copies: [{ itemId, barcode }] }`).
2. No `prepare`, o sistema normaliza os códigos (ADR-0006) e pergunta à `CirculationFacade.findRegisteredBarcodes` se algum já pertence a um exemplar registrado (`RN-11`).
3. Na transação (`mod_acquisitions`), o agregado `PurchaseOrder` confere a `version`, recusa pedido `"open"`, `"cancelled"` ou `"closed"`, soma os exemplares lidos ao `receivedQuantity` de cada item e **recusa o recebimento inteiro** se algum item passar do encomendado (`RN-11`); registra o `Receipt` e o evento de domínio `CopiesReceived`, recalcula o estado (`"partially-received"` ou `"received"`) e grava `purchase_order.copies_received`.
4. Depois do `COMMIT`, o `afterCommit` publica `CopiesReceived` v1 para a Circulação (História 4, `RN-12`); a resposta é `201` com o recebimento e o pedido.

**Fluxos alternativos / exceções**:
- **1a.** `copies` vazia ou com mais de 100 exemplares, ou código fora do padrão da ADR-0006 -> `400 /problems/validation-error`; `orderId` inexistente ou `itemId` de outro pedido -> `404 /problems/not-found`.

**Por que esta prioridade**: materializa a invariante do agregado ("nunca recebe mais do que encomendou") e a fronteira entre dois contextos: o recebimento fecha numa transação, e o registro na Circulação acontece depois, em outra.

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
1. A `CirculationFacade.handleCopiesReceived(event)` valida o `CopiesReceived` v1 e executa `circulation.register-received-copies` numa transação própria (`mod_circulation`); o `prepare` lê os títulos das obras pela `CatalogFacade`.
2. Para cada exemplar, na ordem do evento: código já existente em `circulation.copies` é ignorado (idempotência, ADR-0006); senão, havendo reserva `"waiting"` na obra, o `Copy` nasce `"reserved"`, a reserva mais antiga (FIFO) passa a `"ready"` com prazo de 3 dias e o `afterCommit` publica `NewCopyReserved` v1 para Avisos (`RN-13`); sem reserva, o `Copy` nasce `"available"`. Cada exemplar registrado grava `copy.registered` com `source: "acquisition"`, `purchaseOrderId`, `receiptId` e `assignedHoldId`.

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
1. A `NoticesFacade.handleNewCopyReserved(event)` recebe o `NewCopyReserved` v1 e usa `idempotencyKey = "res-" + holdId`, a mesma chave do aviso de devolução (ADR-0024): uma reserva gera no máximo um e-mail, venha de onde vier o aviso. Numa transação `mod_notices`, grava o despacho com `ON CONFLICT (idempotency_key) DO NOTHING`; na primeira vez envia o e-mail, que diz que **um exemplar novo chegou** (não que foi devolvido), e audita `notice.sent`; na repetição, devolve `"skipped"`.

**Critérios de aceite**:

- **[5.1]** **Dado** um evento `NewCopyReserved` v1, **quando** entregue pela primeira vez à `NoticesFacade`, **então** grava em `notices.dispatches` um registro com `idempotency_key = "res-" + holdId` e `status = "sent"`, chama o `EmailSender` uma vez com assunto e corpo em `pt-BR` que trazem o título da obra, o código do exemplar, o prazo de retirada e a informação de que o exemplar é novo, e audita `notice.sent` (`RN-13`).
- **[5.2]** **Dado** o mesmo `holdId` já avisado, **quando** o evento é reprocessado (mesmo com outro `eventId`), **então** não envia novo e-mail (`status: "skipped"`) e o total de envios continua `1` (ADR-0024).
- **[5.3]** **Dado** a obra `X` com 1 exemplar emprestado ao aluno `C`, as reservas `"waiting"` de `A` e `B` e um pedido `"sent"` com 1 exemplar de `X`, **quando** a bibliotecária confirma o recebimento desse exemplar pela API, **então**, de ponta a ponta, `A` passa a ter exatamente 1 aviso em `GET /api/v1/notices` e a reserva `"ready"` com o código do exemplar em `GET /api/v1/circulation/students/{registration}/summary`, e `B` não recebe aviso (`RN-12`, `RN-13`).

---

### História 6 — Cancelar pedido antes do primeiro recebimento (`cancelPurchaseOrder`) (Prioridade: P2)

**Ator**: Bibliotecária (`librarian`), com `POST /api/v1/acquisitions/purchase-orders/{orderId}/cancel` e `{ version }`
**Critérios de aceite**:

- **[6.1]** **Dado** um pedido `"open"` ou `"sent"`, **quando** a bibliotecária envia `POST /api/v1/acquisitions/purchase-orders/{orderId}/cancel` com a `version` atual, **então** recebe `200` com `status: "cancelled"`, `cancelledAt` preenchido e `version + 1`, e `purchase_order.cancelled` é auditado (`RN-10`).
- **[6.2]** **Dado** um pedido `"partially-received"` (já recebeu o primeiro exemplar) ou `"received"`, **quando** a bibliotecária tenta cancelá-lo, **então** recebe `409 /problems/invalid-order-state` e o pedido não muda (`RN-10`).
- **[6.3]** **Dado** um pedido `"cancelled"`, **quando** a bibliotecária tenta cancelá-lo de novo, enviá-lo ou receber exemplares nele, **então** recebe `409 /problems/invalid-order-state`; e com `version` defasada num pedido cancelável recebe `409 /problems/version-conflict` com `currentVersion` (`RN-10`, ADR-0021).

---

### História 7 — Consultar pedidos de compra e tela da bibliotecária (`listPurchaseOrders`, `getPurchaseOrder`) (Prioridade: P2)

**Ator**: Bibliotecária (`librarian`), na tela "Aquisições" ou em `GET /api/v1/acquisitions/purchase-orders` (filtro `status`, `limit` e `cursor`, ADR-0020); os títulos das obras vêm da `CatalogFacade`, sem cópia no schema `acquisitions`.
**Critérios de aceite**:

- **[7.1]** **Dado** pedidos em estados diferentes, **quando** a bibliotecária chama `GET /api/v1/acquisitions/purchase-orders?status=sent`, **então** recebe só os pedidos `"sent"`, em ordem `id DESC`; percorrendo as páginas por `nextCursor`, recebe cada pedido uma única vez e a última página traz `nextCursor: null`; `limit` fora de `1..100` ou `cursor` inválido -> `400 /problems/validation-error`.
- **[7.2]** **Dado** um pedido com dois recebimentos, **quando** a bibliotecária chama `GET /api/v1/acquisitions/purchase-orders/{orderId}`, **então** recebe `200` com cada item trazendo o título da obra vindo do Acervo, `quantity`, `receivedQuantity`, `remainingQuantity`, `unitPriceCents` e `totalCents`, e a lista de recebimentos com `receivedAt` e os códigos lidos; `orderId` UUID válido inexistente -> `404 /problems/not-found`.
- **[7.3]** **Dado** a tela React "Aquisições" (`/aquisicoes`), **quando** usada no navegador pela bibliotecária, **então** ela abre um pedido escolhendo obras do catálogo e informando quantidade e preço em reais (R\$), envia, cancela e recebe exemplares lendo os códigos um a um, vendo por item quanto falta, e vê em `pt-BR` as recusas de recebimento acima do pedido, código repetido, estado inválido e conflito de versão (com o componente `VersionConflict`); o aluno não vê o item "Aquisições" no menu e, se abrir a rota, vê "Esta área é exclusiva da bibliotecária." (`RN-09`).

---

### História 8 — Encerrar pedido recebido em parte (`closePurchaseOrder`) (Prioridade: P2)

**Ator**: Bibliotecária (`librarian`), quando o fornecedor não vai completar o pedido, com `POST /api/v1/acquisitions/purchase-orders/{orderId}/close` e `{ version }`
**Critérios de aceite**:

- **[8.1]** **Dado** um pedido `"partially-received"` em que o item `A` recebeu 2 de 3 exemplares, **quando** a bibliotecária envia `POST /api/v1/acquisitions/purchase-orders/{orderId}/close` com a `version` atual, **então** recebe `200` com `status: "closed"`, `closedAt` preenchido e `version + 1`; o item `A` mantém `receivedQuantity: 2` e o saldo de 1 exemplar fica como não entregue (`remainingQuantity: 1`); os exemplares já registrados na Circulação não mudam, nenhum evento é publicado e `purchase_order.closed` é auditado (`RN-14`).
- **[8.2]** **Dado** um pedido `"open"`, `"sent"`, `"received"` ou `"cancelled"`, **quando** a bibliotecária tenta encerrá-lo, **então** recebe `409 /problems/invalid-order-state` e o pedido não muda; com `version` defasada num pedido `"partially-received"`, recebe `409 /problems/version-conflict` com `currentVersion` (`RN-14`, ADR-0021).
- **[8.3]** **Dado** um pedido `"closed"`, **quando** a bibliotecária tenta receber exemplares nele, enviá-lo, cancelá-lo ou encerrá-lo de novo, **então** recebe `409 /problems/invalid-order-state` e nada é gravado (`RN-10`, `RN-14`).
- **[8.4]** **Dado** a tela "Aquisições", **quando** a bibliotecária abre um pedido `"partially-received"`, **então** vê a ação "Encerrar pedido", que não aparece nos outros estados; depois de encerrar, o pedido aparece como "Encerrado" e cada item mostra o saldo como "não entregue" (`RN-14`).

---

### História 9 — Cadastrar exemplar à mão também atende a fila de reserva (`registerCopy`, alterado) (Prioridade: P1)

**Ator**: Bibliotecária (`librarian`), com `POST /api/v1/circulation/copies` (spec 003 `[5.1]`), por exemplo ao incorporar uma doação
**Critérios de aceite**:

- **[9.1]** **Dado** uma obra com 1 exemplar emprestado ao aluno `C` e as reservas `"waiting"` de `A` (mais antiga) e `B`, **quando** a bibliotecária cadastra um exemplar novo dessa obra em `POST /api/v1/circulation/copies`, **então** recebe `201` com o `Copy` em `"reserved"`; o `Hold` de `A` passa a `"ready"` com `assignedCopyId` do exemplar e `expiresAt` 3 dias depois, o de `B` continua `"waiting"`, `copy.registered` é auditado com `assignedHoldId`, e após o `COMMIT` `NewCopyReserved` v1 é entregue à `NoticesFacade` para `A` (`RN-13`, ADR-0032).
- **[9.2]** **Dado** uma obra sem reserva `"waiting"`, **quando** a bibliotecária cadastra um exemplar, **então** ele nasce `"available"` e nenhum aviso é emitido, como na spec 003 `[5.1]`; código repetido continua `409 /problems/barcode-taken` e `workId` inexistente, `404 /problems/not-found` (`RN-13`).

### Casos de borda

- Quantidade e preço `0` recusados e `1` aceitos -> `[1.2]`; obra fora do Acervo -> `[1.4]`; papel diferente de `librarian` -> `[1.5]`.
- Receber exatamente o que falta e um exemplar a mais do que falta -> `[3.2]`, `[3.3]`; cancelar depois do primeiro recebimento -> `[6.2]`; encerrar fora de `"partially-received"` e receber em pedido encerrado -> `[8.2]`, `[8.3]`.
- Código repetido no corpo (`400`), já recebido ou já na Circulação (`409`), reentrega do evento -> `[3.5]`, `[4.4]`; código com espaços e minúsculas gravado normalizado -> `[3.1]`.
- Dois recebimentos concorrentes, com o `CHECK (received_quantity <= quantity)` como segunda barreira -> `[3.6]`; falha antes do `COMMIT` em cada contexto -> `[3.7]`, `[4.6]`.
- Mais exemplares que reservas e mais reservas que exemplares no mesmo evento -> `[4.3]`. Obra sem exemplar em circulação não tem fila (o `place-hold` da spec 003 recusa com `invalid-copy-state` e continua assim, por decisão do autor): todo exemplar novo dela nasce `"available"` -> `[4.1]`, `[9.2]`.
- Relógio injetado (`ClockPort`) para `sentAt`, `cancelledAt`, `closedAt` e o prazo de 3 dias -> `[2.1]`, `[4.2]`, `[6.1]`, `[8.1]`, `[9.1]`; transições proibidas do `PurchaseOrder` testadas no domínio, sem banco -> `[2.2]`, `[3.4]`, `[6.2]`, `[6.3]`, `[8.2]`, `[8.3]`.

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato HTTP em `contracts/openapi/paths/acquisitions.yaml` (sete rotas sob `/api/v1/acquisitions/purchase-orders`, todas só para `librarian`); dinheiro em centavos inteiros (`unitPriceCents`, `totalCents`); problemas novos `409 /problems/invalid-order-state` e `409 /problems/receipt-exceeds-order`.
- Na Circulação, `POST /api/v1/circulation/copies` passa a responder `201` com `status: "reserved"` quando há fila (descrição do `201` em `contracts/openapi/paths/circulation.yaml`); o esquema `Copy` não muda.
- Tabelas `acquisitions.*` e role `mod_acquisitions` em `contracts/db/migrations/0007_acquisitions.sql`, sem FK para `catalog` nem `circulation`.
- Contratos de evento versionados em `packages/contract`, entregues depois do `COMMIT` do publicador ([ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md)):
  - `CopiesReceivedEventV1` (Aquisição -> `CirculationFacade.handleCopiesReceived`): `{ eventId, schemaVersion: 1, occurredAt, purchaseOrderId, receiptId, copies: [{ workId, barcode }] }`, idempotente pelo código de barras.
  - `NewCopyReservedEventV1` (Circulação -> `NoticesFacade.handleNewCopyReserved`): `{ eventId, schemaVersion: 1, occurredAt, copyId, barcode, workId, workTitle, assignedHold: { holdId, studentId, studentRegistration, recipientEmail, expiresAt } }`, idempotente por `res-<holdId>`, como o `CopyReturnedEventV1`, que não muda.

### Regras de negócio, Auditoria e Telemetria

| Regra | Enunciado |
|---|---|
| **RN-09** | Só a bibliotecária abre e opera pedidos de compra. O pedido é feito a um fornecedor e tem ao menos um item; cada item (`PurchaseItem`) aponta uma obra já catalogada no Acervo (conferida pela `CatalogFacade`), uma quantidade inteira ≥ 1 e um preço unitário em centavos ≥ 1. Obra nova é catalogada antes, no Acervo. |
| **RN-10** | Estados do pedido: `open` (aberto) -> `sent` (enviado) -> `partially-received` (recebido em parte) -> `received` (recebido), e `partially-received` -> `closed` (encerrado, `RN-14`). O cancelamento (`cancelled`) só é aceito em `open` ou `sent`, isto é, antes do primeiro recebimento. `received`, `cancelled` e `closed` são finais. |
| **RN-11** | No recebimento, cada exemplar é identificado pelo código de barras lido no balcão, único em todo o acervo físico (ADR-0006). Pedido aberto (ainda não enviado), cancelado ou encerrado não recebe exemplar, e a quantidade recebida de um item nunca passa da encomendada: o recebimento que passaria é recusado inteiro (invariante do agregado `PurchaseOrder`). Num pedido `received` nada falta, então qualquer exemplar a mais é recusado por essa invariante. |
| **RN-12** | Os exemplares recebidos são registrados na Circulação depois do `COMMIT` da Aquisição, pelo evento `CopiesReceived` v1, numa transação da Circulação; o registro é idempotente pelo código de barras. |
| **RN-13** | Todo exemplar novo, recebido de um pedido ou cadastrado à mão (spec 003 `[5.1]`), de obra com fila de reserva vai para a reserva `waiting` mais antiga (FIFO): nasce `reserved`, a reserva passa a `ready` com a janela de 3 dias para retirada, e o aluno é avisado por e-mail idempotente, como na devolução (`RN-07`, `RN-08`). |
| **RN-14** | Pedido recebido em parte que o fornecedor não vai completar pode ser encerrado pela bibliotecária: passa a `closed`, os exemplares que já chegaram ficam como estão (na Aquisição e na Circulação) e o saldo de cada item passa a ser não entregue. Nada é estornado. |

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
  partially_received --> closed : encerrar [saldo não entregue]
  received --> [*]
  cancelled --> [*]
  closed --> [*]
```

> No código (ADR-0030), `PurchaseOrderStatus` é `"open" | "sent" | "partially-received" | "received" | "cancelled" | "closed"`; o Mermaid não aceita hífen no nome do estado. Na Circulação, a máquina do `Copy` ganha a entrada `[*] --> reserved` para todo exemplar novo de obra com fila, e `available -> reserved` continua proibida ([ADR-0032](../../docs/adr/0032-exemplar-novo-atende-a-fila-de-reserva.md)).

- Auditoria: `purchase_order.opened`, `purchase_order.sent`, `purchase_order.cancelled`, `purchase_order.closed`, `purchase_order.copies_received`; `copy.registered` com `assignedHoldId` (e `source: "acquisition"` no recebimento); `notice.sent`; `authz.denied`. Telemetria com `purchaseOrder.id` e `receipt.id`, sem nome do fornecedor nem e-mail do aluno.

## Critérios de sucesso *(obrigatório)*

- **CS-001**: Todos os critérios `[1.1]` a `[9.2]` verificados por testes automatizados, um teste por critério com o número no nome, e mutação ≥ 80% no domínio e nas fatias de `acquisitions` e nas partes alteradas de `circulation` e `notices`.
- **CS-002**: "Nunca recebe mais do que encomendou" provado no agregado, no `CHECK` do banco e sob concorrência real no PGlite (`[3.3]`, `[3.6]`).
- **CS-003**: Um exemplar novo (recebido ou cadastrado) de obra com fila gera exatamente 1 e-mail para o primeiro da fila, também com o evento reentregue (`[4.4]`, `[5.2]`, `[5.3]`, `[9.1]`).
- **CS-004**: `deps:check` aceita a Aquisição importando só `catalog/public` e `circulation/public`, e a role `mod_acquisitions` recebe `permission denied` em `circulation.copies` e `catalog.works`.

## Fora do escopo

- Catalogar obra nova a partir do pedido: a obra entra antes, pelo Acervo (spec 002).
- Cadastro de fornecedores, orçamento, nota fiscal, pagamento ao fornecedor, exemplar avariado, devolução ao fornecedor e estorno do saldo de pedido encerrado.
- Tela da Aquisição para o aluno (ele só é avisado quando o exemplar novo atende a reserva dele). Modo separado (`/internal/v1/*`) para a Aquisição e a `CirculationFacade`, e outbox persistente entre os contextos (plano, seção 4).
