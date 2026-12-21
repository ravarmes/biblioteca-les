# Plano de Implementação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Spec**: [spec.md](spec.md)
**Status**: Proposto (executa só depois da aprovação da spec pelo autor)

## 1. Resumo técnico e aderência à Constituição

- **Contratos novos**: `contracts/openapi/paths/acquisitions.yaml` (+ tag e rotas em `openapi.yaml`, esquemas em `components/schemas.yaml`, dois `type` novos em `components/problems.yaml` e na descrição de `Conflict` em `components/common.yaml`), `contracts/db/migrations/0007_acquisitions.sql`, esquemas Zod e eventos `CopiesReceivedEventV1` e `NewCopyReservedEventV1` em `packages/contract`.
- **Contratos que não mudam**: `CopyReturnedEventV1`, `contracts/db/migrations/0001`–`0006` (imutáveis, regra 3 do `AGENTS.md`), `contracts/internal/facades.yaml` (as fachadas novas rodam só em processo).
- **ADRs aplicadas**: ADR-0006 (`Barcode` único em todo o acervo físico), ADR-0009 (fachadas em `public/`), ADR-0010 (só `librarian`), ADR-0013 (auditoria atômica e `afterCommit`), ADR-0014 (contrato primeiro, `.strict()`, RFC 9457), ADR-0015 (fatias verticais híbridas), ADR-0016 e ADR-0017 (schema e role por módulo, sem FK entre schemas), ADR-0018 (migration nova numerada), ADR-0020 (cursor, `limit` 1..100), ADR-0021 (`version` no corpo e `409`), ADR-0024 (evento pós-commit e `res-<holdId>`), ADR-0025 (objetos de valor, agregado e máquina de estados), ADR-0028 (um teste por critério e mutação ≥ 80%), ADR-0030 (código em inglês, texto em `pt-BR`).
- **ADRs novas**: [ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md) (eventos `CopiesReceived` v1 e `NewCopyReserved` v1) e [ADR-0032](../../docs/adr/0032-exemplar-recebido-atende-a-fila-de-reserva.md) (exemplar recebido nasce `reserved` para o primeiro da fila).
- **Princípios da constituição em jogo**: I (contrato antes do código, fases 1 e 2 das tarefas), II (a Aquisição só importa `catalog/public` e `circulation/public`; schema e role próprios), III (uma transação por contexto, efeito no outro contexto depois do `COMMIT`, idempotente), IV (só `librarian`; `mod_acquisitions` sem acesso a outros schemas), V (um teste por critério, mutação ≥ 80%), VII (auditoria na mesma transação), VIII (migration `0007` nova).

## 2. Estrutura no monorepo e fronteiras

### 2.1 Módulo novo `acquisitions`

```text
packages/modules/acquisitions/
├─ package.json                         exports: ./public, ./module · deps: contract, core, module-catalog, module-circulation, kysely
├─ public/
│  └─ index.ts                          AcquisitionsDeps (tipo para a composição); nenhum módulo consome a Aquisição
├─ domain/
│  ├─ money.ts                          Money em centavos inteiros (ofCents, plus, times), próprio da Aquisição
│  ├─ value-objects.ts                  SupplierName (1..200, trim) e Barcode (regra da ADR-0006, cópia própria do contexto)
│  ├─ purchase-order.ts                 Agregado PurchaseOrder (+ PurchaseItem, Receipt): open, send, cancel, receive; estados e invariante
│  ├─ events.ts                         Evento de domínio CopiesReceived (tipos do próprio domínio)
│  ├─ ports.ts                          PurchaseOrderRepository (um por agregado) e ClockPort
│  └─ acquisitions-domain.test.ts       Testes puros: estados, limites de quantidade e preço, invariante de recebimento
├─ infrastructure/
│  ├─ acquisitions-scope.ts             ACQUISITIONS_SCOPE { role: mod_acquisitions, searchPath: acquisitions }
│  ├─ system-clock.ts                   SystemClock e FixedClock (fora do domínio)
│  ├─ kysely-purchase-order-repository.ts  Grava o agregado inteiro com WHERE version; mapeia UNIQUE e CHECK para 409
│  ├─ in-memory-purchase-order-repository.ts
│  └─ acquisitions.integration.test.ts  PGlite: migration 0007, CHECK, UNIQUE, concorrência, isolamento da role
├─ slices/
│  ├─ shared.ts                         AcquisitionsDeps, mapeadores para DTO, toCopiesReceivedEventV1
│  ├─ open-purchase-order/              endpoint.ts + handler.ts
│  ├─ send-purchase-order/
│  ├─ receive-copies/
│  ├─ cancel-purchase-order/
│  ├─ list-purchase-orders/
│  ├─ get-purchase-order/
│  └─ acquisitions-slices.test.ts       Um teste por critério [1.1]..[3.7], [6.1]..[7.2]
└─ module.ts                            registerAcquisitionsModule(app, mediator, deps)
```

