# Arquitetura — Biblioteca Universitária

> Visão de conjunto das decisões registradas em [`docs/adr/`](adr/README.md). Cada seção conecta o modelo de domínio da biblioteca às decisões técnicas de monólito modular, fatias verticais, fronteiras no PostgreSQL, contratos e testes.

> **Páginas interativas `docs/architecture/01` a `06`:** foram ajustadas à mão depois da spec 006 (módulo de Aquisição, sete schemas, migrações `0001..0007`, `CirculationFacade` em `public/`), porque o gerador Archify não estava disponível. O desenho do módulo de Aquisição nas páginas `02` e `05` é provisório (na `02`, fora da moldura `packages/modules`); regenere as seis páginas a partir de `docs/architecture/specs/*.json` quando o gerador estiver à mão. A página `07` e o portal `docs/architecture.html` são escritos à mão.

---

## 1. Propósito e escopo

Este projeto aplica a arquitetura e o fluxo SDD/TDD ao domínio da **biblioteca universitária** sobre uma única stack: **Node.js 22+ + TypeScript (Hono + Kysely)** no backend e **React 19 (Vite + Tailwind + TanStack)** no frontend ([ADR-0026](adr/0026-stack-nodejs-typescript-hono-e-ferramental.md), [ADR-0027](adr/0027-frontend-react-tanstack-shadcn-e-msw.md)).

---

## 2. Visão geral do sistema

```mermaid
flowchart LR
  user([Navegador]) -->|"HTTP / JSON + cookie lib_sid"| web[Front React<br/>apps/web-react]
  web -->|"/api/v1/*"| api[API Node Hono<br/>monólito modular]
  api -->|"fachada ACL"| sec[Secretaria Acadêmica<br/>sistema externo]
  api -->|"Conformista"| cal[Calendário Acadêmico<br/>dias letivos]
  api -->|"Kysely + UoW<br/>role por módulo"| pg[(PostgreSQL 18 / PGlite<br/>schemas isolados)]
  api -->|"Porta EmailSender<br/>após COMMIT"| mail[Serviço de E-mail<br/>SMTP / fake local]
```

- A API sobe como monólito único por padrão (`MODULES=*`) e permite ativar apenas um subconjunto de módulos (`MODULES=catalog` vs `MODULES=circulation,notices,config,audit`) com comunicação entre módulos trocada de **em processo** para **HTTP interno** (`/internal/v1/...`) via `CATALOG_ADAPTER=http` ([ADR-0009](adr/0009-monolito-modular-com-extracao-provada.md)).
- A Aquisição (`acquisitions`) fala com o Acervo e a Circulação pelas fachadas em processo (`CatalogFacade` e `CirculationFacade`): com ela ativa, a partida exige `catalog` e `circulation` no mesmo processo, e `MODULES=catalog` não a sobe ([ADR-0031](adr/0031-integracao-da-aquisicao-por-eventos.md)).
- Integrações externas ficam atrás de portas explícitas: `AcademicRegistryPort` (**ACL** da Secretaria) e `SchoolCalendarPort` (**Conformista** do Calendário) ([ADR-0023](adr/0023-integracoes-externas-acl-secretaria-e-conformista-calendario.md)).

---

## 3. Núcleo transversal e módulos

```mermaid
flowchart TB
  subgraph Core["Núcleo transversal (packages/core)"]
    TR[Rastreamento] --> AUZ[Autenticação e Autorização] --> PRP[Preparo] --> UOW[Unidade de Trabalho SQL] --> AUD[Auditoria atômica]
  end
  AUD --> CAT[Módulo Acervo<br/>catalog]
  AUD --> CIRC[Módulo Circulação<br/>circulation]
  AUD --> ACQ[Módulo Aquisição<br/>acquisitions]
  AUD --> NOT[Módulo Avisos<br/>notices]
  AUD --> CONF[Módulo Configuração<br/>config]
  AUD --> ADTR[Módulo Auditoria<br/>audit]
```

Dentro de cada módulo, **fatias verticais híbridas** ([ADR-0015](adr/0015-estrutura-do-modulo-fatias-verticais-hibridas.md)):

