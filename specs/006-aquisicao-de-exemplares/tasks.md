# Tarefas: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

Nenhuma tarefa começa antes da aprovação da spec pelo autor. Cada fase fecha sozinha: termina com os portões verdes e pode ser revisada (`revisor-codigo`) antes da seguinte. Dentro de cada tarefa de código vale a ordem do TDD: primeiro o teste vermelho, com o número do critério no nome; depois o código mínimo que o deixa verde; por fim a refatoração com a suíte verde.

Ordem das fases: contrato e banco -> domínio -> fatias da Aquisição -> Avisos -> Circulação -> composição da API -> tela -> documentação. Os Avisos vêm antes do assinante da Circulação porque a Circulação chama a `NoticesFacade`: com o consumidor do `NewCopyReserved` v1 pronto, a fase da Circulação fecha com o `typecheck` verde, sem implementação provisória.

## Fase 1: Contrato e Banco (bloqueante, zona sensível)

Critérios de contrato: `[1.2]`, `[1.3]`, `[3.5]` (código repetido no corpo), `[4.5]`, CS-004.

- [ ] T001 Escrever `contracts/openapi/paths/acquisitions.yaml` com as sete rotas, a tag `acquisitions` e as rotas em `openapi.yaml`, os esquemas em `components/schemas.yaml`, os `type` `/problems/invalid-order-state` e `/problems/receipt-exceeds-order` em `components/problems.yaml` e na descrição de `Conflict` em `components/common.yaml`; em `paths/circulation.yaml`, a descrição do `201` do cadastro de exemplar passa a dizer `available` ou `reserved` (`[9.1]`).
- [ ] T002 Criar o esqueleto do pacote `packages/modules/acquisitions/` (`package.json` com `exports` `./public` e `./module`) e escrever, antes da migration, o teste PGlite em `infrastructure/acquisitions.integration.test.ts`: tabelas e `CHECK`s da seção 2.5 do plano, `UNIQUE (barcode)`, privilégios da role e `permission denied` de `mod_acquisitions` em `circulation.copies` e `catalog.works` (CS-004).
- [ ] T003 Escrever `contracts/db/migrations/0007_acquisitions.sql` (role `mod_acquisitions`, `GRANT` para `app`, schema, tabelas, índices, privilégios e `INSERT` em `audit.events`) até o T002 passar, acrescentar a migration e a role em `contracts/db/README.md` e atualizar `packages/core/src/db/migrator/migrator.integration.test.ts` (lista `0001`..`0007` e o nome do teste).
- [ ] T004 Escrever em `packages/contract/src/contracts.test.ts` os testes dos esquemas novos (quantidade e preço `0`/`1`, `supplierName` só com espaços, `items` e `copies` vazios ou com 101 elementos, código repetido no mesmo corpo, eventos com `schemaVersion: 2` ou campo extra) e implementar em `packages/contract/src/index.ts` os esquemas, DTOs, `PurchaseOrderStatusSchema`, `CopiesReceivedEventV1Schema`, `NewCopyReservedEventV1Schema` e os dois códigos de problema; acrescentar os títulos e o status `409` em `PROBLEM_CATALOG` (`packages/core/src/http/problems.ts`) com o teste de `core.test.ts`.
- [ ] T005 Declarar em `packages/modules/circulation/public/index.ts` só o tipo `CirculationFacade { handleCopiesReceived, findRegisteredBarcodes }`, o contrato entre os dois módulos; a implementação vem na Fase 5.
- [ ] T006 Checkpoint: `npm run contract:lint`, `npm run typecheck`, `npm run deps:check`, `npm test`, `npm run docs:check`.

## Fase 2: Domínio da Aquisição (TDD puro, sem banco)

Critérios (parte do domínio): `[1.1]`, `[1.2]`, `[1.3]`, `[2.1]`, `[2.2]`, `[3.1]`–`[3.4]`, `[6.1]`–`[6.3]`, `[8.1]`–`[8.3]`.

- [ ] T007 Escrever `domain/acquisitions-domain.test.ts` com um teste por critério e por limite: `Money` (centavos inteiros, soma, multiplicação, recusa de negativo e de decimal), `SupplierName` (espaços nas pontas, vazio, 200 e 201 caracteres), `Barcode` (normalização da ADR-0006), `PurchaseOrder.open` (quantidade e preço `0` recusados e `1` aceitos, totais `8990` + `13500` = `22490`), `send`, `cancel` e `close` em cada um dos seis estados, `close` mantendo `receivedQuantity` e o saldo, `receive` com falta 1 (passa), um a mais do que falta (recusa o lote inteiro), pedido `open`, `cancelled`, `closed` e `received`, `itemId` fora do pedido e `version` defasada.
- [ ] T008 Implementar `domain/money.ts`, `domain/value-objects.ts`, `domain/purchase-order.ts` (`PurchaseOrder`, `PurchaseItem`, `Receipt`, ordem das conferências da seção 2.2 do plano), `domain/events.ts` (`CopiesReceived`) e `domain/ports.ts` (`PurchaseOrderRepository`, `ClockPort`), sem importar `@biblioteca/contract`, `kysely` nem `hono`.
- [ ] T009 Checkpoint: `npm test` (domínio), `npm run deps:check`, `npm run typecheck` e `npm run mutation` com nota ≥ 80% em `packages/modules/acquisitions/domain/`.

