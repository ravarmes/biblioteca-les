# ADR-0031: Integração da Aquisição por eventos — `CopiesReceived` v1 para a Circulação e `NewCopyReserved` v1 para os Avisos

- **Status**: Aceita (junto com a [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md), já implementada)
- **Data**: 2026-12-21

## Contexto e problema

A Aquisição deixa de ser só desenho e vira o módulo `acquisitions` (spec 006). No recebimento, a bibliotecária lê o código de barras de cada exemplar que chegou, e esse exemplar precisa virar um `Copy` da Circulação; se a obra tem fila de reserva, o primeiro da fila fica com ele e é avisado, como na devolução.

Três restrições já valem no repositório:

- Cada módulo tem schema e role próprios e não há transação entre schemas (ADR-0016). A Aquisição não pode gravar em `circulation.copies`, nem a Circulação em `acquisitions.*`.
- O padrão para efeito em outro contexto é o evento publicado depois do `COMMIT`, entregue à fachada pública do consumidor e protegido por idempotência (ADR-0024, princípio III da constituição).
- O aviso de reserva pronta hoje sai do `CopyReturned` v1, emitido pela devolução e também pela expiração da reserva (`expire-hold`). O e-mail montado a partir dele diz que o exemplar "foi devolvido", e o quadro 07 da arquitetura já marca como ressalva que o `expire-hold` publique `CopyReturned` sem que nada tenha sido devolvido.

São duas perguntas: como o recebimento chega à Circulação, e como o aluno é avisado quando o exemplar novo atende a reserva dele.

## Opções consideradas

Para levar o recebimento à Circulação:

1. A Aquisição grava direto em `circulation.copies`. Proibido pela ADR-0016: a role `mod_acquisitions` não tem acesso ao schema `circulation`.
2. A Aquisição chama a Circulação no `prepare`, antes de gravar o recebimento. São duas transações em ordem invertida: se o recebimento falhar depois, sobram exemplares na Circulação sem recebimento que os explique.
3. A Aquisição grava o recebimento e, depois do `COMMIT`, publica `CopiesReceived` v1 para a `CirculationFacade`, que registra os exemplares numa transação própria, de forma idempotente pelo código de barras.

Para avisar o aluno:

- **a.** Reaproveitar o `CopyReturned` v1. Nenhum contrato muda, mas o nome do evento afirma uma devolução que não houve, e o e-mail diria "foi devolvido" de um exemplar recém-comprado.
- **b.** Criar um evento geral `HoldReady` v1 e migrar para ele a devolução e a expiração da reserva. É o desenho mais limpo, mas reabre as specs 003 e 004, já implementadas, e troca um contrato publicado que tem testes de aceite.
- **c.** Criar `NewCopyReserved` v1 só para o exemplar novo, com a mesma chave de idempotência do aviso de devolução, e deixar o `CopyReturned` v1 como está.

## Decisão

Adotar a opção **3** para o recebimento e a opção **c** para o aviso.

1. **`CopiesReceived` v1** (Aquisição -> Circulação), contrato em `packages/contract`, esquema `.strict()`:
   `{ eventId, schemaVersion: 1, occurredAt, purchaseOrderId, receiptId, copies: [{ workId, barcode }] }`, com 1 a 100 exemplares.
   - O agregado `PurchaseOrder` registra o evento de domínio `CopiesReceived` no momento em que aceita o recebimento; a fatia `receive-copies` o traduz para o contrato e agenda `ctx.afterCommit(() => circulation.handleCopiesReceived(event))`.
   - A dependência segue a direção da ADR-0024: o publicador chama a fachada pública do consumidor. A Aquisição importa só `circulation/public`; a Circulação não conhece a Aquisição.
2. **Registro idempotente na Circulação**: `CirculationFacade.handleCopiesReceived` só repassa o evento ao caso de uso `circulation.register-received-copies`, que o confere contra o contrato v1 no `prepare` (`validation-error` se estiver fora dele) e o roda numa transação `mod_circulation`. Para cada exemplar, na ordem do evento, código já existente em `circulation.copies` é ignorado; os demais são registrados e, se houver fila, atendem a reserva mais antiga ([ADR-0032](0032-exemplar-novo-atende-a-fila-de-reserva.md)). O evento inteiro é uma transação: se um exemplar falhar, nenhum fica registrado, e a reentrega registra todos.
   - Quem decide se o código já existe é o próprio `INSERT`: o repositório ganha `insertCopyIfAbsent` (`INSERT … ON CONFLICT (barcode) DO NOTHING RETURNING`), e o caso de uso ignora o exemplar quando nenhuma linha volta. Uma consulta prévia seguida de `INSERT` correria contra um cadastro manual do mesmo código em outra conexão; assim a promessa "código já existente é ignorado" vale também sob concorrência. Só o caminho do assinante usa `insertCopyIfAbsent`: o cadastro manual (`register-copy`) segue com `insertCopy` e responde `409 barcode-taken`.
