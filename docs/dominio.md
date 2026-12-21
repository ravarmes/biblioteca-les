# O Domínio da Biblioteca Universitária — Modelo Estratégico e Requisitos

Consolidação completa do modelo estratégico definido no **Capítulo 1** do curso Laboratório de Engenharia de Software e refinado nos **Capítulos 2, 3 e 4**, servindo como base única para os contratos, especificações (`specs/`) e implementação deste projeto.

---

## 1. PRD — Requisitos Funcionais e Não Funcionais

### Requisitos Funcionais

| ID | Descrição | Fatias / Casos de uso associados |
|---|---|---|
| **RF-01** | A bibliotecária registra no balcão o empréstimo, a devolução, a renovação, o cadastro de exemplar, a baixa de exemplar (ele sai do acervo), a retirada do exemplar reservado pelo aluno e a expiração da reserva. | `lendCopy`, `returnCopy`, `renewLoan`, `registerCopy`, `retireCopy`, `withdrawReservedCopy`, `expireHold` |
| **RF-02** | O aluno vê os exemplares que tem emprestados, prazos de devolução, reservas na fila e multas pendentes (podendo quitá-las no balcão). | `getMyCirculationSummary`, `getStudentSummary`, `payFine` |
| **RF-03** | O aluno reserva uma obra cujo exemplar está emprestado e recebe a prioridade FIFO quando o exemplar retornar. | `placeHold`, `listMyHolds`, `withdrawReservedCopy` |
| **RF-04** | O sistema avisa o aluno por e-mail quando o exemplar reservado volta ao balcão ou quando um exemplar novo é reservado para ele (uma reserva gera no máximo um e-mail, com entrega garantidamente idempotente). | Eventos `CopyReturned` e `NewCopyReserved`, `dispatchNotice`, `dispatchNewCopyNotice`, `listMyNotices` |
| **RF-05** | A bibliotecária cataloga obras e ajusta o valor diário da multa em tabela própria com histórico auditado (ADR-0007). | `createWork`, `searchCatalog`, `updateFineRate`, `listAuditEvents` |
| **RF-06** | A bibliotecária abre pedidos de compra a fornecedores, envia, cancela e encerra o pedido recebido em parte, e recebe os exemplares lendo o código de barras de cada um. Todo exemplar novo, recebido ou cadastrado à mão, vai para a reserva mais antiga da obra, se houver fila. | `openPurchaseOrder`, `sendPurchaseOrder`, `receiveCopies`, `cancelPurchaseOrder`, `closePurchaseOrder`, `listPurchaseOrders`, `getPurchaseOrder`, `registerReceivedCopies` |

### Requisitos Não Funcionais

- **RNF-01 (Desempenho na busca)**: busca por título, autor, assunto ou ISBN no próprio banco do acervo (ADR-0005) responde em **≤ 1 segundo**.
- **RNF-02 (Fronteiras verificáveis)**: fronteiras entre módulos checadas estaticamente (`dependency-cruiser`) e no PostgreSQL (schema + role dedicada por módulo, sem FK cruzada entre schemas).
- **RNF-03 (Qualidade e mutação)**: nota de mutação **≥ 80%** no domínio e nas fatias de aplicação; 100% dos critérios `[n.n]` cobertos por testes automatizados.
- **RNF-04 (Auditabilidade)**: alterações de tabela de multa, mutações de circulação/acervo/avisos e tentativas negadas de autorização gravadas de forma append-only em `audit.events`.

---

## 2. Regras de Negócio (RN-01 a RN-14)