## Fase 3: Infraestrutura e Fatias da Aquisição

Critérios: `[1.1]`–`[1.5]`, `[2.1]`–`[2.3]`, `[3.1]`–`[3.7]`, `[6.1]`–`[6.3]`, `[7.1]`, `[7.2]`, `[8.1]`–`[8.3]`.

- [ ] T010 Escrever os testes PGlite do repositório (`save` com `WHERE version`, código repetido em dois recebimentos -> `barcode-taken`, `CHECK` violado -> `receipt-exceeds-order`, dois recebimentos em paralelo com a mesma `version` `[3.6]`, rollback com falha injetada `[3.7]`) e implementar `infrastructure/acquisitions-scope.ts`, `infrastructure/system-clock.ts`, `KyselyPurchaseOrderRepository` e `InMemoryPurchaseOrderRepository`.
- [ ] T011 Escrever em `slices/acquisitions-slices.test.ts` os testes de `[1.1]`–`[1.5]`, `[2.1]`–`[2.3]`, `[6.1]`–`[6.3]` e `[8.1]`–`[8.3]` (com `CatalogFacade` falsa e relógio fixo) e implementar `slices/shared.ts`, `open-purchase-order`, `send-purchase-order`, `cancel-purchase-order` e `close-purchase-order` (`endpoint.ts` + `handler.ts`).
- [ ] T012 Escrever os testes de `[3.1]`–`[3.7]` com uma `CirculationFacade` falsa (que registra os eventos recebidos e responde os códigos já registrados) e implementar `receive-copies`, com `findRegisteredBarcodes` no `prepare` (nenhuma fachada dentro da transação, plano §2.3), a tradução do evento de domínio para `CopiesReceivedEventV1` e a publicação no `afterCommit`.
- [ ] T013 Escrever os testes de `[7.1]` e `[7.2]` (filtro por `status`, cursor `id DESC` sem repetir, títulos vindos da `CatalogFacade`, `404`) e implementar `list-purchase-orders` e `get-purchase-order` lendo a página (ou o pedido) e os títulos no `prepare` e só mapeando no `handle`, como o `list-copies`, e `module.ts` (`registerAcquisitionsModule`).
- [ ] T014 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check` (a Aquisição importa só `catalog/public` e `circulation/public`) e `npm run mutation` com nota ≥ 80% nos `handler.ts` da Aquisição.

## Fase 4: Avisos — consumidor do `NewCopyReserved` v1

Critérios: `[5.1]`, `[5.2]`.

- [ ] T015 Escrever em `notices/domain/notice.test.ts` o teste do texto do aviso de exemplar novo (título, código, prazo, "exemplar novo" e nunca "devolvido") e da chave `res-<holdId>`, e implementar `buildNewCopyReservedNotice` em `domain/notice.ts`.
- [ ] T016 Escrever em `slices/notices-slices.test.ts` os testes de `[5.1]` e `[5.2]` (inclusive a reentrega com outro `eventId` e a mesma chave já usada por um aviso de devolução) e implementar `slices/dispatch-new-copy-notice/handler.ts` e `NoticesFacade.handleNewCopyReserved` em `public/index.ts`; atualizar os falsos de `NoticesFacade` nos testes da Circulação e da composição.
- [ ] T017 Acrescentar em `infrastructure/notices.integration.test.ts` duas entregas concorrentes do mesmo `NewCopyReserved` v1 (`Promise.all`) com um só e-mail.
- [ ] T018 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run mutation` (Avisos ≥ 80%) e os critérios da spec 004 continuam verdes.

## Fase 5: Circulação — assinante do `CopiesReceived` v1, cadastro manual e fila de reserva

Critérios: `[4.1]`–`[4.6]`, `[9.1]`, `[9.2]`.