3. **Código de barras conferido antes de gravar**: o `prepare` do recebimento pergunta à `CirculationFacade.findRegisteredBarcodes(barcodes)` quais códigos já pertencem a exemplares e responde `409 /problems/barcode-taken`; dentro da Aquisição, o índice único em `acquisitions.received_copies` impede o mesmo código em dois recebimentos. A unicidade da ADR-0006 vale assim antes do evento sair, e não só depois.
4. **`NewCopyReserved` v1** (Circulação -> Avisos), contrato em `packages/contract`, esquema `.strict()`:
   `{ eventId, schemaVersion: 1, occurredAt, copyId, barcode, workId, workTitle, assignedHold: { holdId, studentId, studentRegistration, recipientEmail, expiresAt } }`. Diferente do `CopyReturned` v1, `assignedHold` nunca é `null`: o evento só sai quando um exemplar novo foi reservado para alguém, venha ele do recebimento ou do cadastro manual (ADR-0032).
   - Entregue no `afterCommit` do registro a `NoticesFacade.handleNewCopyReserved(event)`, que grava o despacho com `idempotencyKey = "res-" + holdId`, a **mesma chave** do aviso de devolução. Uma reserva gera no máximo um e-mail, qualquer que seja o evento que a anunciou.
   - O texto do e-mail diz que um exemplar novo chegou à biblioteca e está reservado até o prazo.
5. O `CopyReturned` v1 não muda: continua saindo da devolução e da expiração da reserva, e os critérios das specs 003 e 004 continuam valendo.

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

## Consequências

- Positivas: a transação do recebimento não depende da Circulação nem dos Avisos; o nome de cada evento diz o que aconteceu no contexto que o publica; a reentrega de qualquer um dos dois eventos é segura (código de barras na Circulação, `res-<holdId>` nos Avisos); nenhuma spec já implementada muda.
- Negativas: sem outbox, se o processo cair entre o `COMMIT` do recebimento e o registro na Circulação, os exemplares ficam só na Aquisição. O risco é o mesmo que a ADR-0024 aceitou para o aviso, mas aqui o efeito é maior (um exemplar físico fora da Circulação). O contorno neste projeto é cadastrar o exemplar pelo `register-copy` (spec 003 `[5.1]`), e a reentrega posterior o ignora. Outbox e reenvio ficam fora desta entrega (plano da spec 006, seção 4).
- Negativas: entre o `prepare` e o `afterCommit`, alguém pode cadastrar à mão um código que acabou de ser recebido, até em paralelo. O registro na Circulação o ignora (`insertCopyIfAbsent`: já existe), e o caso fica visível na auditoria (`copy.registered` sem `source: "acquisition"` para aquele código).
- Negativas: se a entrega do `CopiesReceived` falhar depois do `COMMIT` (a Circulação fora do ar, por exemplo), o recebimento não se desfaz e a resposta ao cliente é de sucesso: o mediador engole o erro do `afterCommit`, como já faz com o `CopyReturned` -> Avisos (ADR-0024). Ele repassa o erro ao gancho `onAfterCommitError`, e a composição da API o registra (`apps/api-node/src/after-commit-log.ts`): uma linha JSON no `stderr` com o caso de uso, o código do erro e a mensagem, sem dado pessoal. É esse registro que cumpre o "ficam registradas no log" da ADR-0024, que antes não valia na prática, e é por ele que se acha o exemplar que ficou só na Aquisição (por exemplo, a reserva promovida por uma devolução entre a leitura da fila e a gravação, que dá `version-conflict`). Não há outbox, que fica fora desta entrega. Como a reentrega é idempotente pelo código de barras, um job futuro ou uma reentrega manual do evento recupera o que ficou para trás; até lá, o contorno é o `register-copy`.
- Negativas: dois eventos anunciam reserva pronta (`CopyReturned` v1 e `NewCopyReserved` v1). Unificar os dois num `HoldReady` v1 mexeria nas specs 003 e 004 e fica fora desta entrega (plano da spec 006, seção 4); é um bom exemplo futuro de evolução de contrato publicado.