| Regra | Enunciado | Onde mora na arquitetura |
|---|---|---|
| **RN-01** | Aluno com multa pendente não pode retirar novo exemplar nem renovar empréstimo; a recusa informa o valor devido em reais. | Invariante do agregado `Student` (`Student.borrow()` nas fatias `lend-copy` e `withdraw-reserved-copy`; `Student.ensureCanRenew()` em `renew-loan`), conferida pelas multas pendentes que a raiz guarda |
| **RN-02** | Cada aluno pode manter no máximo **3 exemplares emprestados em aberto** simultaneamente. | Invariante do agregado `Student` (`STUDENT_LOAN_LIMIT = 3`): `Student.borrow()` conta os empréstimos em aberto que a raiz guarda, e o repositório grava o Student inteiro com a versão lida (`saveStudent`), o único caminho para criar empréstimo |
| **RN-03** | Todo empréstimo referencia um aluno e um exemplar físico distintos pelo identificador (`studentId`, `copyId`). Referência do exemplar para a obra usa apenas `workId`. | Agregados `Student`, `Loan` e `Copy` sem acoplamento de tabela com `catalog` |
| **RN-04** | A multa diária por atraso é lida de tabela de configuração (padrão **R$ 1,00 / dia**, 100 centavos); toda alteração na tabela é auditada (quem, quando, antes e depois). | Módulo `config` (`FineRateConfig`) + auditoria do mediador (ADR-0007) |
| **RN-05** | O prazo padrão de empréstimo (e renovação) é de **14 dias letivos**, calculado considerando o calendário acadêmico oficial. | Serviço de domínio puro `computeDueDate` + adaptador Conformista `Calendário` |
| **RN-06** | Apenas aluno com **matrícula ativa** na Secretaria acadêmica pode tomar empréstimo ou registrar reserva. | Porta `AcademicRegistryPort` + ACL `academic-translator.ts` na borda da Circulação |
| **RN-07** | Máquina de estados do `Copy`: `available`, `on-loan`, `reserved`, `retired`. Na devolução de exemplar de obra com reserva ativa em fila, o estado passa para `reserved` (nunca `available`) e inicia a janela de **3 dias** para retirada pelo primeiro aluno da fila. | Máquina de estados dentro do agregado `Copy` + coordenação transacional na fatia `returnCopy` |
| **RN-08** | A devolução do exemplar, o cálculo e gravação de eventual multa e a atualização do status/reserva ficam na **mesma transação** da Circulação. O envio do aviso em `Avisos` ocorre em **outra transação** após o commit, protegido por **chave de idempotência** (`idempotencyKey`). | Unidade de trabalho do handler `returnCopy` + callback pós-commit / evento `CopyReturned` v1 + módulo `notices` |
| **RN-09** | Só a bibliotecária abre e opera pedidos de compra. O pedido é feito a um fornecedor e tem ao menos um item; cada item (`PurchaseItem`) aponta uma obra já catalogada no Acervo (conferida pela `CatalogFacade`), uma quantidade inteira ≥ 1 e um preço unitário em centavos ≥ 1. Obra nova é catalogada antes, no Acervo. | Agregado `PurchaseOrder` e objeto de valor `Money` em `acquisitions/domain`; `CatalogFacade.getWorksByIds` no `prepare` de `openPurchaseOrder`; `allowedRoles: ["librarian"]` nas sete rotas |
| **RN-10** | Estados do pedido: `open` -> `sent` -> `partially-received` -> `received`, e `partially-received` -> `closed` (RN-14). O cancelamento (`cancelled`) só é aceito em `open` ou `sent`, isto é, antes do primeiro recebimento. `received`, `cancelled` e `closed` são finais. | Máquina de estados dentro do agregado `PurchaseOrder` (`send`, `cancel`, `close`, `receive`); `409 /problems/invalid-order-state` |
| **RN-11** | No recebimento, cada exemplar é identificado pelo código de barras lido no balcão, único em todo o acervo físico (ADR-0006). Pedido aberto, cancelado ou encerrado não recebe exemplar, e a quantidade recebida de um item nunca passa da encomendada: o recebimento que passaria é recusado inteiro. | Invariante do agregado `PurchaseOrder.receive` (`409 /problems/receipt-exceeds-order`) + `CHECK (received_quantity BETWEEN 0 AND quantity)` em `acquisitions.purchase_items` e `UNIQUE (barcode)` em `acquisitions.received_copies` + `CirculationFacade.findRegisteredBarcodes` no `prepare` |
| **RN-12** | Os exemplares recebidos são registrados na Circulação depois do `COMMIT` da Aquisição, pelo evento `CopiesReceived` v1, numa transação da Circulação; o registro é idempotente pelo código de barras. | `afterCommit` de `receiveCopies` -> `CirculationFacade.handleCopiesReceived` -> fatia `register-received-copies` (`insertCopyIfAbsent`); ADR-0031 |
| **RN-13** | Todo exemplar novo, recebido de um pedido ou cadastrado à mão, de obra com fila de reserva vai para a reserva `waiting` mais antiga (FIFO): nasce `reserved`, a reserva passa a `ready` com a janela de 3 dias para retirada, e o aluno é avisado por e-mail idempotente, como na devolução (RN-07, RN-08). | `registerNewCopy` e `promoteOldestWaitingHold` em `circulation/slices/shared.ts`, usados por `registerCopy` e `registerReceivedCopies`; fábrica `Copy.registerReserved`; evento `NewCopyReserved` v1 (chave `res-<holdId>`); ADR-0032 |
| **RN-14** | Pedido recebido em parte que o fornecedor não vai completar pode ser encerrado pela bibliotecária: passa a `closed`, os exemplares que já chegaram ficam como estão (na Aquisição e na Circulação) e o saldo de cada item passa a ser não entregue. Nada é estornado. | `PurchaseOrder.close` e fatia `close-purchase-order`; nenhum evento é publicado |