O módulo novo evita, de saída, as ressalvas que o quadro 07 da arquitetura aponta na Circulação:

- o `domain/` não importa `@biblioteca/contract`: `PurchaseOrderStatus` e o evento `CopiesReceived` são tipos do domínio, e a tradução para DTO e para o evento publicado fica em `slices/shared.ts`;
- o escopo do banco (`ACQUISITIONS_SCOPE`) e o relógio do sistema ficam em `infrastructure/`; o domínio só conhece a porta `ClockPort`;
- o agregado registra o evento no momento em que muda (`receive` devolve `{ order, receipt, event }`), e a fatia o publica depois do `COMMIT`;
- o repositório grava e devolve o agregado inteiro (`save(order, expectedVersion)`), como o `saveStudent` da Circulação.

### 2.2 O agregado `PurchaseOrder`

| Elemento | Regra | Critérios |
|---|---|---|
| `PurchaseOrder.open({ supplierName, items }, now)` | ao menos 1 item; nasce `open`, `version = 1` | `[1.1]`, `[1.3]` |
| `PurchaseItem` | `quantity` inteiro ≥ 1; `unitPrice: Money` ≥ 1 centavo; `receivedQuantity` de 0 a `quantity`; `remaining = quantity - receivedQuantity`; `total = unitPrice × quantity` | `[1.1]`, `[1.2]` |
| `send(expectedVersion, now)` | `version`, depois `open -> sent` | `[2.1]`–`[2.3]` |
| `cancel(expectedVersion, now)` | `version`, depois só de `open` ou `sent` | `[6.1]`–`[6.3]` |
| `receive(expectedVersion, lines, now)` | ordem das conferências: `version` -> estado (`open` e `cancelled` recusados) -> `itemId` do pedido -> por item, `received + lidos <= quantity` (senão `receipt-exceeds-order`, lote inteiro) -> estado derivado (`partially-received` ou `received`) | `[3.1]`–`[3.4]` |
| Totais | `Money.plus` e `Money.times`, nunca ponto flutuante; recusa resultado fora de `Number.MAX_SAFE_INTEGER` | `[1.1]` |

Erros do domínio usam `ProblemError` de `@biblioteca/core`, como os outros módulos: `invalid-order-state`, `receipt-exceeds-order`, `version-conflict`, `not-found` (item fora do pedido) e `validation-error`.

### 2.3 Fatias e rotas

| Fatia (`slices/`) | Rota | `prepare` (fora da transação) | Transação `mod_acquisitions` | Auditoria |
|---|---|---|---|---|
| `open-purchase-order` | `POST /api/v1/acquisitions/purchase-orders` | `CatalogFacade.getWorksByIds` (todas as obras existem, senão `404`) | `PurchaseOrder.open` + `insert` | `purchase_order.opened` |
| `send-purchase-order` | `POST .../{orderId}/send` | — | `send` + `save` | `purchase_order.sent` |
| `receive-copies` | `POST .../{orderId}/receipts` | normaliza códigos; `CirculationFacade.findRegisteredBarcodes` (`409 barcode-taken`) | `findReceivedBarcodes` (`409`), `receive` + `save`; `afterCommit` publica `CopiesReceived` v1 | `purchase_order.copies_received` |
| `cancel-purchase-order` | `POST .../{orderId}/cancel` | — | `cancel` + `save` | `purchase_order.cancelled` |
| `list-purchase-orders` | `GET /api/v1/acquisitions/purchase-orders` | — | leitura (`readOnly`), cursor `id DESC`; títulos por `CatalogFacade.getWorksByIds` depois da leitura | — |
| `get-purchase-order` | `GET .../{orderId}` | — | leitura com itens e recebimentos; títulos pela `CatalogFacade` | — |

