# Arquitetura — Biblioteca Universitária

> Visão de conjunto das decisões registradas em [`docs/adr/`](adr/README.md). Cada seção conecta o modelo de domínio da biblioteca às decisões técnicas de monólito modular, fatias verticais, fronteiras no PostgreSQL, contratos e testes.

> **Páginas interativas `docs/architecture/01` a `06`:** foram ajustadas à mão depois da spec 006 (módulo de Aquisição, `CirculacaoFacade` em `publico/`) e da ADR-0035 (valor da multa na Circulação, cinco módulos, seis schemas, migrações `0001..0010`), porque o gerador Archify não estava disponível. O desenho do módulo de Aquisição nas páginas `02` e `05` é provisório (na `02`, fora da moldura `packages/modules`); regenere as seis páginas a partir de `docs/architecture/specs/*.json` quando o gerador estiver à mão. A página `07` e o portal `docs/architecture.html` são escritos à mão.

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
  api -->|"Porta EnvioDeEmailPort<br/>após COMMIT"| mail[Serviço de E-mail<br/>SMTP / fake local]
```

- A API sobe como monólito único por padrão (`MODULES=*`) e permite ativar apenas um subconjunto de módulos (`MODULES=acervo` vs `MODULES=circulacao,avisos,auditoria`) com comunicação entre módulos trocada de **em processo** para **HTTP interno** (`/internal/v1/...`) via `ACERVO_ADAPTER=http` ([ADR-0009](adr/0009-monolito-modular-com-extracao-provada.md)).
- A Aquisição (`aquisicao`) fala com o Acervo e a Circulação pelas fachadas em processo (`AcervoFacade` e `CirculacaoFacade`): com ela ativa, a partida exige `acervo` e `circulacao` no mesmo processo, e `MODULES=acervo` não a sobe ([ADR-0031](adr/0031-integracao-da-aquisicao-por-eventos.md)).
- Integrações externas ficam atrás de portas explícitas: `SecretariaPort` (**ACL** da Secretaria) e `CalendarioAcademicoPort` (**Conformista** do Calendário) ([ADR-0023](adr/0023-integracoes-externas-acl-secretaria-e-conformista-calendario.md)).

---

## 3. Núcleo transversal e módulos

```mermaid
flowchart TB
  subgraph Core["Núcleo transversal (packages/core)"]
    TR[Rastreamento] --> AUZ[Autenticação e Autorização] --> PRP[Preparo] --> UOW[Unidade de Trabalho SQL] --> AUD[Auditoria atômica]
  end
  AUD --> CAT[Módulo Acervo<br/>acervo]
  AUD --> CIRC[Módulo Circulação<br/>circulacao]
  AUD --> ACQ[Módulo Aquisição<br/>aquisicao]
  AUD --> NOT[Módulo Avisos<br/>avisos]
  AUD --> ADTR[Módulo Auditoria<br/>auditoria]
