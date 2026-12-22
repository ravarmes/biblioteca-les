# ADR-0031: Integração da Aquisição por eventos — `ExemplaresRecebidos` v1 para a Circulação e `ExemplarNovoReservado` v1 para os Avisos

- **Status**: Aceita (junto com a [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md), já implementada)
- **Data**: 2026-12-21

## Contexto e problema

A Aquisição deixa de ser só desenho e vira o módulo `aquisicao` (spec 006). No recebimento, a bibliotecária lê o código de barras de cada exemplar que chegou, e esse exemplar precisa virar um `Exemplar` da Circulação; se a obra tem fila de reserva, o primeiro da fila fica com ele e é avisado, como na devolução.

Três restrições já valem no repositório:

- Cada módulo tem schema e role próprios e não há transação entre schemas (ADR-0016). A Aquisição não pode gravar em `circulacao.exemplares`, nem a Circulação em `aquisicao.*`.
- O padrão para efeito em outro contexto é o evento publicado depois do `COMMIT`, entregue à fachada pública do consumidor e protegido por idempotência (ADR-0024, princípio III da constituição).
- O aviso de reserva pronta hoje sai do `ExemplarDevolvido` v1, emitido pela devolução e também pela expiração da reserva (`expirar-reserva`). O e-mail montado a partir dele diz que o exemplar "foi devolvido", e o quadro 07 da arquitetura já marca como ressalva que o `expirar-reserva` publique `ExemplarDevolvido` sem que nada tenha sido devolvido.

São duas perguntas: como o recebimento chega à Circulação, e como o aluno é avisado quando o exemplar novo atende a reserva dele.

## Opções consideradas

Para levar o recebimento à Circulação:

1. A Aquisição grava direto em `circulacao.exemplares`. Proibido pela ADR-0016: a role `mod_aquisicao` não tem acesso ao schema `circulacao`.
2. A Aquisição chama a Circulação no `prepare`, antes de gravar o recebimento. São duas transações em ordem invertida: se o recebimento falhar depois, sobram exemplares na Circulação sem recebimento que os explique.
3. A Aquisição grava o recebimento e, depois do `COMMIT`, publica `ExemplaresRecebidos` v1 para a `CirculacaoFacade`, que cadastra os exemplares numa transação própria, de forma idempotente pelo código de barras.

Para avisar o aluno:

- **a.** Reaproveitar o `ExemplarDevolvido` v1. Nenhum contrato muda, mas o nome do evento afirma uma devolução que não houve, e o e-mail diria "foi devolvido" de um exemplar recém-comprado.
- **b.** Criar um evento geral `ReservaPronta` v1 e migrar para ele a devolução e a expiração da reserva. É o desenho mais limpo, mas reabre as specs 003 e 004, já implementadas, e troca um contrato publicado que tem testes de aceite.
- **c.** Criar `ExemplarNovoReservado` v1 só para o exemplar novo, com a mesma chave de idempotência do aviso de devolução, e deixar o `ExemplarDevolvido` v1 como está.

## Decisão

Adotar a opção **3** para o recebimento e a opção **c** para o aviso.

1. **`ExemplaresRecebidos` v1** (Aquisição -> Circulação), contrato em `packages/contract`, esquema `.strict()`:
   `{ eventoId, versaoEsquema: 1, ocorridoEm, pedidoId, recebimentoId, exemplares: [{ obraId, codigoDeBarras }] }`, com 1 a 100 exemplares.
   - O agregado `Pedido` registra o evento de domínio `ExemplaresRecebidos` no momento em que aceita o recebimento; a fatia `receber-exemplares` o traduz para o contrato e agenda `ctx.afterCommit(() => circulacao.tratarExemplaresRecebidos(evento))`.
   - A dependência segue a direção da ADR-0024: o publicador chama a fachada pública do consumidor. A Aquisição importa só `circulacao/publico`; a Circulação não conhece a Aquisição.
2. **Cadastro idempotente na Circulação**: `CirculacaoFacade.tratarExemplaresRecebidos` só repassa o evento ao caso de uso `circulacao.cadastrar-exemplares-recebidos`, que o confere contra o contrato v1 no `prepare` (`validation-error` se estiver fora dele) e o roda numa transação `mod_circulacao`. Para cada exemplar, na ordem do evento, código já existente em `circulacao.exemplares` é ignorado; os demais são cadastrados e, se houver fila, atendem a reserva mais antiga ([ADR-0032](0032-exemplar-novo-atende-a-fila-de-reserva.md)). O evento inteiro é uma transação: se um exemplar falhar, nenhum fica cadastrado, e a reentrega cadastra todos.
   - Quem decide se o código já existe é o próprio `INSERT`: o repositório ganha `inserirExemplarSeAusente` (`INSERT … ON CONFLICT (codigo_de_barras) DO NOTHING RETURNING`), e o caso de uso ignora o exemplar quando nenhuma linha volta. Uma consulta prévia seguida de `INSERT` correria contra um cadastro manual do mesmo código em outra conexão; assim a promessa "código já existente é ignorado" vale também sob concorrência. Só o caminho do assinante usa `inserirExemplarSeAusente`: o cadastro manual (`cadastrar-exemplar`) segue com `inserirExemplar` e responde `409 codigo-de-barras-ja-cadastrado`.