Todas com `allowedRoles: ["librarian"]`. As escritas recebem `version` no corpo (`VersionInputSchema` em `send` e `cancel`; `{ version, copies }` no recebimento).

### 2.4 Mudanças na Circulação e nos Avisos

```text
packages/modules/circulation/
├─ domain/copy.ts                        + Copy.registerReserved (entrada [*] -> reserved, ADR-0032)
├─ domain/ports.ts                       + findCopiesByBarcodes no repositório
├─ infrastructure/kysely-circulation-repo.ts e in-memory-circulation-repo.ts   + findCopiesByBarcodes
├─ slices/register-received-copies/handler.ts   caso de uso sem rota HTTP: chamado pela fachada (História 4)
├─ slices/shared.ts                      + buildNewCopyReservedEventV1
└─ public/index.ts                       + CirculationFacade { handleCopiesReceived, findRegisteredBarcodes }
                                           e createInProcessCirculationFacade(mediator, db, deps)

packages/modules/notices/
├─ domain/notice.ts                      + buildNewCopyReservedNotice (texto do exemplar novo, mesma chave res-<holdId>)
├─ slices/dispatch-new-copy-notice/handler.ts   consome NewCopyReserved v1 (História 5)
└─ public/index.ts                       + NoticesFacade.handleNewCopyReserved
```

- `register-received-copies`: `scope` `mod_circulation`, sem `allowedRoles` (chamado pelo sistema, como o `dispatch-notice`); o `prepare` lê os títulos pela `CatalogFacade.getWorksByIds`; a transação percorre os exemplares na ordem do evento (código existente -> ignora; senão `findNextWaitingHoldFifo` -> `Copy.registerReserved` + `Hold.assignCopy` ou `Copy.register`), audita `copy.registered` com `source: "acquisition"` e agenda um `NewCopyReserved` v1 por reserva atendida. Devolve `{ registered: [{ copyId, barcode, status, assignedHoldId }], skippedBarcodes }`.
- `findRegisteredBarcodes` é leitura `readOnly` em `mod_circulation`, no molde da `CatalogFacade` em processo.
- Os falsos de `NoticesFacade` nos testes da Circulação e da composição ganham `handleNewCopyReserved`.
- `notices.dispatches` não muda: as colunas do aviso de devolução servem ao aviso do exemplar novo.

### 2.5 Banco: schema `acquisitions` e role `mod_acquisitions`

`contracts/db/migrations/0007_acquisitions.sql` (a `0001` é imutável, então a role e o schema nascem aqui):

| Tabela | Colunas principais | Restrições |
|---|---|---|
| `acquisitions.purchase_orders` | `id`, `supplier_name`, `status`, `version`, `created_at`, `sent_at`, `cancelled_at`, `updated_at` | `CHECK` no `status` (5 valores) e em `char_length(supplier_name)` 1..200; índice `(status, id DESC)` |
| `acquisitions.purchase_items` | `id`, `purchase_order_id` (FK no mesmo schema), `work_id` (sem FK), `quantity`, `unit_price_cents`, `received_quantity` | `CHECK (quantity >= 1)`, `CHECK (unit_price_cents >= 1)`, `CHECK (received_quantity BETWEEN 0 AND quantity)` |
| `acquisitions.receipts` | `id`, `purchase_order_id` (FK), `received_at` | só acréscimo |
| `acquisitions.received_copies` | `id`, `receipt_id` (FK), `purchase_item_id` (FK), `barcode` | `UNIQUE (barcode)`; só acréscimo |

- Role: `CREATE ROLE mod_acquisitions NOLOGIN` (no mesmo bloco `DO $$` idempotente da `0001`), `GRANT mod_acquisitions TO app`, `GRANT USAGE ON SCHEMA acquisitions` e `ON SCHEMA audit`, `GRANT INSERT ON audit.events`.
- Privilégios: `SELECT, INSERT, UPDATE` em `purchase_orders` e `purchase_items`; `SELECT, INSERT` em `receipts` e `received_copies` (o recebimento não se apaga nem se altera).
- `work_id` guarda só o UUID da obra, sem FK para `catalog.works`; a Aquisição nunca lê `circulation.*` (ADR-0016, ADR-0017).
- `contracts/db/README.md` ganha a migration e a linha `mod_acquisitions` na tabela de roles.