```

Dentro de cada módulo, **fatias verticais híbridas** ([ADR-0015](adr/0015-estrutura-do-modulo-fatias-verticais-hibridas.md)):

```text
packages/modules/<modulo>/
├─ publico/          única porta para outros módulos (fachada, cliente HTTP, rotas internas, DTOs)
├─ dominio/          VOs, agregados, invariantes, máquina de estados, serviços puros, portas, eventos
├─ infraestrutura/   repositórios Kysely/SQL, InMemory* fakes, ACL e adaptadores externos
├─ fatias/<caso>/    endpoint.ts · command.ts|query.ts · handler.ts · read.sql.ts · *.test.ts
├─ module.ts         registro das rotas HTTP do módulo
└─ package.json      "exports" expondo apenas ./publico e ./module
```

- O núcleo não conhece nenhum módulo (`nucleo-nao-conhece-modulos`).
- Um módulo nunca importa `dominio/`, `infraestrutura/` ou `fatias/` de outro módulo — apenas `publico/` (`modulo-so-pelo-publico`), garantido pelo `dependency-cruiser` e por `"exports"`.

---

## 4. Modelo de domínio (Circulação, Acervo, Aquisição, Avisos)

```mermaid
classDiagram
  class Obra {
    +id: UUIDv7
    +titulo: TituloDaObra
    +autores: string[]
    +assunto: string
    +isbn: Isbn?
    +versao: number
  }
  class Exemplar {
    +id: UUIDv7
    +obraId: UUIDv7
    +codigoDeBarras: CodigoDeBarras
    +situacao: disponivel|emprestado|reservado|baixado
    +versao: number
  }
  class Aluno {
    +id: UUIDv7
    +matricula: Matricula
    +name: string
    +email: Email
    +versao: number
  }
  class Emprestimo {
    +id: UUIDv7
    +exemplarId: UUIDv7
    +dataEmprestimo: Date
    +dataPrevista: string
    +dataDevolucao: Date?
  }
  class Multa {
    +id: UUIDv7
    +valorDiario: Dinheiro
    +diasDeAtraso: number
    +valor: Dinheiro
    +quitadaEm: Date?
  }
  class Reserva {
    +id: UUIDv7
    +obraId: UUIDv7
    +alunoId: UUIDv7
    +situacao: aguardando|pronta|concluida|expirada|cancelada
    +exemplarAtribuidoId: UUIDv7?
    +expiraEm: Date?
  }
  class Aviso {
    +id: UUIDv7
    +chaveDeIdempotencia: string
    +reservaId: UUIDv7
    +alunoId: UUIDv7
    +emailDestinatario: string
    +assunto: string
    +enviadoEm: Date
  }
  class Pedido {
    +id: UUIDv7
    +nomeFornecedor: NomeDoFornecedor
    +situacao: aberto|enviado|recebido-em-parte|recebido|cancelado|encerrado
    +enviadoEm: Date?
    +canceladoEm: Date?
    +encerradoEm: Date?
    +versao: number
  }
  class ItemDoPedido {
    +id: UUIDv7
    +obraId: UUIDv7
    +quantidade: number
    +precoUnitario: Dinheiro
    +quantidadeRecebida: number
  }
  class Recebimento {
    +id: UUIDv7
    +recebidoEm: Date
    +exemplares: ExemplarRecebido[]
  }
  class TabelaDeMulta {
    +id: string
    +valorDiario: Dinheiro
    +versao: number
  }
  Aluno "1" --> "*" Emprestimo : possui
  Aluno "1" --> "*" Multa : acumula
  Emprestimo "1" --> "0..1" Multa : gera
  Emprestimo "*" ..> "1" Exemplar : exemplarId
  Reserva "*" ..> "1" Aluno : alunoId
  Reserva "*" ..> "0..1" Exemplar : exemplarAtribuidoId
  Pedido "1" --> "1..*" ItemDoPedido : possui
  Pedido "1" --> "*" Recebimento : registra