3. **Código de barras conferido antes de gravar**: o `prepare` do recebimento pergunta à `CirculacaoFacade.buscarCodigosDeBarrasCadastrados(codigosDeBarras)` quais códigos já pertencem a exemplares e responde `409 /problems/codigo-de-barras-ja-cadastrado`; dentro da Aquisição, o índice único em `aquisicao.exemplares_recebidos` impede o mesmo código em dois recebimentos. A unicidade da ADR-0006 vale assim antes do evento sair, e não só depois.
4. **`ExemplarNovoReservado` v1** (Circulação -> Avisos), contrato em `packages/contract`, esquema `.strict()`:
   `{ eventoId, versaoEsquema: 1, ocorridoEm, exemplarId, codigoDeBarras, obraId, tituloObra, reservaAtendida: { reservaId, alunoId, matriculaAluno, emailDestinatario, expiraEm } }`. Diferente do `ExemplarDevolvido` v1, `reservaAtendida` nunca é `null`: o evento só sai quando um exemplar novo foi reservado para alguém, venha ele do recebimento ou do cadastro manual (ADR-0032).
   - Entregue no `afterCommit` do cadastro a `AvisosFacade.tratarExemplarNovoReservado(evento)`, que grava o despacho com `chaveDeIdempotencia = "res-" + reservaId`, a **mesma chave** do aviso de devolução. Uma reserva gera no máximo um e-mail, qualquer que seja o evento que a anunciou.
   - O texto do e-mail diz que um exemplar novo chegou à biblioteca e está reservado até o prazo.
5. O `ExemplarDevolvido` v1 não muda: continua saindo da devolução e da expiração da reserva, e os critérios das specs 003 e 004 continuam valendo.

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

## Consequências

- Positivas: a transação do recebimento não depende da Circulação nem dos Avisos; o nome de cada evento diz o que aconteceu no contexto que o publica; a reentrega de qualquer um dos dois eventos é segura (código de barras na Circulação, `res-<reservaId>` nos Avisos); nenhuma spec já implementada muda.
- Negativas: sem outbox, se o processo cair entre o `COMMIT` do recebimento e o cadastro na Circulação, os exemplares ficam só na Aquisição. O risco é o mesmo que a ADR-0024 aceitou para o aviso, mas aqui o efeito é maior (um exemplar físico fora da Circulação). O contorno neste projeto é cadastrar o exemplar pelo `cadastrar-exemplar` (spec 003 `[5.1]`), e a reentrega posterior o ignora. Outbox e reenvio ficam fora desta entrega (plano da spec 006, seção 4).
- Negativas: entre o `prepare` e o `afterCommit`, alguém pode cadastrar à mão um código que acabou de ser recebido, até em paralelo. O cadastro na Circulação o ignora (`inserirExemplarSeAusente`: já existe), e o caso fica visível na auditoria (`exemplar.cadastrado` sem `origem: "aquisicao"` para aquele código).
- Negativas: se a entrega do `ExemplaresRecebidos` falhar depois do `COMMIT` (a Circulação fora do ar, por exemplo), o recebimento não se desfaz e a resposta ao cliente é de sucesso: o mediador engole o erro do `afterCommit`, como já faz com o `ExemplarDevolvido` -> Avisos (ADR-0024). Ele repassa o erro ao gancho `onAfterCommitError`, e a composição da API o registra (`apps/api-node/src/after-commit-log.ts`): uma linha JSON no `stderr` com o caso de uso, o código do erro e a mensagem, sem dado pessoal. É esse registro que cumpre o "ficam registradas no log" da ADR-0024, que antes não valia na prática, e é por ele que se acha o exemplar que ficou só na Aquisição (por exemplo, a reserva promovida por uma devolução entre a leitura da fila e a gravação, que dá `version-conflict`). Não há outbox, que fica fora desta entrega. Como a reentrega é idempotente pelo código de barras, um job futuro ou uma reentrega manual do evento recupera o que ficou para trás; até lá, o contorno é o `cadastrar-exemplar`.
- Negativas: dois eventos anunciam reserva pronta (`ExemplarDevolvido` v1 e `ExemplarNovoReservado` v1). Unificar os dois num `ReservaPronta` v1 mexeria nas specs 003 e 004 e fica fora desta entrega (plano da spec 006, seção 4); é um bom exemplo futuro de evolução de contrato publicado.