### 2.6 Contrato em `packages/contract`

- `PROBLEM_CODES` + `invalid-order-state` e `receipt-exceeds-order`; `PROBLEM_CATALOG` em `packages/core/src/http/problems.ts` com `409` e títulos "Estado do pedido não permite a operação" e "Recebimento passa do que foi encomendado".
- `PurchaseOrderStatusSchema`, `OpenPurchaseOrderRequestSchema` (`supplierName` trim 1..200, `items` 1..100), `ReceiveCopiesRequestSchema` (`version`, `copies` 1..100 com `BarcodeSchema` e códigos sem repetição), `ListPurchaseOrdersQuerySchema` (`status?`, `limit`, `cursor`), `PurchaseOrderIdParamsSchema`.
- DTOs: `PurchaseItemDto` (`workTitle`, `quantity`, `receivedQuantity`, `remainingQuantity`, `unitPriceCents`, `totalCents`), `PurchaseOrderDto`, `PurchaseOrderDetailDto` (+ `receipts`), `ReceiptDto`, `ReceiveCopiesResultDto`, `PurchaseOrderPageDto`, `RegisterReceivedCopiesResultDto`.
- Eventos `CopiesReceivedEventV1Schema` e `NewCopyReservedEventV1Schema` (`.strict()`, `schemaVersion: z.literal(1)`), com os campos da ADR-0031.

### 2.7 Composição e tela

- `apps/api-node/src/composition.ts`: `AVAILABLE_MODULES` ganha `acquisitions`; com ele ativo, a composição exige `catalog` e `circulation` no mesmo processo (erro de partida, como o modo em processo do Acervo exige hoje), monta a `CirculationFacade` em processo e chama `registerAcquisitionsModule`.
- `apps/web-react`: página `AcquisitionsPage.tsx` na rota `/aquisicoes` (dentro de `RequireLibrarian`), item `nav.acquisitions` ("Aquisições") só para a bibliotecária, hooks em `api/queries.ts`, chaves em `i18n/pt-BR.json`, manipuladores MSW em `mocks/handlers.ts`. O preço é digitado em reais (`89,90`) e enviado em centavos inteiros; a exibição reaproveita o formatador de `components/ui.tsx`. No recebimento, o campo do código fica em foco para o leitor, cada leitura entra numa lista com contagem do que falta por item, e a tela não deixa ler além do que falta (o servidor continua sendo a autoridade).

### 2.8 Sequência do recebimento ao aviso

```mermaid
sequenceDiagram
  actor B as Bibliotecária
  participant RC as receive-copies (Aquisição)
  participant CF as CirculationFacade
  participant RR as register-received-copies (Circulação)
  participant NF as NoticesFacade
  B->>RC: POST receipts com version e códigos
  RC->>CF: findRegisteredBarcodes (prepare)
  RC->>RC: PurchaseOrder.receive e COMMIT em mod_acquisitions
  RC->>CF: afterCommit handleCopiesReceived (CopiesReceived v1)
  CF->>RR: mediator.send com o evento validado
  RR->>RR: Copy.registerReserved e Hold.assignCopy e COMMIT em mod_circulation
  RR->>NF: afterCommit handleNewCopyReserved (NewCopyReserved v1)
  NF->>NF: res-holdId com ON CONFLICT DO NOTHING e um e-mail
  RC-->>B: 201 recebimento e pedido atualizado
```

O `afterCommit` roda antes de a resposta sair (o Mediador espera as ações pós-commit), mas uma falha nele não desfaz o recebimento: fica registrada pelo `onAfterCommitError`, como na devolução.

## 3. Estratégia de testes (Pirâmide + Mutação)

Um teste por critério, com o número no nome (`[3.3] recusa o lote inteiro quando passa um exemplar do que falta`); nos testes de ponta a ponta e da tela, o prefixo `[spec 006 [n.n]]`, como em `app.test.tsx`.