```

> A seta cheia fica dentro do agregado, da raiz para a parte. A tracejada vai até a raiz de outro agregado do mesmo contexto, e quem a traça guarda o `id`. O `id` que vem de outro contexto, como o `obraId`, não tem linha ([ADR-0037](adr/0037-referencias-entre-classes-e-tabelas.md)). O modelo do banco está em [`docs/analise/banco.md`](analise/banco.md).

> Na `Aquisição`, "livro" é o `ItemDoPedido` (a obra pedida, a quantidade e o preço unitário em centavos), contexto distinto de `Obra` (`acervo`) e de `Exemplar` (`circulacao`). O fornecedor é só o nome no pedido. O `Pedido` é o agregado que guarda a invariante "nunca recebe mais do que encomendou"; cada `Recebimento` é uma conferência de código de barras, tudo ou nada.

---

## 5. Dados e fronteiras no PostgreSQL

| Schema | Role com privilégios | Tabelas principais | Regra de isolamento |
|---|---|---|---|
| `acervo` | `mod_acervo` | `obras` | Busca no próprio banco (≤ 1 s) |
| `circulacao` | `mod_circulacao` | `alunos`, `exemplares`, `emprestimos`, `cancelamentos_de_emprestimo`, `multas`, `tabelas_de_multa`, `reservas` | Referencia `obra_id` apenas por UUID, sem FK entre schemas |
| `aquisicao` | `mod_aquisicao` | `pedidos`, `itens_do_pedido`, `recebimentos`, `exemplares_recebidos` | Referencia `obra_id` apenas por UUID, sem FK entre schemas; `UNIQUE (codigo_de_barras)` e `CHECK (quantidade_recebida BETWEEN 0 AND quantidade)`; `recebimentos` e `exemplares_recebidos` só de acréscimo; `permission denied` em `circulacao.*` e `acervo.*` |
| `avisos` | `mod_avisos` | `envios` | `chave_de_idempotencia` `UNIQUE` garante aviso único |
| `auditoria` | INSERT para todos os módulos; SELECT apenas `auditoria_reader` | `eventos` | Somente acréscimo (append-only); sem `UPDATE`/`DELETE` |

Toda unidade de trabalho executa na abertura da transação:

```sql
SELECT set_config('search_path', $1, true), set_config('role', $2, true);
```

A role de login da aplicação (`app`) é `LOGIN NOINHERIT`: sem `set_config('role', ...)` dentro da transação, qualquer query em tabela de módulo falha com `permission denied`.

---

## 6. Fluxos principais de execução

### 6.1 Emprestar exemplar (`emprestarExemplar` — pipeline do mediador + ACL + Conformista)

```mermaid
sequenceDiagram
  participant U as Navegador (Bibliotecaria)
  participant E as endpoint.ts (circulacao)
  participant M as Mediador (packages/core)
  participant S as Secretaria (ACL)
  participant C as Calendario (Conformista)
  participant P as PostgreSQL
  U->>E: POST /api/v1/circulacao/emprestimos (matriculaAluno, codigoDeBarras)
  E->>M: send(emprestarExemplar, cmd)
  M->>M: authorize(bibliotecaria)
  M->>S: buscarPorMatricula(matriculaAluno) via prepare
  S-->>M: AlunoDaSecretaria (traduzido de discente)
  M->>C: obterCalendario() via prepare
  C-->>M: dias_letivos[]
  M->>P: BEGIN + set_config(circulacao, mod_circulacao)
  M->>P: carrega Exemplar e Aluno
  M->>M: domínio Aluno.tomarEmprestado() + Exemplar.emprestar() + calcularDataPrevista(14)
  M->>P: UPDATE exemplares WHERE versao AND INSERT emprestimos AND INSERT auditoria.eventos
  M->>P: COMMIT
  M-->>U: 201 Created (Emprestimo + Exemplar + dataPrevista) ou 409 / 400
```

### 6.2 Devolver exemplar (`devolverExemplar` — multa na mesma transação + aviso idempotente pós-commit)

```mermaid
sequenceDiagram
  participant U as Navegador (Bibliotecaria)
  participant M as Mediador (packages/core)
  participant AC as AcervoFacade
  participant P as PostgreSQL
  participant EV as AvisosFacade (afterCommit)
  participant EM as EnvioDeEmailPort
  U->>M: POST /api/v1/circulacao/devolucoes (codigoDeBarras)
  M->>AC: buscarObra(obraId) via prepare
  AC-->>M: título da obra
  M->>P: BEGIN + set_config(circulacao, mod_circulacao)
  M->>P: fecha Emprestimo, lê o valor diário em tabelas_de_multa, calcula Multa se atrasado, verifica a fila de reservas
  alt existe Reserva aguardando
    M->>P: Exemplar situacao = reservado e Reserva situacao = pronta (3 dias)
  else sem reserva
    M->>P: Exemplar situacao = disponivel
  end
  M->>P: INSERT auditoria.eventos (exemplar.devolvido) + COMMIT
  opt reserva contemplada
    M->>EV: tratarExemplarDevolvido(ExemplarDevolvido v1)
    EV->>P: BEGIN + set_config(avisos, mod_avisos) + INSERT chave_de_idempotencia
    EV->>EM: enviar(email)
    EV->>P: COMMIT
  end
  M-->>U: 200 DevolverExemplarResultado (multa?, reservaAtendida?)