```text
packages/modules/<modulo>/
├─ public/           única porta para outros módulos (fachada, cliente HTTP, rotas internas, DTOs)
├─ domain/           VOs, agregados, invariantes, máquina de estados, serviços puros, portas, eventos
├─ infrastructure/   repositórios Kysely/SQL, InMemory* fakes, ACL e adaptadores externos
├─ slices/<caso>/    endpoint.ts · command.ts|query.ts · handler.ts · read.sql.ts · *.test.ts
├─ module.ts         registro das rotas HTTP do módulo
└─ package.json      "exports" expondo apenas ./public e ./module
```

- O núcleo não conhece nenhum módulo (`nucleo-nao-conhece-modulos`).
- Um módulo nunca importa `domain/`, `infrastructure/` ou `slices/` de outro módulo — apenas `public/` (`modulo-so-pelo-public`), garantido pelo `dependency-cruiser` e por `"exports"`.

---

## 4. Modelo de domínio (Circulação, Acervo, Aquisição, Avisos, Config)

```mermaid
classDiagram
  class Work {
    +id: UUIDv7
    +title: WorkTitle
    +authors: string[]
    +subject: string
    +isbn: Isbn?
    +version: number
  }
  class Copy {
    +id: UUIDv7
    +workId: UUIDv7
    +barcode: Barcode
    +status: available|on-loan|reserved|retired
    +version: number
  }
  class Student {
    +id: UUIDv7
    +registration: StudentRegistration
    +name: string
    +email: Email
    +openLoans: Loan[]
    +fines: Fine[]
    +version: number
  }
  class Loan {
    +id: UUIDv7
    +studentId: UUIDv7
    +copyId: UUIDv7
    +workId: UUIDv7
    +loanedAt: Date
    +dueDate: string
    +returnedAt: Date?
  }
  class Fine {
    +id: UUIDv7
    +studentId: UUIDv7
    +loanId: UUIDv7
    +dailyRate: Money
    +overdueDays: number
    +amount: Money
    +paidAt: Date?
  }
  class Hold {
    +id: UUIDv7
    +workId: UUIDv7
    +studentId: UUIDv7
    +status: waiting|ready|fulfilled|expired|cancelled
    +assignedCopyId: UUIDv7?
    +expiresAt: Date?
  }
  class NoticeDispatch {
    +id: UUIDv7
    +idempotencyKey: string
    +holdId: UUIDv7
    +studentId: UUIDv7
    +recipientEmail: string
    +subject: string
    +sentAt: Date
  }
  class PurchaseOrder {
    +id: UUIDv7
    +supplierName: SupplierName
    +status: open|sent|partially-received|received|cancelled|closed
    +items: PurchaseItem[]
    +receipts: Receipt[]
    +sentAt: Date?
    +cancelledAt: Date?
    +closedAt: Date?
    +version: number
  }
  class PurchaseItem {
    +id: UUIDv7
    +workId: UUIDv7
    +quantity: number
    +unitPrice: Money
    +receivedQuantity: number
  }
  class Receipt {
    +id: UUIDv7
    +receivedAt: Date
    +copies: ReceivedCopy[]
  }
  class FineRateConfig {
    +id: string
    +dailyRate: Money
    +version: number
  }
  Student "1" -- "*" Loan : possui
  Student "1" -- "*" Fine : acumula
  Work "1" .. "*" Copy : workId apenas
  Work "1" .. "*" Hold : workId apenas
  Copy "1" .. "*" Loan : copyId apenas
  PurchaseOrder "1" -- "1..*" PurchaseItem : possui
  PurchaseOrder "1" -- "*" Receipt : registra
  Work "1" .. "*" PurchaseItem : workId apenas
```

> Em `Aquisições`, "livro" é o `PurchaseItem` (a obra pedida, a quantidade e o preço unitário em centavos), contexto distinto de `Work` (`catalog`) e de `Copy` (`circulation`). O fornecedor é só o nome no pedido. O `PurchaseOrder` é o agregado que guarda a invariante "nunca recebe mais do que encomendou"; cada `Receipt` é uma conferência de código de barras, tudo ou nada.

---

## 5. Dados e fronteiras no PostgreSQL