---

## 3. Espaço do Problema — Subdomínios

| Subdomínio | Responsabilidade | Classificação | Justificativa estratégica |
|---|---|---|---|
| **Circulação (`circulation`)** | Emprestar, devolver, renovar, reservar, retirar reserva, calcular e quitar multas, validar regras do balcão e registrar o exemplar novo atendendo a fila | **Principal (Core)** | Reúne o diferencial e as regras próprias da biblioteca (RN-01 a RN-08 e RN-13) |
| **Acervo (`catalog`)** | Catalogar obras (`Work`), indexar e buscar no catálogo | **De Suporte** | Necessário para a Circulação, porém é cadastro/consulta sem regras concorrentes complexas |
| **Avisos (`notices`)** | Receber notificações de retorno de reserva e de exemplar novo reservado e enviar e-mail sem duplicidade | **De Suporte** | Apoia RF-04 e encapsula idempotência sobre serviço externo de envio |
| **Aquisições (`acquisitions`)** | Pedido de compra a fornecedor (`PurchaseOrder`, `PurchaseItem`), recebimento pelo código de barras (`Receipt`) e entrega dos exemplares novos à Circulação | **De Suporte (implementada, spec 006)** | Mapeada no modelo estratégico (`PurchaseItem` separado de `Work` e `Copy`) e implementada como o sexto módulo (RN-09 a RN-14, RF-06); suporta a Circulação sem ter as regras do balcão |
| **Configuração (`config`) & Auditoria (`audit`)** | Parâmetro da tabela de multa e trilha imutável de auditoria | **Genérico feito em casa** | Transversal simples: `audit` aproveita o mediador transversal e `audit.events` |
| **Autenticação / E-mail SMTP** | Identidade universitária (ADR-0002) e transporte de e-mail | **Genérico de fora** | Envolvido atrás de portas/adaptadores (`Authenticator`, `EmailSender`) |

---

## 4. Espaço da Solução — Contextos Delimitados e Linguagem Ubíqua

A mesma palavra do cotidiano do balcão muda de sentido conforme o contexto:

- Em **Aquisições (`acquisitions`)**: "livro" é o **item de compra** (`PurchaseItem`): a obra pedida (por `workId`), a quantidade e o preço unitário em centavos. O **pedido de compra** (`PurchaseOrder`) é feito a um **fornecedor**, que é só o nome (`supplierName`, sem cadastro de fornecedores), e tem ao menos um item. O **recebimento** (`Receipt`) é a conferência de uma caixa que chegou: os códigos de barras lidos, um por exemplar. Aqui o "exemplar" ainda é só um código lido; ele vira `Copy` na Circulação.
- No **Acervo (`catalog`)**: "livro" é a **obra** catalogada com título, autores, assunto e ISBN (`Work`). A palavra "exemplar" não pertence às tabelas do Acervo.
- Na **Circulação (`circulation`)**: "livro" vira o **exemplar físico** com código de barras e ciclo de vida (`Copy { id, workId, barcode, status, version }`), emprestado dentro da conta do **aluno** (`Student`). A Circulação consulta o título da obra apenas sob demanda via `CatalogFacade.work(workId)` sem duplicar tabelas do Acervo.
- Na **Secretaria (sistema externo)**: aluno é o registro bruto `discente` (`ra`, `nome_civil`, `sit_matricula`, `cod_curso`), traduzido pela camada anticorrupção para `AcademicStudent { registration, name, active, courseCode }`.

---

## 5. Mapa de Contexto

```mermaid
flowchart LR
  SEC["Secretaria Acadêmica (fora)"] -->|"ACL: academic-translator"| CIRC["Circulação (Principal)"]
  CAL["Calendário Acadêmico (fora)"] -->|"Conformista: dias_letivos"| CIRC
  CAT["Acervo (Suporte)"] -->|"Open Host / CatalogFacade (work, hasWork)"| CIRC
  CAT -->|"CatalogFacade (getWorksByIds)"| ACQ["Aquisição (Suporte)"]
  ACQ -->|"Linguagem Publicada v1: CopiesReceived via CirculationFacade"| CIRC
  CIRC -->|"Linguagem Publicada v1: CopyReturned e NewCopyReserved"| NOT["Avisos (Suporte)"]
  NOT -->|"Porta EmailSender"| SMTP["Serviço de E-mail (fora)"]
  CONF["Tabela de Multa Config (Genérico em casa)"] -.->|"FineRateFacade / leitura"| CIRC
  CORE["Auditoria Transversal (core + audit)"] -.->|"INSERT na tx do módulo"| CIRC
```