```

### 6.3 Receber exemplares (`receberExemplares` — duas transações, uma por contexto, e o aviso por evento)

```mermaid
sequenceDiagram
  actor B as Bibliotecária
  participant AQ as Aquisição (mod_aquisicao)
  participant CI as Circulação (mod_circulacao)
  participant AV as Avisos (mod_avisos)
  B->>AQ: POST recebimentos com versao e códigos
  AQ->>CI: buscarCodigosDeBarrasCadastrados (prepare, só leitura)
  AQ->>AQ: Pedido.receber e COMMIT
  AQ-->>B: 201 recebimento e pedido
  AQ->>CI: afterCommit tratarExemplaresRecebidos (ExemplaresRecebidos v1)
  CI->>CI: cadastra Exemplar, promove Reserva e COMMIT
  CI->>AV: afterCommit tratarExemplarNovoReservado (ExemplarNovoReservado v1)
  AV->>AV: grava res-reservaId e envia e-mail uma vez
```

Nenhuma fachada de outro módulo é chamada dentro de uma transação: a `AcervoFacade` e a `CirculacaoFacade` entram no `prepare` ou no `afterCommit`. O cadastro na Circulação é idempotente pelo código de barras (`inserirExemplarSeAusente`, `INSERT ... ON CONFLICT (codigo_de_barras) DO NOTHING`), então reentregar o evento ou cadastrar o mesmo código à mão em paralelo não duplica exemplar. Não há outbox: uma falha na entrega depois do `COMMIT` não desfaz o recebimento (ver [ADR-0031](adr/0031-integracao-da-aquisicao-por-eventos.md)).

---

## 7. Frontend React

- **Rotas principais**:
  - Tela de entrada (exibida automaticamente pelo shell quando não há sessão) — entrada institucional simplificada (login por e-mail ou seleção rápida de perfil em dev: Bibliotecária ou Aluno matriculado/inadimplente/trancado).
  - `/` e `/catalogo` — busca no acervo (título, autor, assunto, ISBN), paginação por cursor ("Carregar mais"), disponibilidade de exemplares e reserva (`reservarObra`).
  - `/meus-emprestimos` — visão do aluno: empréstimos ativos, contagem (ex.: `2 de 3`), prazos, renovação, multas pendentes, reservas na fila e avisos recebidos.
  - `/balcao` — área da bibliotecária: painéis para **Emprestar**, **Devolver**, **Retirar / Expirar / Cancelar Reserva**, **Quitar Multa**, **Situação do Aluno** e **Acervo & Exemplares** (cadastrar/editar obra + cadastrar/baixar exemplar com código de barras).
  - `/aquisicoes` — área da bibliotecária: abrir pedido de compra (obras do catálogo, quantidade e preço em reais, enviado em centavos), **Enviar**, **Cancelar**, **Receber exemplares** lendo os códigos um a um com a contagem do que falta por item, **Encerrar pedido** (só em pedido recebido em parte; o saldo vira "não entregue") e lista de pedidos paginada por cursor ("Ver mais pedidos" acrescenta a página). O aluno não vê o item no menu.
  - `/relatorios` — área da bibliotecária: os três relatórios (reservas por aluno, obras mais emprestadas e compras por fornecedor), com período obrigatório, filtro de situação e a linha de totais (ADR-0036).
  - `/multa-e-auditoria` — área da bibliotecária: **Tabela de Multa (ADR-0007, ADR-0035)** (com tratamento de `409 version-conflict`) e **Trilha de Auditoria (`auditoria.eventos`)**.

---

## 8. Pirâmide de testes e portões automáticos

| Camada | Ferramenta | Escopo | Portão |
|---|---|---|---|
| Contratos e Docs | Redocly CLI + `docs-check` | OpenAPI 3.1.1 + links Markdown + Mermaid | Obrigatório |
| Fronteiras e Tipos | `tsc --noEmit` + `dependency-cruiser` | Tipagem estrita + módulo-a-módulo apenas via `publico/` | Obrigatório |
| Domínio puro | Vitest | VOs, agregados, invariantes, valores-limite, máquina de estados | Obrigatório |
| Fatias e HTTP | Vitest | Handlers com fakes em memória, mediador, RFC 9457, `version-conflict` | Obrigatório |
| SQL & Fronteira DB | Vitest + PGlite / PostgreSQL 18 | Migrations, checksum, lock, `SET ROLE` bloqueando acesso cruzado | Obrigatório |
| Mutação | Stryker (`vitest-runner`) | Domínio e fatias de todos os módulos | **≥ 80%** |
| Frontend React | Vitest + Testing Library + jsdom + MSW | Catálogo, balcão, devolução, multa, conflito de versão (`data-testid`) | Obrigatório |