| Schema | Role com privilégios | Tabelas principais | Regra de isolamento |
|---|---|---|---|
| `catalog` | `mod_catalog` | `works` | Busca no próprio banco (≤ 1 s) |
| `circulation` | `mod_circulation` | `students`, `copies`, `loans`, `fines`, `holds` | Referencia `work_id` apenas por UUID, sem FK entre schemas |
| `acquisitions` | `mod_acquisitions` | `purchase_orders`, `purchase_items`, `receipts`, `received_copies` | Referencia `work_id` apenas por UUID, sem FK entre schemas; `UNIQUE (barcode)` e `CHECK (received_quantity BETWEEN 0 AND quantity)`; `receipts` e `received_copies` só de acréscimo; `permission denied` em `circulation.*` e `catalog.*` |
| `notices` | `mod_notices` | `dispatches` | `idempotency_key` `UNIQUE` garante aviso único |
| `config` | `mod_config` | `fine_rates` | Padrão 100 centavos (R$ 1,00/dia); versão otimista |
| `audit` | INSERT para todos os módulos; SELECT apenas `audit_reader` | `events` | Somente acréscimo (append-only); sem `UPDATE`/`DELETE` |

Toda unidade de trabalho executa na abertura da transação:

```sql
SELECT set_config('search_path', $1, true), set_config('role', $2, true);
```

A role de login da aplicação (`app`) é `LOGIN NOINHERIT`: sem `set_config('role', ...)` dentro da transação, qualquer query em tabela de módulo falha com `permission denied`.

---

## 6. Fluxos principais de execução

### 6.1 Emprestar exemplar (`lendCopy` — pipeline do mediador + ACL + Conformista)

```mermaid
sequenceDiagram
  participant U as Navegador (Bibliotecaria)
  participant E as endpoint.ts (circulation)
  participant M as Mediador (packages/core)
  participant S as Secretaria (ACL)
  participant C as Calendario (Conformista)
  participant P as PostgreSQL
  U->>E: POST /api/v1/circulation/loans (studentReg, barcode)
  E->>M: send(lendCopy, cmd)
  M->>M: authorize(librarian)
  M->>S: fetchAcademicStudent(studentReg) via prepare
  S-->>M: AcademicStudent (traduzido de discente)
  M->>C: fetchSchoolDays() via prepare
  C-->>M: dias_letivos[]
  M->>P: BEGIN + set_config(circulation, mod_circulation)
  M->>P: carrega Copy e Student
  M->>M: domain Student.borrow() + Copy.markLoaned() + computeDueDate(14)
  M->>P: UPDATE copies WHERE version AND INSERT loans AND INSERT audit.events
  M->>P: COMMIT
  M-->>U: 201 Created (Loan + Copy + dueDate) ou 409 / 400
```

### 6.2 Devolver exemplar (`returnCopy` — multa na mesma transação + aviso idempotente pós-commit)

```mermaid
sequenceDiagram
  participant U as Navegador (Bibliotecaria)
  participant M as Mediador (packages/core)
  participant CF as ConfigFacade
  participant P as PostgreSQL
  participant EV as NoticesFacade (afterCommit)
  participant EM as EmailSender
  U->>M: POST /api/v1/circulation/returns (barcode)
  M->>CF: currentDailyRateCents() via prepare
  CF-->>M: 100 (ou valor vigente)
  M->>P: BEGIN + set_config(circulation, mod_circulation)
  M->>P: fecha Loan, calcula Fine se atrasado, verifica HoldQueue
  alt existe Hold esperando
    M->>P: Copy status = reserved e Hold status = ready (3 dias)
  else sem reserva
    M->>P: Copy status = available
  end
  M->>P: INSERT audit.events (copy.returned) + COMMIT
  opt reserva contemplada
    M->>EV: handleCopyReturned(CopyReturned v1)
    EV->>P: BEGIN + set_config(notices, mod_notices) + INSERT idempotency_key
    EV->>EM: send(email)
    EV->>P: COMMIT
  end
  M-->>U: 200 ReturnReceipt (fine?, assignedHold?)
```

### 6.3 Receber exemplares (`receiveCopies` — duas transações, uma por contexto, e o aviso por evento)

