# Especificação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Pasta da fatia**: `specs/006-aquisicao-de-exemplares/`
**Data**: 2026-12-21
**Status**: Implementada
**Módulo(s)**: `aquisicao` (novo, subdomínio de suporte) · schema `aquisicao` (`mod_aquisicao`) · consome `acervo/publico` e `circulacao/publico` · altera `circulacao` (todo exemplar novo, recebido ou cadastrado, atende a fila de reserva) e `avisos` (aviso de exemplar novo)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Abrir pedido de compra a um fornecedor (`abrirPedido`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária informa o fornecedor e, por item, a obra (escolhida na busca do Acervo), a quantidade e o preço unitário (`POST /api/v1/aquisicao/pedidos` com `{ nomeFornecedor, itens: [{ obraId, quantidade, precoUnitarioCentavos }] }`).
2. No `prepare`, o sistema confere pela `AcervoFacade.buscarObrasPorIds` que toda obra já está catalogada no Acervo (`RN-09`).
3. Na transação (`mod_aquisicao`), o agregado `Pedido` nasce `"aberto"` com `versao = 1`, valida cada `ItemDoPedido` e calcula com o objeto de valor `Dinheiro` o total de cada item e do pedido, guardando só o `obraId` da obra (sem FK para `acervo`); grava `pedido.aberto` e devolve `201` com `Location`.

**Fluxos alternativos / exceções**:
- **1a.** Fornecedor vazio, lista de itens vazia, quantidade ou preço zero, negativo ou decimal, campo desconhecido -> `400 /problems/validation-error`.
- **2a.** Obra fora do Acervo -> `404 /problems/not-found`; a obra nova é catalogada antes, no Acervo (spec 002).

**Critérios de aceite**:

- **[1.1]** **Dado** uma bibliotecária e as obras `A` e `B` catalogadas no Acervo, **quando** envia `POST /api/v1/aquisicao/pedidos` com `nomeFornecedor: "  Livraria Central  "` e os itens `{ A, quantidade: 1, precoUnitarioCentavos: 8990 }` e `{ B, quantidade: 3, precoUnitarioCentavos: 4500 }`, **então** recebe `201` com `Location`, `situacao: "aberto"`, `versao: 1`, `nomeFornecedor: "Livraria Central"`, cada item com `quantidadeRecebida: 0` e `totalCentavos` `8990` e `13500`, `totalCentavos` do pedido `22490`, e `pedido.aberto` é auditado (`RN-09`).
- **[1.2]** **Dado** um item com `quantidade` `0`, negativa ou decimal, ou com `precoUnitarioCentavos` `0`, **quando** a bibliotecária tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando o campo (ex.: `itens[0].quantidade`) e nada é gravado; com `quantidade: 1` e `precoUnitarioCentavos: 1` (limite inferior) o pedido é aberto (`RN-09`).
- **[1.3]** **Dado** `nomeFornecedor` vazio ou só com espaços, ou a lista `itens` vazia, **quando** tenta abrir o pedido, **então** recebe `400 /problems/validation-error` apontando `nomeFornecedor` ou `itens`.
- **[1.4]** **Dado** um `obraId` com formato UUID válido que não existe no Acervo, **quando** tenta abrir o pedido com esse item (sozinho ou junto de obras existentes), **então** recebe `404 /problems/not-found` indicando a obra, e nenhum pedido nem item é gravado (`RN-09`).
- **[1.5]** **Dado** um aluno autenticado (`aluno`), **quando** chama qualquer rota de `/api/v1/aquisicao/*` (abrir, enviar, receber, cancelar, encerrar, listar ou detalhar), **então** recebe `403 /problems/forbidden`, `authz.denied` é auditado e nenhum pedido muda (`RN-09`, ADR-0010).

---

### História 2 — Enviar o pedido ao fornecedor (`enviarPedido`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`), com `POST /api/v1/aquisicao/pedidos/{pedidoId}/enviar` e `{ versao }`
**Critérios de aceite**:

- **[2.1]** **Dado** um pedido `"aberto"` com `versao: 1`, **quando** a bibliotecária envia `POST /api/v1/aquisicao/pedidos/{pedidoId}/enviar` com `{ versao: 1 }`, **então** recebe `200` com `situacao: "enviado"`, `enviadoEm` preenchido e `versao: 2`, e `pedido.enviado` é auditado (`RN-10`).
- **[2.2]** **Dado** um pedido em `"enviado"`, `"recebido-em-parte"`, `"recebido"` ou `"cancelado"`, **quando** tenta enviá-lo, **então** recebe `409 /problems/situacao-do-pedido-invalida` e o pedido não muda (`RN-10`).
- **[2.3]** **Dado** uma `versao` defasada, ou duas bibliotecárias enviando o mesmo pedido ao mesmo tempo com a mesma `versao`, **quando** enviam, **então** só uma vence (`200`) e a outra recebe `409 /problems/version-conflict` com `currentVersion` (ADR-0021).

---

### História 3 — Receber exemplares lendo o código de barras (`receberExemplares`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. Com a caixa do fornecedor no balcão, a bibliotecária escolhe o item de cada exemplar que chegou, lê o código de barras dele e confirma (`POST /api/v1/aquisicao/pedidos/{pedidoId}/recebimentos` com `{ versao, exemplares: [{ itemId, codigoDeBarras }] }`).
2. No `prepare`, o sistema normaliza os códigos (ADR-0006) e pergunta à `CirculacaoFacade.buscarCodigosDeBarrasCadastrados` se algum já pertence a um exemplar cadastrado (`RN-11`).
3. Na transação (`mod_aquisicao`), o agregado `Pedido` confere a `versao`, recusa pedido `"aberto"`, `"cancelado"` ou `"encerrado"`, soma os exemplares lidos ao `quantidadeRecebida` de cada item e **recusa o recebimento inteiro** se algum item passar do encomendado (`RN-11`); registra o `Recebimento` e o evento de domínio `ExemplaresRecebidos`, recalcula o estado (`"recebido-em-parte"` ou `"recebido"`) e grava `pedido.exemplares_recebidos`.
4. Depois do `COMMIT`, o `afterCommit` publica `ExemplaresRecebidos` v1 para a Circulação (História 4, `RN-12`); a resposta é `201` com o recebimento e o pedido.

**Fluxos alternativos / exceções**:
- **1a.** `exemplares` vazia ou com mais de 100 exemplares, ou código fora do padrão da ADR-0006 -> `400 /problems/validation-error`; `pedidoId` inexistente ou `itemId` de outro pedido -> `404 /problems/not-found`.

**Por que esta prioridade**: materializa a invariante do agregado ("nunca recebe mais do que encomendou") e a fronteira entre dois contextos: o recebimento fecha numa transação, e o cadastro na Circulação acontece depois, em outra.

**Critérios de aceite**:

- **[3.1]** **Dado** um pedido `"enviado"` com o item `A` (`quantidade: 3`) e o item `B` (`quantidade: 1`), **quando** a bibliotecária confirma o recebimento de 2 exemplares de `A` com os códigos `" ab-0001 "` e `"AB-0002"`, **então** recebe `201`, o item `A` fica com `quantidadeRecebida: 2` e `saldo: 1`, o item `B` com `quantidadeRecebida: 0`, o pedido passa a `"recebido-em-parte"` com `versao + 1`, os códigos são gravados normalizados (`"AB-0001"`, `"AB-0002"`), `pedido.exemplares_recebidos` é auditado e, após o `COMMIT`, `ExemplaresRecebidos` v1 é entregue à `CirculacaoFacade` com os 2 códigos e o `obraId` de `A` (`RN-11`, `RN-12`).
- **[3.2]** **Dado** o pedido de `[3.1]` (falta exatamente 1 exemplar de `A` e 1 de `B`), **quando** a bibliotecária recebe exatamente o que falta, um de cada, **então** os dois itens ficam com `saldo: 0` e o pedido passa a `"recebido"` (`RN-10`, `RN-11`).
- **[3.3]** **Dado** um item com 1 exemplar faltando, **quando** a confirmação traz 2 exemplares desse item (um a mais do que falta), **então** recebe `409 /problems/recebimento-excede-pedido` e nada é gravado, nem o exemplar que caberia: `quantidadeRecebida`, `versao` e os códigos gravados não mudam e nenhum evento é publicado; num pedido `"recebido"`, qualquer novo exemplar recebe o mesmo `409` (`RN-11`).
- **[3.4]** **Dado** um pedido `"aberto"` (ainda não enviado) ou `"cancelado"`, **quando** a bibliotecária tenta receber exemplares, **então** recebe `409 /problems/situacao-do-pedido-invalida` e nada é gravado (`RN-10`).
- **[3.5]** **Dado** um código de barras já recebido em outro recebimento (deste ou de outro pedido) ou já cadastrado como exemplar na Circulação, **quando** a bibliotecária o lê num recebimento, **então** recebe `409 /problems/codigo-de-barras-ja-cadastrado` e nada é gravado; o mesmo código lido duas vezes na mesma confirmação recebe `400 /problems/validation-error` (ADR-0006, `RN-11`).
- **[3.6]** **Dado** um item com 1 exemplar faltando e duas bibliotecárias confirmando ao mesmo tempo, com a mesma `versao`, o recebimento de 1 exemplar desse item (códigos diferentes), **quando** as duas requisições chegam em paralelo, **então** só uma vence (`201`) e a outra recebe `409 /problems/version-conflict`; o `quantidadeRecebida` nunca passa da `quantidade`, garantido também pelo `CHECK` do banco (`RN-11`, ADR-0021).
- **[3.7]** **Dado** uma falha simulada ao gravar os códigos do recebimento, **quando** a transação aborta antes do `COMMIT`, **então** o pedido, os itens e os códigos ficam como estavam e a `CirculacaoFacade` não é chamada (`RN-12`).

---

### História 4 — Cadastrar na Circulação os exemplares recebidos e atender a fila de reserva (`cadastrarExemplaresRecebidos`) (Prioridade: P1)

**Ator**: Sistema (pós-`COMMIT` da Aquisição)
**Fluxo principal (Cockpit)**:
1. A `CirculacaoFacade.tratarExemplaresRecebidos(evento)` valida o `ExemplaresRecebidos` v1 e executa `circulacao.cadastrar-exemplares-recebidos` numa transação própria (`mod_circulacao`); o `prepare` lê os títulos das obras pela `AcervoFacade`.
2. Para cada exemplar, na ordem do evento: código já existente em `circulacao.exemplares` é ignorado (idempotência, ADR-0006); senão, havendo reserva `"aguardando"` na obra, o `Exemplar` nasce `"reservado"`, a reserva mais antiga (FIFO) passa a `"pronta"` com prazo de 3 dias e o `afterCommit` publica `ExemplarNovoReservado` v1 para Avisos (`RN-13`); sem reserva, o `Exemplar` nasce `"disponivel"`. Cada exemplar cadastrado grava `exemplar.cadastrado` com `origem: "aquisicao"`, `pedidoId`, `recebimentoId` e `reservaAtendidaId`.

**Critérios de aceite**:

- **[4.1]** **Dado** uma obra sem reserva `"aguardando"`, **quando** `ExemplaresRecebidos` v1 com 2 exemplares dessa obra é entregue à `CirculacaoFacade`, **então** a Circulação cadastra 2 `Exemplar` `"disponivel"` com os códigos recebidos e o `obraId` da obra, audita `exemplar.cadastrado` com `origem: "aquisicao"` para cada um, e nenhum aviso é emitido (`RN-12`).
- **[4.2]** **Dado** uma obra com as reservas `"aguardando"` dos alunos `A` (mais antiga) e `B`, **quando** chega 1 exemplar dessa obra, **então** o `Exemplar` nasce `"reservado"`, a `Reserva` de `A` passa a `"pronta"` com `exemplarAtribuidoId` do exemplar novo e `expiraEm` exatamente 3 dias depois do cadastro, a `Reserva` de `B` continua `"aguardando"`, e após o `COMMIT` `ExemplarNovoReservado` v1 é entregue à `AvisosFacade` para `A` (`RN-07`, `RN-13`).
- **[4.3]** **Dado** uma obra com 1 reserva `"aguardando"` (`A`), **quando** chegam 2 exemplares dela no mesmo evento, **então** o primeiro exemplar (na ordem do evento) nasce `"reservado"` para `A` e o segundo nasce `"disponivel"`; **e dado** 3 reservas `"aguardando"` e 2 exemplares, as duas reservas mais antigas passam a `"pronta"`, cada uma com um exemplar, e a terceira continua `"aguardando"` (`RN-13`).
- **[4.4]** **Dado** um evento `ExemplaresRecebidos` v1 já processado, **quando** o mesmo evento é entregue de novo (ou chega outro evento com um código já cadastrado na Circulação), **então** nenhum `Exemplar` é duplicado, nenhuma `Reserva` muda e a `AvisosFacade` não é chamada para os códigos já cadastrados (idempotência pelo código de barras, ADR-0006, `RN-12`).
- **[4.5]** **Dado** um evento com `versaoEsquema: 2` ou com campo fora do contrato, **quando** entregue à `CirculacaoFacade`, **então** é rejeitado com `validation-error` e nada é gravado.
- **[4.6]** **Dado** um evento com 2 exemplares e uma falha simulada ao gravar o segundo, **quando** a transação aborta, **então** nenhum dos dois exemplares fica cadastrado, nenhuma `Reserva` muda e a `AvisosFacade` não é chamada; a reentrega do mesmo evento cadastra os dois (`RN-12`).

---

### História 5 — Avisar o aluno de que um exemplar novo foi reservado para ele (`enviarAvisoDeExemplarNovo`) (Prioridade: P1)

**Ator**: Sistema (pós-`COMMIT` da Circulação)
**Fluxo principal (Cockpit)**:
1. A `AvisosFacade.tratarExemplarNovoReservado(evento)` recebe o `ExemplarNovoReservado` v1 e usa `chaveDeIdempotencia = "res-" + reservaId`, a mesma chave do aviso de devolução (ADR-0024): uma reserva gera no máximo um e-mail, venha de onde vier o aviso. Numa transação `mod_avisos`, grava o despacho com `ON CONFLICT (chave_de_idempotencia) DO NOTHING`; na primeira vez envia o e-mail, que diz que **um exemplar novo chegou** (não que foi devolvido), e audita `aviso.enviado`; na repetição, devolve `"ignorado"`.

**Critérios de aceite**:

- **[5.1]** **Dado** um evento `ExemplarNovoReservado` v1, **quando** entregue pela primeira vez à `AvisosFacade`, **então** grava em `avisos.envios` um registro com `chave_de_idempotencia = "res-" + reservaId` e `situacao = "enviado"`, chama o `EnvioDeEmailPort` uma vez com assunto e corpo em `pt-BR` que trazem o título da obra, o código do exemplar, o prazo de retirada e a informação de que o exemplar é novo, e audita `aviso.enviado` (`RN-13`).
- **[5.2]** **Dado** o mesmo `reservaId` já avisado, **quando** o evento é reprocessado (mesmo com outro `eventoId`), **então** não envia novo e-mail (`situacao: "ignorado"`) e o total de envios continua `1` (ADR-0024).
- **[5.3]** **Dado** a obra `X` com 1 exemplar emprestado ao aluno `C`, as reservas `"aguardando"` de `A` e `B` e um pedido `"enviado"` com 1 exemplar de `X`, **quando** a bibliotecária confirma o recebimento desse exemplar pela API, **então**, de ponta a ponta, `A` passa a ter exatamente 1 aviso em `GET /api/v1/avisos` e a reserva `"pronta"` com o código do exemplar em `GET /api/v1/circulacao/alunos/{matricula}/resumo`, e `B` não recebe aviso (`RN-12`, `RN-13`).

---

### História 6 — Cancelar pedido antes do primeiro recebimento (`cancelarPedido`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`), com `POST /api/v1/aquisicao/pedidos/{pedidoId}/cancelar` e `{ versao }`
**Critérios de aceite**:

- **[6.1]** **Dado** um pedido `"aberto"` ou `"enviado"`, **quando** a bibliotecária envia `POST /api/v1/aquisicao/pedidos/{pedidoId}/cancelar` com a `versao` atual, **então** recebe `200` com `situacao: "cancelado"`, `canceladoEm` preenchido e `versao + 1`, e `pedido.cancelado` é auditado (`RN-10`).
- **[6.2]** **Dado** um pedido `"recebido-em-parte"` (já recebeu o primeiro exemplar) ou `"recebido"`, **quando** a bibliotecária tenta cancelá-lo, **então** recebe `409 /problems/situacao-do-pedido-invalida` e o pedido não muda (`RN-10`).
- **[6.3]** **Dado** um pedido `"cancelado"`, **quando** a bibliotecária tenta cancelá-lo de novo, enviá-lo ou receber exemplares nele, **então** recebe `409 /problems/situacao-do-pedido-invalida`; e com `versao` defasada num pedido cancelável recebe `409 /problems/version-conflict` com `currentVersion` (`RN-10`, ADR-0021).

---

### História 7 — Consultar pedidos de compra e tela da bibliotecária (`listarPedidos`, `consultarPedido`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`), na tela "Aquisições" ou em `GET /api/v1/aquisicao/pedidos` (filtro `situacao`, `limit` e `cursor`, ADR-0020); os títulos das obras vêm da `AcervoFacade`, sem cópia no schema `aquisicao`.
**Critérios de aceite**:

- **[7.1]** **Dado** pedidos em estados diferentes, **quando** a bibliotecária chama `GET /api/v1/aquisicao/pedidos?situacao=enviado`, **então** recebe só os pedidos `"enviado"`, em ordem `id DESC`; percorrendo as páginas por `nextCursor`, recebe cada pedido uma única vez e a última página traz `nextCursor: null`; `limit` fora de `1..100` ou `cursor` inválido -> `400 /problems/validation-error`.
- **[7.2]** **Dado** um pedido com dois recebimentos, **quando** a bibliotecária chama `GET /api/v1/aquisicao/pedidos/{pedidoId}`, **então** recebe `200` com cada item trazendo o título da obra vindo do Acervo, `quantidade`, `quantidadeRecebida`, `saldo`, `precoUnitarioCentavos` e `totalCentavos`, e a lista de recebimentos com `recebidoEm` e os códigos lidos; `pedidoId` UUID válido inexistente -> `404 /problems/not-found`.
- **[7.3]** **Dado** a tela React "Aquisições" (`/aquisicoes`), **quando** usada no navegador pela bibliotecária, **então** ela abre um pedido escolhendo obras do catálogo e informando quantidade e preço em reais (R\$), envia, cancela e recebe exemplares lendo os códigos um a um, vendo por item quanto falta, e vê em `pt-BR` as recusas de recebimento acima do pedido, código repetido, estado inválido e conflito de versão (com o componente `VersionConflict`); o aluno não vê o item "Aquisições" no menu e, se abrir a rota, vê "Esta área é exclusiva da bibliotecária." (`RN-09`).

---

### História 8 — Encerrar pedido recebido em parte (`encerrarPedido`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`), quando o fornecedor não vai completar o pedido, com `POST /api/v1/aquisicao/pedidos/{pedidoId}/encerrar` e `{ versao }`
**Critérios de aceite**:

- **[8.1]** **Dado** um pedido `"recebido-em-parte"` em que o item `A` recebeu 2 de 3 exemplares, **quando** a bibliotecária envia `POST /api/v1/aquisicao/pedidos/{pedidoId}/encerrar` com a `versao` atual, **então** recebe `200` com `situacao: "encerrado"`, `encerradoEm` preenchido e `versao + 1`; o item `A` mantém `quantidadeRecebida: 2` e o saldo de 1 exemplar fica como não entregue (`saldo: 1`); os exemplares já cadastrados na Circulação não mudam, nenhum evento é publicado e `pedido.encerrado` é auditado (`RN-14`).
- **[8.2]** **Dado** um pedido `"aberto"`, `"enviado"`, `"recebido"` ou `"cancelado"`, **quando** a bibliotecária tenta encerrá-lo, **então** recebe `409 /problems/situacao-do-pedido-invalida` e o pedido não muda; com `versao` defasada num pedido `"recebido-em-parte"`, recebe `409 /problems/version-conflict` com `currentVersion` (`RN-14`, ADR-0021).
- **[8.3]** **Dado** um pedido `"encerrado"`, **quando** a bibliotecária tenta receber exemplares nele, enviá-lo, cancelá-lo ou encerrá-lo de novo, **então** recebe `409 /problems/situacao-do-pedido-invalida` e nada é gravado (`RN-10`, `RN-14`).
- **[8.4]** **Dado** a tela "Aquisições", **quando** a bibliotecária abre um pedido `"recebido-em-parte"`, **então** vê a ação "Encerrar pedido", que não aparece nos outros estados; depois de encerrar, o pedido aparece como "Encerrado" e cada item mostra o saldo como "não entregue" (`RN-14`).

---

### História 9 — Cadastrar exemplar à mão também atende a fila de reserva (`cadastrarExemplar`, alterado) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`), com `POST /api/v1/circulacao/exemplares` (spec 003 `[5.1]`), por exemplo ao incorporar uma doação
**Critérios de aceite**:

- **[9.1]** **Dado** uma obra com 1 exemplar emprestado ao aluno `C` e as reservas `"aguardando"` de `A` (mais antiga) e `B`, **quando** a bibliotecária cadastra um exemplar novo dessa obra em `POST /api/v1/circulacao/exemplares`, **então** recebe `201` com o `Exemplar` em `"reservado"`; a `Reserva` de `A` passa a `"pronta"` com `exemplarAtribuidoId` do exemplar e `expiraEm` 3 dias depois, a de `B` continua `"aguardando"`, `exemplar.cadastrado` é auditado com `reservaAtendidaId`, e após o `COMMIT` `ExemplarNovoReservado` v1 é entregue à `AvisosFacade` para `A` (`RN-13`, ADR-0032).
- **[9.2]** **Dado** uma obra sem reserva `"aguardando"`, **quando** a bibliotecária cadastra um exemplar, **então** ele nasce `"disponivel"` e nenhum aviso é emitido, como na spec 003 `[5.1]`; código repetido continua `409 /problems/codigo-de-barras-ja-cadastrado` e `obraId` inexistente, `404 /problems/not-found` (`RN-13`).

### História 10 — Relatório de compras por fornecedor (`relatarComprasPorFornecedor`) (Prioridade: P3)

**Ator**: Bibliotecária (`bibliotecaria`)
**Alteração**: história acrescentada em 29/12/2026 ([ADR-0036](../../docs/adr/0036-relatorios-como-fatias-de-leitura.md)). No CASE é o `UC29`.
**A pergunta que ele responde**: quanto foi pedido a cada fornecedor no período, e quanto já chegou?
**Fluxo principal (Cockpit)**:
1. A bibliotecária escolhe o relatório, o período e, se quiser, a situação do pedido (`GET /api/v1/aquisicao/relatorios/compras-por-fornecedor?dataInicio&dataTermino&situacao`).
2. O sistema soma os pedidos abertos no período e mostra uma linha por fornecedor, com pedidos, exemplares encomendados e recebidos e os dois valores, e no fim os totais.

**Critérios de aceite** (as validações do período são as do `[9.4]` da spec 003):

- **[10.1]** **Dado** pedidos a vários fornecedores no período, **quando** a bibliotecária pede o relatório, **então** vê uma linha por fornecedor com pedidos, exemplares encomendados, exemplares recebidos, valor encomendado e valor recebido, do maior ao menor valor encomendado (empate, pelo nome), e os totais são a soma das linhas.
- **[10.2]** **Dado** o filtro de situação, **quando** ela pede o relatório, **então** só os pedidos nessa situação são contados; e um pedido `"cancelado"` não é contado nunca, com ou sem filtro.
- **[10.3]** **Dado** um período, **quando** ela pede o relatório, **então** conta a data em que o pedido foi aberto, incluindo os dois dias das pontas; um aluno recebe `403 /problems/forbidden`.
- **[10.4]** **Dado** a tela "Relatórios", **quando** a bibliotecária escolhe este relatório, **então** os valores aparecem em reais e o filtro não oferece `"cancelado"`.

### Casos de borda

- Quantidade e preço `0` recusados e `1` aceitos -> `[1.2]`; obra fora do Acervo -> `[1.4]`; papel diferente de `bibliotecaria` -> `[1.5]`.
- Receber exatamente o que falta e um exemplar a mais do que falta -> `[3.2]`, `[3.3]`; cancelar depois do primeiro recebimento -> `[6.2]`; encerrar fora de `"recebido-em-parte"` e receber em pedido encerrado -> `[8.2]`, `[8.3]`.
- Código repetido no corpo (`400`), já recebido ou já na Circulação (`409`), reentrega do evento -> `[3.5]`, `[4.4]`; código com espaços e minúsculas gravado normalizado -> `[3.1]`.
- Dois recebimentos concorrentes, com o `CHECK (quantidade_recebida <= quantidade)` como segunda barreira -> `[3.6]`; falha antes do `COMMIT` em cada contexto -> `[3.7]`, `[4.6]`.
- Mais exemplares que reservas e mais reservas que exemplares no mesmo evento -> `[4.3]`. Obra sem exemplar em circulação não tem fila (o `reservar-obra` da spec 003 recusa com `situacao-do-exemplar-invalida` e continua assim, por decisão do autor): todo exemplar novo dela nasce `"disponivel"` -> `[4.1]`, `[9.2]`.
- Relógio injetado (`ClockPort`) para `enviadoEm`, `canceladoEm`, `encerradoEm` e o prazo de 3 dias -> `[2.1]`, `[4.2]`, `[6.1]`, `[8.1]`, `[9.1]`; transições proibidas do `Pedido` testadas no domínio, sem banco -> `[2.2]`, `[3.4]`, `[6.2]`, `[6.3]`, `[8.2]`, `[8.3]`.

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato HTTP em `contracts/openapi/paths/aquisicao.yaml` (sete rotas sob `/api/v1/aquisicao/pedidos` e a do relatório, todas só para `bibliotecaria`); dinheiro em centavos inteiros (`precoUnitarioCentavos`, `totalCentavos`); problemas novos `409 /problems/situacao-do-pedido-invalida` e `409 /problems/recebimento-excede-pedido`.
- Na Circulação, `POST /api/v1/circulacao/exemplares` passa a responder `201` com `situacao: "reservado"` quando há fila (descrição do `201` em `contracts/openapi/paths/circulacao.yaml`); o esquema `Exemplar` não muda.
- Tabelas `aquisicao.*` e role `mod_aquisicao` em `contracts/db/migrations/0007_aquisicao.sql`, sem FK para `acervo` nem `circulacao`.
- Contratos de evento versionados em `packages/contract`, entregues depois do `COMMIT` do publicador ([ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md)):
  - `ExemplaresRecebidosEventV1` (Aquisição -> `CirculacaoFacade.tratarExemplaresRecebidos`): `{ eventoId, versaoEsquema: 1, ocorridoEm, pedidoId, recebimentoId, exemplares: [{ obraId, codigoDeBarras }] }`, idempotente pelo código de barras.
  - `ExemplarNovoReservadoEventV1` (Circulação -> `AvisosFacade.tratarExemplarNovoReservado`): `{ eventoId, versaoEsquema: 1, ocorridoEm, exemplarId, codigoDeBarras, obraId, tituloObra, reservaAtendida: { reservaId, alunoId, matriculaAluno, emailDestinatario, expiraEm } }`, idempotente por `res-<reservaId>`, como o `ExemplarDevolvidoEventV1`, que não muda.

### Regras de negócio, Auditoria e Telemetria

| Regra | Enunciado |
|---|---|
| **RN-09** | Só a bibliotecária abre e opera pedidos de compra. O pedido é feito a um fornecedor e tem ao menos um item; cada item (`ItemDoPedido`) aponta uma obra já catalogada no Acervo (conferida pela `AcervoFacade`), uma quantidade inteira ≥ 1 e um preço unitário em centavos ≥ 1. Obra nova é catalogada antes, no Acervo. |
| **RN-10** | Estados do pedido: `aberto` -> `enviado` -> `recebido-em-parte` -> `recebido`, e `recebido-em-parte` -> `encerrado` (`RN-14`). O cancelamento (`cancelado`) só é aceito em `aberto` ou `enviado`, isto é, antes do primeiro recebimento. `recebido`, `cancelado` e `encerrado` são finais. |
| **RN-11** | No recebimento, cada exemplar é identificado pelo código de barras lido no balcão, único em todo o acervo físico (ADR-0006). Pedido aberto (ainda não enviado), cancelado ou encerrado não recebe exemplar, e a quantidade recebida de um item nunca passa da encomendada: o recebimento que passaria é recusado inteiro (invariante do agregado `Pedido`). Num pedido `recebido` nada falta, então qualquer exemplar a mais é recusado por essa invariante. |
| **RN-12** | Os exemplares recebidos são cadastrados na Circulação depois do `COMMIT` da Aquisição, pelo evento `ExemplaresRecebidos` v1, numa transação da Circulação; o cadastro é idempotente pelo código de barras. |
| **RN-13** | Todo exemplar novo, recebido de um pedido ou cadastrado à mão (spec 003 `[5.1]`), de obra com fila de reserva vai para a reserva `aguardando` mais antiga (FIFO): nasce `reservado`, a reserva passa a `pronta` com a janela de 3 dias para retirada, e o aluno é avisado por e-mail idempotente, como na devolução (`RN-07`, `RN-08`). |
| **RN-14** | Pedido recebido em parte que o fornecedor não vai completar pode ser encerrado pela bibliotecária: passa a `encerrado`, os exemplares que já chegaram ficam como estão (na Aquisição e na Circulação) e o saldo de cada item passa a ser não entregue. Nada é estornado. |

```mermaid
stateDiagram-v2
  [*] --> aberto : abrir pedido [bibliotecária, obras no Acervo]
  aberto --> enviado : enviar ao fornecedor
  aberto --> cancelado : cancelar
  enviado --> cancelado : cancelar [nenhum exemplar recebido]
  enviado --> recebido_em_parte : receber [ainda falta exemplar]
  enviado --> recebido : receber [nada falta]
  recebido_em_parte --> recebido_em_parte : receber [ainda falta exemplar]
  recebido_em_parte --> recebido : receber [nada falta]
  recebido_em_parte --> encerrado : encerrar [saldo não entregue]
  recebido --> [*]
  cancelado --> [*]
  encerrado --> [*]
```

> No código (ADR-0033), `SituacaoDoPedido` é `"aberto" | "enviado" | "recebido-em-parte" | "recebido" | "cancelado" | "encerrado"`; o Mermaid não aceita hífen no nome do estado. Na Circulação, a máquina do `Exemplar` ganha a entrada `[*] --> reservado` para todo exemplar novo de obra com fila, e `disponivel -> reservado` continua proibida ([ADR-0032](../../docs/adr/0032-exemplar-novo-atende-a-fila-de-reserva.md)).

- Auditoria: `pedido.aberto`, `pedido.enviado`, `pedido.cancelado`, `pedido.encerrado`, `pedido.exemplares_recebidos`; `exemplar.cadastrado` com `reservaAtendidaId` (e `origem: "aquisicao"` no recebimento); `aviso.enviado`; `authz.denied`. Telemetria com `pedido.id` e `recebimento.id`, sem nome do fornecedor nem e-mail do aluno.

## Critérios de sucesso *(obrigatório)*

- **CS-001**: Todos os critérios `[1.1]` a `[10.4]` verificados por testes automatizados, um teste por critério com o número no nome, e mutação ≥ 80% no domínio e nas fatias de `aquisicao` e nas partes alteradas de `circulacao` e `avisos`.
- **CS-002**: "Nunca recebe mais do que encomendou" provado no agregado, no `CHECK` do banco e sob concorrência real no PGlite (`[3.3]`, `[3.6]`).
- **CS-003**: Um exemplar novo (recebido ou cadastrado) de obra com fila gera exatamente 1 e-mail para o primeiro da fila, também com o evento reentregue (`[4.4]`, `[5.2]`, `[5.3]`, `[9.1]`).
- **CS-004**: `deps:check` aceita a Aquisição importando só `acervo/publico` e `circulacao/publico`, e a role `mod_aquisicao` recebe `permission denied` em `circulacao.exemplares` e `acervo.obras`.

## Fora do escopo

- Catalogar obra nova a partir do pedido: a obra entra antes, pelo Acervo (spec 002).
- Cadastro de fornecedores, orçamento, nota fiscal, pagamento ao fornecedor, exemplar avariado, devolução ao fornecedor e estorno do saldo de pedido encerrado.
- Agrupar grafias diferentes do mesmo fornecedor no relatório: sem cadastro de fornecedores, cada nome escrito é uma linha.
- Tela da Aquisição para o aluno (ele só é avisado quando o exemplar novo atende a reserva dele). Modo separado (`/internal/v1/*`) para a Aquisição e a `CirculacaoFacade`, e outbox persistente entre os contextos (plano, seção 4).