Relacionamentos entre contextos:

1. **Acervo → Circulação**: **Fornecedor / Cliente via Fachada (`CatalogFacade`)**. A Circulação conhece apenas a interface pública e os DTOs de `packages/modules/catalog/public/`.
2. **Secretaria → Circulação**: **Camada Anticorrupção (ACL)**. Mudanças no payload da Secretaria (`sit_matricula: "MATRICULADO" | "TRANCADO"`) não invadem o agregado `Student`.
3. **Calendário → Circulação**: **Conformista**. O domínio consome diretamente o vetor de datas letivas no formato do Calendário em `computeDueDate`.
4. **Circulação → Avisos**: **Linguagem Publicada v1**, com dois eventos. `CopyReturned` v1 (devolução ou expiração de reserva) e `NewCopyReserved` v1 (exemplar novo que atendeu uma reserva, ADR-0031) carregam só identificadores e dados contratuais estáveis (`copyId`, `barcode`, `workId`, `workTitle` e, em `assignedHold`, `holdId`, `studentId`, `studentRegistration`, `recipientEmail`, `expiresAt`), e `Avisos` deduplica os dois pela mesma chave `res-<holdId>`: uma reserva gera no máximo um e-mail.
5. **Acervo → Aquisição**: **Cliente da Fachada (`CatalogFacade`)**. A Aquisição confere no `prepare` que cada obra do pedido existe (`getWorksByIds`) e lê os títulos para a tela; guarda só o `workId`, sem FK para o schema `catalog`.
6. **Aquisição → Circulação**: **Linguagem Publicada v1** (ADR-0031). Depois do `COMMIT` do recebimento, a Aquisição entrega `CopiesReceived` v1 (`purchaseOrderId`, `receiptId` e `copies: [{ workId, barcode }]`) à `CirculationFacade.handleCopiesReceived`, que registra os exemplares numa transação própria, idempotente pelo código de barras. Antes de gravar, a Aquisição consulta `CirculationFacade.findRegisteredBarcodes` (só leitura). A Circulação não conhece a Aquisição.

---

## 6. Máquina de Estados do Exemplar (`Copy`)

Os estados do exemplar e as transições entre eles:

```mermaid
stateDiagram-v2
  [*] --> available : registrar exemplar [bibliotecária ou recebimento; obra sem fila de reserva]
  [*] --> reserved : registrar exemplar novo [obra com fila de reserva → emite NewCopyReserved]
  available --> on_loan : emprestar [matrícula ativa, sem multa, < 3 empréstimos]
  on_loan --> available : devolver [sem fila de reserva]
  on_loan --> reserved : devolver [há fila de reserva → emite CopyReturned]
  reserved --> on_loan : retirar [aluno vencedor da reserva em até 3 dias]
  reserved --> available : expirar reserva [passaram 3 dias e não há próximo]
  reserved --> reserved : expirar reserva [passa para o próximo da fila]
  available --> retired : dar baixa do exemplar [bibliotecária, retireCopy]
```

> Nota: no código (ADR-0030), os estados do tipo `CopyStatus` são `"available" | "on-loan" | "reserved" | "retired"`. Tentativas inválidas (ex.: emprestar um exemplar já `"on-loan"`, emprestar um `"reserved"` para outro aluno, devolver um `"available"`) lançam erros de domínio específicos mapeados para `409 Conflict` em RFC 9457.
>
> Duas palavras, dois sentidos: **dar baixa** é `retireCopy` (o exemplar sai do acervo, `retired`), e **retirar** é `withdrawReservedCopy` (o aluno leva o exemplar reservado). A entrada `[*] --> reserved` vale para todo exemplar novo de obra com fila, recebido ou cadastrado à mão, pela fábrica `Copy.registerReserved` (RN-13, ADR-0032); `available -> reserved` continua proibida.

---

## 7. Máquina de Estados do Pedido de Compra (`PurchaseOrder`)

Conforme a spec 006 (RN-10 e RN-14):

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

> No código (ADR-0030), `PurchaseOrderStatus` é `"open" | "sent" | "partially-received" | "received" | "cancelled" | "closed"`; o Mermaid não aceita hífen no nome do estado. Receber só é aceito em `sent` e `partially-received`; `received`, `cancelled` e `closed` são finais. Encerrar não estorna nada: o saldo de cada item fica como não entregue e os exemplares que já chegaram continuam na Aquisição e na Circulação.