| Critério | Domínio puro | Fatia (em memória) | Integração PGlite | API E2E / React |
|---|---|---|---|---|
| `[1.1]` | totais com `Money` | abre e audita | `CHECK`s da `0007` | `201` + `Location` |
| `[1.2]`, `[1.3]` | `quantity` 0/1, preço 0/1, sem itens | — | `CHECK (quantity >= 1)` | `400` do `.strict()` |
| `[1.4]` | — | `CatalogFacade` falsa sem a obra | — | `404` |
| `[1.5]` | — | `forbidden` + `authz.denied` em cada fatia | — | `403` nas seis rotas (`it.each`) |
| `[2.1]`–`[2.3]` | `send` em cada estado | `version` defasada | dois `send` em paralelo | — |
| `[3.1]`, `[3.2]` | estado derivado (falta 1 / falta 0) | evento entregue à `CirculationFacade` falsa | — | caminho completo |
| `[3.3]`, `[3.4]` | `received + lidos <= quantity` (`<` contra `<=`), estados recusados | nada gravado, nada publicado | — | — |
| `[3.5]` | — | código na `CirculationFacade` falsa e em recebimento anterior | `UNIQUE (barcode)` | `400` de código repetido no corpo |
| `[3.6]` | — | — | `Promise.all` com a mesma `version`; `CHECK` como segunda barreira | — |
| `[3.7]` | — | falha injetada no repositório: `afterCommit` não roda | rollback real | — |
| `[4.1]`–`[4.3]` | `Copy.registerReserved`; transição `available -> reserved` continua proibida | FIFO com 1, 2 e 3 reservas; relógio fixo para `expiresAt` | — | — |
| `[4.4]`–`[4.6]` | — | reentrega, `schemaVersion: 2`, falha no 2º exemplar | rollback e reentrega no PGlite | — |
| `[5.1]`, `[5.2]` | texto do aviso e chave `res-<holdId>` | `InMemoryEmailSender` com 1 envio | duas entregas concorrentes | — |
| `[5.3]` | — | — | — | recebimento -> aviso do aluno `A` -> nada para `B` |
| `[6.1]`–`[6.3]` | `cancel` em cada estado | `version` defasada | — | — |
| `[7.1]`, `[7.2]` | — | filtro, cursor e títulos do Acervo | paginação sem repetir | `400` de `limit` e `cursor` |
| `[7.3]` | — | — | — | tela com MSW: abrir, enviar, receber, recusas e `VersionConflict` |
| CS-004 | — | — | `permission denied` da role `mod_acquisitions` em `circulation.copies` e `catalog.works` | `deps:check` |

**Alvos de mutação (Stryker ≥ 80%, ADR-0028)**: o `stryker.config.mjs` já cobre `packages/modules/*/domain/**` e `slices/**/handler.ts`, então o módulo novo entra sem mudar a configuração. Os mutantes que os critérios precisam matar:

- limite da invariante: `<=` trocado por `<` em `received + lidos <= quantity` -> `[3.2]` (exatamente o que falta passa) e `[3.3]` (um a mais não passa);
- limites inferiores: `>= 1` trocado por `> 1` em quantidade e preço -> `[1.2]` (o valor `1` é aceito);
- estado derivado: `remaining === 0` em todos os itens -> `[3.1]` contra `[3.2]`;
- estados do cancelamento: remover `sent` ou aceitar `partially-received` -> `[6.1]`, `[6.2]`;
- FIFO e ordem do evento: inverter a ordem ou atribuir duas vezes a mesma reserva -> `[4.3]`;
- idempotência: remover o "código existente -> ignora" -> `[4.4]`.

## 4. Riscos e ambiguidades registrados

- **Entrega perdida entre os contextos** (ADR-0031, consequências): aceita neste projeto, com o `register-copy` manual como contorno; questão em aberto 5 da spec.
- **Recebimento em pedido `received`** responde `receipt-exceeds-order`, não `invalid-order-state`: nada falta, então a invariante recusa. A spec registra a escolha em `RN-11` e `[3.3]`.
- **Ordem das conferências no recebimento** (seção 2.2): a fatia deve seguir essa ordem para que cada critério dê o problema que a spec promete quando mais de uma regra falharia.
- Qualquer mudança de critério durante a implementação volta primeiro para a spec, com registro aqui (regra 1 do `AGENTS.md`).