```mermaid
sequenceDiagram
  actor B as Bibliotecária
  participant AQ as Aquisição (mod_acquisitions)
  participant CI as Circulação (mod_circulation)
  participant AV as Avisos (mod_notices)
  B->>AQ: POST receipts com version e códigos
  AQ->>CI: findRegisteredBarcodes (prepare, só leitura)
  AQ->>AQ: PurchaseOrder.receive e COMMIT
  AQ-->>B: 201 recebimento e pedido
  AQ->>CI: afterCommit handleCopiesReceived (CopiesReceived v1)
  CI->>CI: registra Copy, promove Hold e COMMIT
  CI->>AV: afterCommit handleNewCopyReserved (NewCopyReserved v1)
  AV->>AV: grava res-holdId e envia e-mail uma vez
```

Nenhuma fachada de outro módulo é chamada dentro de uma transação: a `CatalogFacade` e a `CirculationFacade` entram no `prepare` ou no `afterCommit`. O registro na Circulação é idempotente pelo código de barras (`insertCopyIfAbsent`, `INSERT ... ON CONFLICT (barcode) DO NOTHING`), então reentregar o evento ou cadastrar o mesmo código à mão em paralelo não duplica exemplar. Não há outbox: uma falha na entrega depois do `COMMIT` não desfaz o recebimento (ver [ADR-0031](adr/0031-integracao-da-aquisicao-por-eventos.md)).

---

## 7. Frontend React

- **Rotas principais**:
  - Tela de entrada (exibida automaticamente pelo shell quando não há sessão) — entrada institucional simplificada (login por e-mail ou seleção rápida de perfil em dev: Bibliotecária ou Aluno matriculado/inadimplente/trancado).
  - `/` e `/catalogo` — busca no acervo (título, autor, assunto, ISBN), paginação por cursor ("Carregar mais"), disponibilidade de exemplares e reserva (`placeHold`).
  - `/meus-emprestimos` — visão do aluno: empréstimos em aberto, contagem (ex.: `2 de 3`), prazos, renovação, multas pendentes, reservas na fila e avisos recebidos.
  - `/balcao` — área da bibliotecária: painéis para **Emprestar**, **Devolver**, **Retirar Reserva / Expirar Reserva**, **Quitar Multa**, **Situação do Aluno** e **Acervo & Exemplares** (cadastrar/editar obra + registrar/baixar exemplar com código de barras).
  - `/aquisicoes` — área da bibliotecária: abrir pedido de compra (obras do catálogo, quantidade e preço em reais, enviado em centavos), **Enviar**, **Cancelar**, **Receber exemplares** lendo os códigos um a um com a contagem do que falta por item, **Encerrar pedido** (só em pedido recebido em parte; o saldo vira "não entregue") e lista de pedidos paginada por cursor ("Ver mais pedidos" acrescenta a página). O aluno não vê o item no menu.
  - `/configuracoes-auditoria` — área da bibliotecária: **Tabela de Multa (ADR-0007)** (com tratamento de `409 version-conflict`) e **Trilha de Auditoria (`audit.events`)**.

---

## 8. Pirâmide de testes e portões automáticos

| Camada | Ferramenta | Escopo | Portão |
|---|---|---|---|
| Contratos e Docs | Redocly CLI + `docs-check` | OpenAPI 3.1.1 + links Markdown + Mermaid | Obrigatório |
| Fronteiras e Tipos | `tsc --noEmit` + `dependency-cruiser` | Tipagem estrita + módulo-a-módulo apenas via `public/` | Obrigatório |
| Domínio puro | Vitest | VOs, agregados, invariantes, valores-limite, máquina de estados | Obrigatório |
| Fatias e HTTP | Vitest | Handlers com fakes em memória, mediador, RFC 9457, `version-conflict` | Obrigatório |
| SQL & Fronteira DB | Vitest + PGlite / PostgreSQL 18 | Migrations, checksum, lock, `SET ROLE` bloqueando acesso cruzado | Obrigatório |
| Mutação | Stryker (`vitest-runner`) | Domínio e fatias de todos os módulos | **≥ 80%** |
| Frontend React | Vitest + Testing Library + jsdom + MSW | Catálogo, balcão, devolução, multa, conflito de versão (`data-testid`) | Obrigatório |
