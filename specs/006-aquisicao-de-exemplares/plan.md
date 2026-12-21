# Plano de Implementação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Spec**: [spec.md](spec.md)
**Status**: Proposto (executa só depois da aprovação da spec pelo autor)

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/acquisitions.yaml` (+ `openapi.yaml`, `components/schemas.yaml`, dois `type` em `components/problems.yaml` e em `Conflict` de `components/common.yaml`), `contracts/db/migrations/0007_acquisitions.sql`, esquemas Zod e eventos `CopiesReceivedEventV1` e `NewCopyReservedEventV1` em `packages/contract`. Não mudam: `CopyReturnedEventV1`, as migrations `0001`–`0006` (regra 3 do `AGENTS.md`) e `contracts/internal/facades.yaml`.
- **ADRs aplicadas**: ADR-0006, 0009, 0010, 0013, 0014, 0015, 0016, 0017, 0018, 0020, 0021, 0024, 0025, 0028 e 0030. **Novas**: [ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md) (os dois eventos) e [ADR-0032](../../docs/adr/0032-exemplar-recebido-atende-a-fila-de-reserva.md) (exemplar recebido nasce `reserved`).
- **Constituição**: I (contrato antes do código), II (a Aquisição só importa `catalog/public` e `circulation/public`), III (uma transação por contexto, efeito no outro depois do `COMMIT`, idempotente), IV (só `librarian`), V (um teste por critério, mutação ≥ 80%), VII (auditoria na mesma transação), VIII (migration nova).

## 2. Estrutura no monorepo e fronteiras

### 2.1 Módulo novo `acquisitions`

```text
packages/modules/acquisitions/
├─ package.json            exports ./public e ./module
├─ public/index.ts         AcquisitionsDeps (só para a composição)
├─ domain/                 money.ts · value-objects.ts (SupplierName, Barcode) · purchase-order.ts
│                          events.ts (CopiesReceived) · ports.ts (PurchaseOrderRepository, ClockPort)
├─ infrastructure/         acquisitions-scope.ts · system-clock.ts · kysely- e in-memory-purchase-order-repository.ts
├─ slices/                 shared.ts · open-, send-, cancel-purchase-order/ · receive-copies/
│                          list-purchase-orders/ · get-purchase-order/
└─ module.ts               registerAcquisitionsModule(app, mediator, deps)
```

Testes ao lado: `domain/acquisitions-domain.test.ts`, `slices/acquisitions-slices.test.ts`, `infrastructure/acquisitions.integration.test.ts`.

### 2.2 O agregado `PurchaseOrder`

- `PurchaseOrder.open({ supplierName, items }, now)`: ao menos 1 item; nasce `open`, `version = 1`. `PurchaseItem`: `quantity` ≥ 1, `unitPrice: Money` ≥ 1 centavo, `receivedQuantity` de 0 a `quantity`, `remaining` e `total` calculados.
- `send` e `cancel(expectedVersion, now)`: `version`, depois o estado (`open -> sent`; cancelar só de `open` ou `sent`).
- `receive(expectedVersion, lines, now)` devolve `{ order, receipt, event }`. Ordem das conferências: `version` -> estado (`open` e `cancelled` recusados) -> `itemId` do pedido -> por item, `received + lidos <= quantity` (senão `receipt-exceeds-order`, lote inteiro) -> estado derivado (`partially-received` ou `received`).
- Totais com `Money.plus` e `Money.times`, nunca ponto flutuante. Erros com `ProblemError` de `@biblioteca/core`.

### 2.3 Fatias e rotas

**Nenhuma fachada de outro módulo é chamada dentro da transação**: toda chamada à `CatalogFacade` ou à `CirculationFacade` fica no `prepare` ou no `afterCommit`. A fachada abre a própria unidade de trabalho; no PGlite (pool de uma conexão) a segunda transação esperaria a primeira para sempre, e no `pg` ocuparia uma segunda conexão. O molde é o `list-copies` da Circulação.

| Fatia | Rota | `prepare` | Transação `mod_acquisitions` | Auditoria |
|---|---|---|---|---|
| `open-purchase-order` | `POST /api/v1/acquisitions/purchase-orders` | `CatalogFacade.getWorksByIds` (`404` se faltar obra) | `open` + `insert` | `purchase_order.opened` |
| `send-purchase-order` | `POST .../{orderId}/send` | — | `send` + `save` | `purchase_order.sent` |
| `receive-copies` | `POST .../{orderId}/receipts` | normaliza códigos; `CirculationFacade.findRegisteredBarcodes` (`409`) | `findReceivedBarcodes` (`409`), `receive` + `save`; `afterCommit` publica `CopiesReceived` v1 | `purchase_order.copies_received` |
| `cancel-purchase-order` | `POST .../{orderId}/cancel` | — | `cancel` + `save` | `purchase_order.cancelled` |
| `list-purchase-orders` | `GET /api/v1/acquisitions/purchase-orders` | `read(ACQUISITIONS_SCOPE, …)` da página e depois `CatalogFacade.getWorksByIds` | só mapeia para DTO (`readOnly`) | — |
| `get-purchase-order` | `GET .../{orderId}` | `read(ACQUISITIONS_SCOPE, …)` do pedido com itens e recebimentos e depois os títulos | só mapeia para DTO (`readOnly`) | — |

Todas com `allowedRoles: ["librarian"]`; as escritas recebem `version` no corpo. O `afterCommit` roda depois do `COMMIT` e antes da resposta; uma falha nele não desfaz o recebimento (`onAfterCommitError`).

### 2.4 Mudanças na Circulação e nos Avisos

- `circulation/domain/copy.ts`: fábrica `Copy.registerReserved` (ADR-0032). Porta e repositórios: `findCopiesByBarcodes`.
- `circulation/slices/register-received-copies/handler.ts` (sem rota): `prepare` lê os títulos pela `CatalogFacade`; a transação percorre os exemplares na ordem do evento (código existente -> ignora; senão `findNextWaitingHoldFifo` -> `registerReserved` + `Hold.assignCopy`, ou `Copy.register`), audita `copy.registered` e agenda um `NewCopyReserved` v1 por reserva atendida. `buildNewCopyReservedEventV1` em `slices/shared.ts`.
- `circulation/public/index.ts`: `CirculationFacade { handleCopiesReceived, findRegisteredBarcodes }` e `createInProcessCirculationFacade(mediator, db, deps)`; `findRegisteredBarcodes` é leitura `readOnly` em `mod_circulation`, como a `CatalogFacade` em processo.
- `notices`: `buildNewCopyReservedNotice` em `domain/notice.ts`, fatia `dispatch-new-copy-notice` e `NoticesFacade.handleNewCopyReserved`; `notices.dispatches` não muda. Os falsos de `NoticesFacade` nos testes ganham o método novo.

### 2.5 Banco: schema `acquisitions` e role `mod_acquisitions`

| Tabela | Colunas | Restrições |
|---|---|---|
| `purchase_orders` | `id`, `supplier_name`, `status`, `version`, `created_at`, `sent_at`, `cancelled_at`, `updated_at` | `CHECK` do `status` e de `char_length(supplier_name)` 1..200; índice `(status, id DESC)` |
| `purchase_items` | `id`, `purchase_order_id` (FK), `work_id` (sem FK), `quantity`, `unit_price_cents`, `received_quantity` | `quantity >= 1`, `unit_price_cents >= 1`, `received_quantity BETWEEN 0 AND quantity` |
| `receipts` | `id`, `purchase_order_id` (FK), `received_at` | só acréscimo |
| `received_copies` | `id`, `receipt_id` (FK), `purchase_item_id` (FK), `barcode` | `UNIQUE (barcode)`; só acréscimo |

A `0007` cria a role (`DO $$` idempotente, como a `0001`), faz `GRANT mod_acquisitions TO app`, dá `USAGE` nos schemas `acquisitions` e `audit`, `INSERT` em `audit.events`, `SELECT, INSERT, UPDATE` em pedidos e itens e só `SELECT, INSERT` em recebimentos. `contracts/db/README.md` ganha a migration e a role.

### 2.6 Contrato, composição e tela

- `packages/contract`: os dois códigos de problema (e o `PROBLEM_CATALOG` de `packages/core/src/http/problems.ts`), `PurchaseOrderStatusSchema`, requisições `.strict()` (`items` e `copies` com 1 a 100 elementos, códigos sem repetição), DTOs de pedido, item, recebimento e página, os dois eventos.
- `apps/api-node/src/composition.ts`: `acquisitions` em `AVAILABLE_MODULES`; com ele ativo, a partida exige `catalog` e `circulation` no mesmo processo e monta a `CirculationFacade` em processo.
- `apps/web-react`: `AcquisitionsPage.tsx` em `/aquisicoes` (`RequireLibrarian`), item `nav.acquisitions`, hooks, chaves `pt-BR` e MSW. Preço digitado em reais e enviado em centavos; leitor de código com o campo em foco e contagem do que falta por item.

## 3. Estratégia de testes (Pirâmide + Mutação)

Um teste por critério, com o número no nome; nos testes de ponta a ponta e da tela, o prefixo `[spec 006 [n.n]]`.

- **Domínio puro** (`acquisitions-domain.test.ts`, `circulation-domain.test.ts`): limites `0`/`1` de quantidade e preço, estados de `send`, `cancel` e `receive`, falta 1 contra um a mais, `Copy.registerReserved` e a proibição de `available -> reserved` (`[1.1]`–`[1.3]`, `[2.2]`, `[3.2]`–`[3.4]`, `[6.1]`–`[6.3]`).
- **Fatias em memória**, com `CatalogFacade`, `CirculationFacade` e `NoticesFacade` falsas e relógio fixo: `[1.1]`–`[7.2]`, inclusive as falhas injetadas de `[3.7]` e `[4.6]`.
- **Integração PGlite**: `CHECK`s e `UNIQUE` da `0007`, concorrência `[3.6]`, rollback e reentrega `[4.6]`, entrega concorrente do aviso, `permission denied` da role (CS-004).
- **API E2E e React**: `[1.5]` nas seis rotas, `[5.3]` de ponta a ponta, `[7.3]` com MSW.
- **Mutação** (Stryker ≥ 80%; o `stryker.config.mjs` já cobre `modules/*/domain` e `slices/**/handler.ts`): os limites `<=` da invariante e `>= 1` de quantidade e preço morrem em `[1.2]`, `[3.2]` e `[3.3]`; a ordem FIFO e a idempotência, em `[4.3]` e `[4.4]`.

## 4. Decisões e riscos

Tomadas ao especificar, dentro do domínio aprovado (as questões que ficam com o autor estão na spec):

- **Aviso por evento próprio** `NewCopyReserved` v1, não o `CopyReturned` v1, porque nada foi devolvido; mesma chave `res-<holdId>` (ADR-0031).
- **Exemplar recebido com fila nasce `reserved`** por `Copy.registerReserved`, na mesma transação que promove o `Hold`, um `Hold` por exemplar na ordem do evento (ADR-0032).
- **Código conferido antes de gravar**: `findRegisteredBarcodes` no `prepare` e `UNIQUE (barcode)` em `received_copies` (ADR-0031).
- **Fornecedor** é só o nome no pedido (`supplierName`, 1 a 200 caracteres); não há cadastro de fornecedores (CNPJ, contato).
- **`PurchaseItem`** mantém o nome do glossário e aponta a obra pelo `workId`; o fornecedor sobe para o pedido.
- **Mesma obra em dois itens do mesmo pedido** é aceita: cada item é independente e o recebimento aponta o `itemId`.
- **Itens não se editam**: o pedido nasce completo; para mudar, cancela-se e abre-se outro.
- **Recebimento parcial por item** (`receivedQuantity`), estado derivado dos itens; cada confirmação é um `Receipt`, tudo ou nada.
- **Dinheiro** em centavos com `Money` próprio da Aquisição; totais calculados, não gravados; preço mínimo 1 centavo (preço zero seria doação, fora do domínio).
- **Sem teto de negócio** para quantidade e preço: o limite é o `integer` do PostgreSQL, e o `Money` recusa total fora de `Number.MAX_SAFE_INTEGER`.
- **`version` no corpo também no recebimento** (ADR-0021), com o `CHECK` do banco como segunda barreira.
- **Pedido `received` + novo exemplar -> `receipt-exceeds-order`**: nada falta, então a invariante recusa; `open` e `cancelled` -> `invalid-order-state`.
- **Obra fora do Acervo e `itemId` de outro pedido -> `404 not-found`**, como o `workId` inexistente da spec 003 `[5.1]`.
- **Lotes de 1 a 100** em `items` e `copies`, a convenção do `BatchWorksRequest`.
- **Domínio da Aquisição sem `@biblioteca/contract`**, com escopo do banco e relógio do sistema em `infrastructure/` e o evento registrado pelo agregado: o módulo novo evita as ressalvas "parcial" do quadro 07.
- **Sem outbox**: se o processo cair entre o `COMMIT` do recebimento e o registro na Circulação, o exemplar fica só na Aquisição. O risco é o que a ADR-0024 já aceitou; o contorno é o `register-copy` manual, e a reentrega o ignora.
- **Os dois eventos de reserva pronta convivem**: a devolução e a baixa de reserva seguem com `CopyReturned` v1; unificar num `HoldReady` v1 mexeria nas specs 003 e 004 e fica fora desta entrega.
- Qualquer mudança de critério durante a implementação volta primeiro para a spec, com registro aqui (regra 1 do `AGENTS.md`).