- [ ] T019 Escrever em `circulation/domain/circulation-domain.test.ts` os testes de `Copy.registerReserved` (nasce `reserved`, `version = 1`) e o teste que mantém proibida a transição `available -> reserved`, e implementar a fábrica em `domain/copy.ts` (ADR-0032).
- [ ] T020 Acrescentar `findCopiesByBarcodes` à porta e aos dois repositórios da Circulação, com teste em memória e no PGlite.
- [ ] T021 Escrever em `slices/circulation-slices.test.ts` os testes de `[4.1]`–`[4.6]` (obra sem fila, fila com `A` e `B`, 1 reserva e 2 exemplares, 3 reservas e 2 exemplares, reentrega, `schemaVersion: 2`, falha no segundo exemplar e reentrega) e implementar o ajudante `registerNewCopy` e `buildNewCopyReservedEventV1` em `slices/shared.ts` e `slices/register-received-copies/handler.ts` (títulos pela `CatalogFacade` no `prepare`); acrescentar em `infrastructure/circulation.integration.test.ts` o rollback do evento inteiro e a reentrega no PGlite (`[4.6]`).
- [ ] T022 Implementar `createInProcessCirculationFacade(mediator, db, deps)` em `public/index.ts` (`handleCopiesReceived` valida o evento e chama o caso de uso; `findRegisteredBarcodes` é leitura `readOnly`), com teste da fachada.
- [ ] T023 Escrever os testes de `[9.1]` e `[9.2]` e trocar `Copy.register` por `registerNewCopy` em `slices/register-copy/handler.ts` (ADR-0032), auditando `assignedHoldId`; atualizar os testes do `register-copy` que fixam `available` ou o `changes` exato da auditoria, e acrescentar ao `[5.1]` da spec 003 só a nota que aponta o `[9.1]`, se ainda não estiver lá.
- [ ] T024 Checkpoint: `npm test` (inclusive os critérios da spec 003), `npm run typecheck`, `npm run deps:check` (a Circulação não importa a Aquisição) e `npm run mutation` (Circulação ≥ 80%).

## Fase 6: Composição da API e Ponta a Ponta

Critérios: `[1.5]`, `[5.3]`, `[9.1]` e a borda HTTP de `[1.2]`, `[3.5]`, `[7.1]`, `[7.2]`.

- [ ] T025 Escrever em `apps/api-node/src/api.e2e.test.ts` os testes `[spec 006 [1.5]]` (as sete rotas com aluno, `it.each`), `[spec 006 [5.3]]` (obra com um exemplar emprestado a `C`; recebimento -> reserva `ready` e 1 aviso para `A`, nada para `B`), `[spec 006 [9.1]]` (cadastro manual com fila -> `reserved` e 1 aviso) e os `400` de borda, e alterar `composition.ts`: `acquisitions` em `AVAILABLE_MODULES`, erro de partida se faltar `catalog` ou `circulation` no processo, montagem da `CirculationFacade` em processo e `registerAcquisitionsModule`.
- [ ] T026 Conferir que `split.accept.test.ts` continua verde e que `MODULES=catalog` não sobe a Aquisição.
- [ ] T027 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run build:api`.

## Fase 7: Tela React da Bibliotecária

Critérios: `[7.3]`, `[8.4]`.

- [ ] T028 Escrever os testes `[spec 006 [7.3]]` e `[spec 006 [8.4]]` com MSW (abrir pedido com obra do catálogo e preço em reais, enviar, receber lendo códigos com a contagem do que falta, recusas de recebimento acima do pedido, código repetido e estado inválido, `VersionConflict`, "Encerrar pedido" só em pedido recebido em parte e saldo "não entregue" depois, aluno sem o menu e com o aviso de área exclusiva) e implementar `pages/AcquisitionsPage.tsx`, a rota `/aquisicoes` em `router.tsx`, o item `nav.acquisitions` em `app-shell.tsx`, os hooks em `api/queries.ts`, as chaves em `i18n/pt-BR.json` e os manipuladores em `mocks/handlers.ts`.
- [ ] T029 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run build:web`.

## Fase 8: Documentação e Portões Finais

- [ ] T030 Atualizar `docs/dominio.md`: RN-09 a RN-13 na tabela de regras, Aquisições implementada em §3, a linguagem de `PurchaseOrder`, `PurchaseItem`, `Receipt` e fornecedor em §4, o mapa de contexto em §5 (Acervo -> Aquisição pela `CatalogFacade`; Aquisição -> Circulação por `CopiesReceived` v1; Circulação -> Avisos por `NewCopyReserved` v1), a entrada `[*] --> reserved` na máquina do `Copy` em §6 e a máquina do pedido.
- [ ] T031 Atualizar `docs/architecture.md`, `docs/architecture.html`, as páginas de `docs/architecture/` e os JSON de `docs/architecture/specs/` (sexto módulo, schema e role `mod_acquisitions`, as duas fachadas novas), a página `07-codigo-por-contexto.html` (Aquisição deixa de ser "só no desenho"), o `README.md` e o `AGENTS.md` (lista de módulos, regra 4 com `mod_acquisitions`, glossário). As ADRs aceitas, como a 0017, não se editam (ADR-0001): a tabela de schemas atualizada mora no `contracts/db/README.md` e na arquitetura.
- [ ] T032 Marcar a spec, o plano e estas tarefas como implementados, a spec 006 como "Implementada" em `specs/README.md`, e as ADR-0031 e ADR-0032 como "Aceita" no `docs/adr/README.md`.
- [ ] T033 Rodar e registrar a evidência dos portões da regra 8 do `AGENTS.md`: `npm run docs:check`, `npm run contract:lint`, `npm run typecheck`, `npm run deps:check`, `npm test`, `npm run mutation` (≥ 80% em domínio e fatias) e `npm run build`; depois a revisão independente pelo `revisor-codigo` (ADR-0029). Push só com o ok do autor.
