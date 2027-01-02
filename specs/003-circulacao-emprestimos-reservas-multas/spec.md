# Especificação: Circulação — Empréstimos, Devoluções, Reservas e Multas

**Pasta da fatia**: `specs/003-circulacao-emprestimos-reservas-multas/`
**Data**: 2026-11-10
**Status**: Implementada
**Módulo(s)**: `circulacao` (domínio essencial) · consome `acervo/publico`, `avisos/publico` · schema `circulacao` (`mod_circulacao`)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Inserir empréstimo no balcão (`inserirEmprestimo`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária lê no balcão a matrícula do aluno e o código de barras do exemplar (`POST /api/v1/circulacao/emprestimos`).
2. Na etapa `prepare` (antes da transação), o sistema consulta a **Secretaria Acadêmica** via camada anticorrupção (ACL), traduzindo `{ ra, nome_civil, sit_matricula, cod_curso, email_institucional }` para o objeto do domínio `AlunoDaSecretaria` (`RN-06`), e consulta a tabela `dias_letivos` no **Calendário Acadêmico** (Conformista) para calcular a data de vencimento em **14 dias letivos** (`RN-05`).
3. Na transação única (`mod_circulacao`), sincroniza os dados locais do aluno em `circulacao.alunos`, verifica se o aluno não possui multa pendente (`RN-01`), se está abaixo do limite de 3 empréstimos ativos (`RN-02`) e se o exemplar está `disponivel` (`RN-07`), mantendo apenas os IDs (`alunoId`, `exemplarId`): a obra é a do exemplar, que guarda o `obraId` sem FK para `acervo` (`RN-03`).
4. Cria o `Emprestimo` com situação `"ativo"`, transiciona o `Exemplar` para `"emprestado"` com incremento de `versao`, grava `emprestimo.criado` em `auditoria.eventos` e devolve HTTP `201` com `Location`.

**Fluxos alternativos / exceções**:
- **1a.** Usuário com papel `aluno` tenta efetuar empréstimo -> `403 /problems/forbidden`.
- **2a.** Matrícula não localizada na Secretaria -> `404 /problems/not-found`; situação diferente de `"MATRICULADO"` (`TRANCADO`, `CANCELADO`, `CONCLUIDO`) -> `409 /problems/matricula-inativa`.
- **3a.** Aluno possui multa pendente -> `409 /problems/multa-pendente`.
- **3b.** Aluno já possui 3 empréstimos ativos -> `409 /problems/limite-de-emprestimos-atingido`.
- **3c.** Exemplar inexistente -> `404 /problems/not-found`; exemplar em `"emprestado"`, `"reservado"` ou `"baixado"` -> `409 /problems/situacao-do-exemplar-invalida`.

**Por que esta prioridade**: é a operação central da biblioteca que conecta ACL (Secretaria), Conformista (Calendário) e invariantes do agregado `Aluno`/`Exemplar`.
**Teste independente**: emprestar 3 exemplares a um aluno matriculado, confirmar que o vencimento pula finais de semana/feriados conforme `dias_letivos`, bloquear o 4º exemplar com `limite-de-emprestimos-atingido`, bloquear aluno trancado com `matricula-inativa` e bloquear aluno com multa pendente.

**Critérios de aceite**:

- **[1.1]** **Dado** uma bibliotecária, um exemplar `disponivel` e um aluno `"MATRICULADO"` sem multas e com menos de 3 empréstimos ativos, **quando** envia `POST /api/v1/circulacao/emprestimos`, **então** recebe `201` com o empréstimo (`situacao: "ativo"`, `dataPrevista` exatamente no 14º dia letivo após a data do empréstimo), o exemplar passa a `"emprestado"` e `emprestimo.criado` é auditado.
- **[1.2]** **Dado** um aluno com 3 empréstimos `"ativo"`, **quando** tenta emprestar o 4º exemplar, **então** recebe `409 /problems/limite-de-emprestimos-atingido` e nada muda (`RN-02`).
- **[1.3]** **Dado** um exemplar no estado `"emprestado"`, `"reservado"` ou `"baixado"`, **quando** tenta emprestar, **então** recebe `409 /problems/situacao-do-exemplar-invalida` (`RN-07`).
- **[1.4]** **Dado** um aluno com multa `"pendente"`, **quando** tenta emprestar, **então** recebe `409 /problems/multa-pendente` (`RN-01`).
- **[1.5]** **Dado** um aluno cuja situação na Secretaria é `"TRANCADO"`, `"CANCELADO"` ou `"CONCLUIDO"`, **quando** tenta emprestar, **então** recebe `409 /problems/matricula-inativa` sem criar registro em `circulacao.alunos` (`RN-06`).
- **[1.6]** **Dado** duas bibliotecárias tentando emprestar exatamente o mesmo exemplar simultaneamente, **quando** enviam em paralelo, **então** apenas uma vence (`201`) e a outra recebe `409` sem duplicar empréstimo ativo (`UNIQUE emprestimos_um_ativo_por_exemplar_idx` + `versao`).

---

### História 2 — Inserir devolução com multa atômica e atendimento da fila (`inserirDevolucao`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária lê o código de barras do exemplar devolvido (`POST /api/v1/circulacao/devolucoes`).
2. No `prepare` (fora da transação de Circulação), o Mediador lê o título da obra pela `AcervoFacade`.
3. Dentro da mesma transação (`mod_circulacao`), o handler fecha o `Emprestimo` (`situacao: "devolvido"`, `dataDevolucao`), calcula os dias em atraso (`dataPrevista` até `dataDevolucao`):
   - o valor diário vigente vem de `circulacao.tabelas_de_multa` (História 7, ADR-0007), lido na própria transação;
   - se houver atraso (`diasDeAtraso > 0`), cria `Multa` (`diasDeAtraso * valorDiarioCentavos`, `situacao: "pendente"`) na **mesma transação** (`RN-08`).
4. Verifica na tabela `circulacao.reservas` se existe reserva `"aguardando"` mais antiga na fila FIFO dessa `obraId`:
   - **se houver reserva aguardando**: a `Reserva` passa a `"pronta"` (`exemplarAtribuidoId = exemplar.id`, `expiraEm = dataDevolucao + 3 dias`), o `Exemplar` passa a `"reservado"` (`RN-07`), e é registrado um `afterCommit` emitindo `ExemplarDevolvido` v1 para `AvisosFacade`;
   - **se não houver reserva**: o `Exemplar` volta para `"disponivel"`.
5. Grava `exemplar.devolvido` (e eventuais mudanças em multa/reserva) em `auditoria.eventos` junto com o `COMMIT`.

**Fluxos alternativos / exceções**:
- **1a.** Exemplar inexistente -> `404 /problems/not-found`; exemplar que não está `"emprestado"` -> `409 /problems/sem-emprestimo-ativo`.
- **3a.** Falha simulada ao gravar a multa após fechar o empréstimo -> toda a transação sofre `ROLLBACK`, mantendo empréstimo ativo e exemplar `"emprestado"` (`RN-08`).

**Por que esta prioridade**: é a fatia didática destacada no Capítulo 3 do curso LES (três critérios essenciais no núcleo: sem atraso e sem reserva, com atraso gera multa atômica, com reserva dispara evento).
**Teste independente**: devolver em dia sem reserva (`Exemplar -> disponivel`), devolver com 3 dias de atraso verificando `Multa` de R\$ 3,00 na mesma tx e multa em 2º valor após `PATCH /circulacao/tabela-de-multa`, devolver exemplar de obra com reserva `"aguardando"` verificando `Reserva -> pronta`, `Exemplar -> reservado` e disparo de `ExemplarDevolvido` v1 pós-commit.

**Critérios de aceite**:

- **[2.1]** **Dado** exemplar `"emprestado"` devolvido até a `dataPrevista` e sem reserva aguardando, **quando** chama `POST /api/v1/circulacao/devolucoes`, **então** fecha o empréstimo, o exemplar passa a `"disponivel"`, `multa` é `null` e `reservaAtendida` é `null`.
- **[2.2]** **Dado** exemplar `"emprestado"` devolvido após a `dataPrevista`, **quando** devolve, **então** fecha o empréstimo e grava na **mesma transação** a `Multa` pendente com `valorCentavos = diasDeAtraso * valorDiarioCentavos` vigente em `TabelaDeMulta` (`RN-04`, `RN-05`, `RN-08`). Se houver erro ao gravar a multa, faz rollback completo do empréstimo e do exemplar.
- **[2.3]** **Dado** obra com reserva `"aguardando"` na fila FIFO, **quando** o exemplar é devolvido, **então** a primeira `Reserva` da fila passa a `"pronta"` com `exemplarAtribuidoId` e `expiraEm` em 3 dias, o `Exemplar` passa a `"reservado"`, e após o `COMMIT` o evento `ExemplarDevolvido` v1 é entregue à fachada de Avisos (`RN-07`).
- **[2.4]** **Dado** exemplar em `"disponivel"`, `"reservado"` ou `"baixado"`, **quando** tenta devolver, **então** recebe `409 /problems/sem-emprestimo-ativo`.

---

### História 3 — Inserir reserva, retirar exemplar reservado e expirar reserva vencida (Prioridade: P1)

**Ator**: Aluno (`aluno`) e Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. **Reservar (`inserirReserva`)**: quando todos os exemplares de uma obra estão indisponíveis (nenhum `"disponivel"`), o aluno (ou a bibliotecária em seu nome) solicita reserva (`POST /api/v1/circulacao/reservas`), validando matrícula ativa via ACL da Secretaria e ausência de outra reserva ativa para a mesma obra -> cria `Reserva` `"aguardando"`.
2. **Retirar reserva (`retirarExemplarReservado`)**: dentro do prazo de 3 dias (`now <= expiraEm`), o aluno comparece ao balcão e a bibliotecária chama `POST /api/v1/circulacao/reservas/{reservaId}/retirar` -> verifica se o aluno não tem multa pendente e respeita o limite de 3 empréstimos, converte `Reserva -> "concluida"`, `Exemplar -> "emprestado"` e abre `Emprestimo`.
3. **Expirar reserva vencida (`expirarReserva`)**: após vencer `expiraEm` (`now > expiraEm`), a bibliotecária aciona `POST /api/v1/circulacao/reservas/{reservaId}/expirar` -> marca a `Reserva` como `"expirada"`; se houver outra reserva `"aguardando"` na fila FIFO da obra, promove-a imediatamente para `"pronta"` (+3 dias) e agenda `ExemplarDevolvido` v1 pós-commit mantendo o `Exemplar` em `"reservado"`; caso contrário, libera o `Exemplar` de `"reservado"` para `"disponivel"`.

**Critérios de aceite**:

- **[3.1]** **Dado** uma obra sem nenhum exemplar `"disponivel"` e um aluno ativo sem reserva ativa nessa obra, **quando** envia `POST /api/v1/circulacao/reservas`, **então** recebe `201` com `Reserva` `"aguardando"` e entra em ordem FIFO; se houver exemplar `"disponivel"`, recebe `409 /problems/exemplar-disponivel-para-emprestimo`.
- **[3.2]** **Dado** um aluno já com reserva `"aguardando"` ou `"pronta"` na obra, **quando** tenta reservar novamente a mesma obra, **então** recebe `409 /problems/reserva-ja-existe`.
- **[3.3]** **Dado** dois alunos na fila FIFO (`A` antes de `B`), **quando** o exemplar é devolvido e `A` comparece antes de `expiraEm`, **então** apenas `A` consegue retirar (`POST /reservas/{id}/retirar`) gerando `Emprestimo` e `Reserva -> "concluida"`; se a retirada já estiver expirada (`now > expiraEm`), recebe `409 /problems/reserva-expirada`.
- **[3.4]** **Dado** uma reserva `"pronta"` cujo `expiraEm` já venceu, **quando** a bibliotecária chama `POST /reservas/{id}/expirar`, **então** marca `"expirada"` e: (a) se existir reserva `B` `"aguardando"`, promove `B` para `"pronta"` e emite `ExemplarDevolvido` v1; (b) se a fila estiver vazia, transiciona o `Exemplar` para `"disponivel"`.

---

### História 4 — Renovar empréstimo ativo (`renovarEmprestimo`) (Prioridade: P2)

**Ator**: Aluno (`aluno`, nos próprios empréstimos) ou Bibliotecária (`bibliotecaria`)
**Critérios de aceite**:

- **[4.1]** **Dado** um empréstimo `"ativo"` sem reserva `"aguardando"` na obra e aluno sem multa pendente, **quando** envia `POST /api/v1/circulacao/emprestimos/{emprestimoId}/renovar` com `versao` atual, **então** `dataPrevista` avança para 14 dias letivos a partir da data corrente, `quantidadeRenovacoes` aumenta em 1 e `versao` aumenta em 1.
- **[4.2]** **Dado** uma obra com ao menos uma reserva `"aguardando"` aguardando devolução, **quando** tenta renovar o empréstimo de qualquer exemplar dessa obra, **então** recebe `409 /problems/reserva-ativa-impede-renovacao` (`RN-07`).
- **[4.3]** **Dado** um aluno com multa `"pendente"` ou outro aluno tentando renovar empréstimo de terceiros, **quando** envia `renovar`, **então** recebe `409 /problems/multa-pendente` (multa) ou `403 /problems/forbidden` (outro aluno).
- **[4.4]** **Dado** versão defasada no pedido de renovação, **quando** envia, **então** recebe `409 /problems/version-conflict` com `currentVersion`.

---

### História 5 — Inserir e excluir exemplar, quitar multa e visualizar aluno (`RF04`, `RF06`, `RF15`, `RF01`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`) e Aluno (`aluno`, apenas própria situação)
**Critérios de aceite**:

- **[5.1]** **Dado** `obraId` existente em `AcervoFacade`, **quando** a bibliotecária envia `POST /api/v1/circulacao/exemplares` com `{ obraId, codigoDeBarras }`, **então** grava `Exemplar` `"disponivel"` (código em maiúsculas sem espaços nas pontas); código repetido responde `409 /problems/codigo-de-barras-ja-cadastrado` (`ADR-0006`) e `obraId` inexistente responde `404 /problems/not-found`.
  *Alterado pela spec 006, `[9.1]`: com reserva `"aguardando"` na obra, o exemplar novo nasce `"reservado"` para o primeiro da fila ([ADR-0032](../../docs/adr/0032-exemplar-novo-atende-a-fila-de-reserva.md)).*
- **[5.2]** **Dado** exemplar `"disponivel"`, **quando** a bibliotecária dá baixa definitiva (`POST /exemplares/{id}/excluir` com `versao`), **então** passa para `"baixado"`; se estiver `"emprestado"` ou `"reservado"`, responde `409 /problems/situacao-do-exemplar-invalida`.
- **[5.3]** **Dado** aluno com multa `"pendente"`, **quando** a bibliotecária chama `POST /api/v1/circulacao/multas/{multaId}/quitar` com `versao`, **então** multa passa para `"quitada"` e o aluno volta a poder emprestar e renovar (`RF15`, `RN-01`).
- **[5.4]** **Dado** um aluno autenticado consultando a própria matrícula (`GET /api/v1/circulacao/alunos/{matricula}/resumo`) ou a bibliotecária consultando qualquer aluno, **quando** chama o endpoint, **então** vê `emprestimosAtivos`, `reservas`, `multas` e `quantidadeEmprestimosAtivos/limiteEmprestimos`; se um aluno tentar consultar a matrícula de outro aluno, recebe `403 /problems/forbidden` (`RF01`).
- **[5.5]** **Dado** as telas React da Circulação ("Balcão da Bibliotecária" e "Meus Empréstimos"), **quando** usadas no navegador, **então** o usuário realiza empréstimo, devolução com exibição da multa/reserva criada, reserva no catálogo, renovação, retirada/expiração de reserva e quitação de multa em `pt-BR`.

---

### História 6 — Excluir empréstimo registrado por engano (`excluirEmprestimo`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`)
**Alteração**: história acrescentada em 28/12/2026 ([ADR-0034](../../docs/adr/0034-cancelar-emprestimo-registrado-por-engano.md)). Até 01/01/2027 chamava-se cancelar empréstimo ([ADR-0038](../../docs/adr/0038-nomes-dos-casos-de-uso.md)). No CASE é o `UC16`, e os critérios seguem a mesma ordem.
**Fluxo principal (Cockpit)**:
1. No balcão, a bibliotecária consulta a matrícula, escolhe o empréstimo ativo e pede a exclusão.
2. O sistema pede o motivo; ela escreve e confirma (`POST /api/v1/circulacao/emprestimos/{emprestimoId}/excluir` com `{ motivo, versao }`).
3. Numa só transação, o `Emprestimo` passa a `"excluido"`, o motivo, quem excluiu e quando ficam em `circulacao.exclusoes_de_emprestimo`, o `Exemplar` volta a `"disponivel"` e `emprestimo.excluido` é auditado.

**Fluxos alternativos / exceções**:
- **1a.** Usuário com papel `aluno` -> `403 /problems/forbidden`.
- **2a.** Motivo em branco ou acima de 200 caracteres -> `400 /problems/validation-error` no campo `motivo`.
- **3a.** Empréstimo já devolvido ou já excluído -> `409 /problems/sem-emprestimo-ativo`.
- **3b.** `versao` defasada -> `409 /problems/version-conflict`.
- **3c.** Há reserva `"aguardando"` na obra -> o exemplar vai para a mais antiga, como na devolução (`RN-07`).

**Critérios de aceite**:

- **[6.1]** **Dado** um empréstimo `"ativo"` de uma obra sem fila, **quando** a bibliotecária o exclui com um motivo, **então** ele passa a `"excluido"` e o exemplar volta a `"disponivel"`.
- **[6.2]** **Dado** um empréstimo excluído, **quando** alguém consulta o histórico, **então** o registro continua lá, com o motivo, quem excluiu e quando, e a aplicação não consegue alterar nem apagar o registro da exclusão.
- **[6.3]** **Dado** uma obra com reserva `"aguardando"`, **quando** o empréstimo é excluído, **então** a reserva mais antiga passa a `"pronta"` por 3 dias, o exemplar passa a `"reservado"` e o aluno é avisado depois do `COMMIT` (`RN-07`).
- **[6.4]** **Dado** um empréstimo `"devolvido"` ou já `"excluido"`, **quando** a bibliotecária tenta excluí-lo, **então** recebe `409 /problems/sem-emprestimo-ativo` e nada muda.
- **[6.5]** **Dado** o motivo em branco, **quando** ela confirma, **então** o campo `motivo` acusa o erro e nada muda.
- **[6.6]** **Dado** um empréstimo já vencido, **quando** é excluído, **então** nenhuma multa é criada.
- **[6.7]** **Dado** um aluno com 3 empréstimos ativos, **quando** um deles é excluído, **então** ele pode tomar outro emprestado (`RN-02`).
- **[6.8]** **Dado** um aluno autenticado, **quando** tenta excluir um empréstimo, mesmo o próprio, **então** recebe `403 /problems/forbidden`.
- **[6.9]** **Dado** uma `versao` defasada ou duas exclusões simultâneas, **quando** enviadas, **então** só uma vale e a outra recebe `409`.
- **[6.10]** **Dado** a tela do balcão, **quando** a bibliotecária exclui um empréstimo, **então** a tela pede o motivo antes de confirmar e o empréstimo sai da lista de ativos.

### História 7 — Visualizar e ajustar o valor diário da multa (`atualizarTabelaDeMulta`) (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`) e Aluno (`aluno`, apenas leitura)
**Alteração**: era a spec 005, do módulo Configuração, até 28/12/2026. O valor da multa é da Circulação, que é quem a cobra, e a história veio para cá com os mesmos critérios ([ADR-0035](../../docs/adr/0035-valor-da-multa-na-circulacao.md)). No CASE é o `UC15`.
**Fluxo principal (Cockpit)**:
1. O usuário consulta `GET /api/v1/circulacao/tabela-de-multa` e obtém `{ id: "padrao", valorDiarioCentavos: 100, versao: 1, atualizadoEm }` (padrão R\$ 1,00/dia definido na ADR-0007).
2. Quando precisa alterar a tarifa diária sem deploy, a bibliotecária envia `PATCH /api/v1/circulacao/tabela-de-multa` com `{ valorDiarioCentavos, versao }`.
3. O agregado `TabelaDeMulta` valida o intervalo (`1..100000` centavos inteiros), aplica o incremento de `versao` e grava `WHERE id = 'padrao' AND versao = $version`.
4. Na mesma transação (`mod_circulacao`), o Mediador grava em `auditoria.eventos` a ação `tabela_de_multa.atualizada` com `alteracoes: { valorDiarioCentavos: { antes, depois } }` (exigência explícita da ADR-0007).
5. As devoluções seguintes leem o novo valor na própria transação, enquanto multas já gravadas preservam o `valor_diario_centavos` vigente no momento da devolução (`RN-04`, `RN-08`).

**Fluxos alternativos / exceções**:
- **2a.** Aluno tenta alterar o valor -> `403 /problems/forbidden`.
- **2b.** Valor `valorDiarioCentavos <= 0`, decimal, ausente ou campo desconhecido -> `400 /problems/validation-error`.
- **3a.** `versao` enviada difere da atual no banco -> `409 /problems/version-conflict` com `currentVersion` (ADR-0021).
- **3b.** `valorDiarioCentavos` igual ao atual com a versão atual -> responde `200` com o registro inalterado, sem incrementar versão nem gerar evento de auditoria.

**Por que esta prioridade**: operacionaliza a ADR-0007 (valor em tabela auditada sem deploy) e demonstra concorrência otimista (`409` + componente `VersionConflict`) e integridade histórica das multas antigas.
**Teste independente**: alterar tarifa de `100` para `250`, conferir `tabela_de_multa.atualizada` em `auditoria.eventos`, tentar gravar com a versão antiga recebendo `409`, e confirmar que nova devolução atrasada usa `250` enquanto multa anterior permaneceu `100`.

**Critérios de aceite**:

- **[7.1]** **Dado** o sistema migrado, **quando** qualquer usuário autenticado chama `GET /api/v1/circulacao/tabela-de-multa`, **então** recebe `200` com `{ id: "padrao", valorDiarioCentavos: 100, versao: 1 }`.
- **[7.2]** **Dado** uma bibliotecária autenticada, **quando** envia `PATCH /api/v1/circulacao/tabela-de-multa` com `{ valorDiarioCentavos: 250, versao: 1 }`, **então** recebe `200` com `versao: 2` e evento `tabela_de_multa.atualizada` em `auditoria.eventos` registrando `antes: 100` e `depois: 250` (ADR-0007).
- **[7.3]** **Dado** uma `versao` defasada ou duas alterações simultâneas, **quando** enviadas, **então** a primeira vence e a segunda recebe `409 /problems/version-conflict` com `currentVersion`.
- **[7.4]** **Dado** um aluno tentando `PATCH /api/v1/circulacao/tabela-de-multa`, **quando** envia, **então** recebe `403 /problems/forbidden`.
- **[7.5]** **Dado** uma multa já registrada a `100` centavos/dia antes da alteração, **quando** a tarifa muda para `250` e ocorre nova devolução com atraso, **então** a multa antiga continua com `valorDiarioCentavos: 100` e a nova usa `250`.
- **[7.6]** **Dado** a tela React da tabela de multa, **quando** duas abas tentam salvar com a mesma versão, **então** a segunda vê o alerta de conflito de versão com o botão "Recarregar dados atuais" (`[7.3]`).

### História 8 — Cancelar reserva (`cancelarReserva`) (Prioridade: P2)

**Ator**: Aluno (`aluno`, nas próprias reservas) ou Bibliotecária (`bibliotecaria`)
**Alteração**: história acrescentada em 29/12/2026. No CASE é o `UC26`.
**Fluxo principal (Cockpit)**:
1. O aluno escolhe em "Meus Empréstimos" a reserva de que desistiu, ou pede o cancelamento no balcão.
2. O sistema avisa que ele perde o lugar na fila e pede a confirmação (`POST /api/v1/circulacao/reservas/{reservaId}/cancelar` com `{ versao }`).
3. Numa só transação, a `Reserva` passa a `"cancelada"`; se havia um exemplar separado para ela, ele vai para a reserva `"aguardando"` mais antiga da obra ou, sem fila, volta a `"disponivel"`; e `reserva.cancelada` é auditado.

**Fluxos alternativos / exceções**:
- **1a.** Reserva de outro aluno, ou conta sem matrícula -> `403 /problems/forbidden`; reserva inexistente -> `404 /problems/not-found`.
- **3a.** Reserva `"concluida"`, `"expirada"` ou já `"cancelada"` -> `409 /problems/situacao-do-exemplar-invalida`.
- **3b.** `versao` defasada -> `409 /problems/version-conflict`.

**Critérios de aceite**:

- **[8.1]** **Dado** uma reserva `"aguardando"`, **quando** o próprio aluno a cancela, **então** ela passa a `"cancelada"` e sai da fila, `reserva.cancelada` é auditado, e nem os exemplares nem as outras reservas mudam.
- **[8.2]** **Dado** uma reserva `"pronta"` e outra `"aguardando"` na mesma obra, **quando** a primeira é cancelada, **então** o exemplar continua `"reservado"`, agora para a reserva mais antiga da fila, que passa a `"pronta"` por 3 dias, e o aluno dela é avisado depois do `COMMIT` (`RN-07`).
- **[8.3]** **Dado** uma reserva `"pronta"` sem ninguém na fila, **quando** é cancelada, **então** o exemplar volta a `"disponivel"` e ninguém é avisado.
- **[8.4]** **Dado** uma reserva `"concluida"`, `"expirada"` ou `"cancelada"`, **quando** alguém tenta cancelá-la, **então** recebe `409 /problems/situacao-do-exemplar-invalida` e nada muda.
- **[8.5]** **Dado** um aluno autenticado, **quando** tenta cancelar a reserva de outro, **então** recebe `403 /problems/forbidden`; a conta de aluno sem matrícula não cancela nenhuma; e uma reserva inexistente responde `404 /problems/not-found`.
- **[8.6]** **Dado** uma `versao` defasada, **quando** o cancelamento é enviado, **então** recebe `409 /problems/version-conflict` com `currentVersion`.
- **[8.7]** **Dado** um aluno que cancelou a reserva, **quando** reserva a mesma obra de novo, **então** a reserva nova entra no fim da fila.
- **[8.8]** **Dado** as telas "Meus Empréstimos" e "Balcão da Bibliotecária", **quando** a pessoa cancela uma reserva, **então** a tela pede a confirmação antes de enviar e depois mostra a reserva como "Cancelada".

### História 9 — Relatório de reservas por aluno (`relatarReservasPorAluno`) (Prioridade: P3)

**Ator**: Bibliotecária (`bibliotecaria`)
**Alteração**: história acrescentada em 29/12/2026 ([ADR-0036](../../docs/adr/0036-relatorios-como-fatias-de-leitura.md)). No CASE é o `UC27`.
**A pergunta que ele responde**: quem mais reservou no período, e o que aconteceu com essas reservas?
**Fluxo principal (Cockpit)**:
1. A bibliotecária escolhe o relatório, a data de início, a data de término e, se quiser, a situação da reserva (`GET /api/v1/circulacao/relatorios/reservas-por-aluno?dataInicio&dataTermino&situacao`).
2. O sistema conta as reservas feitas no período e mostra uma linha por aluno, com o total de reservas e quantas estão em cada situação, e no fim os totais.

**Critérios de aceite**:

- **[9.1]** **Dado** reservas de vários alunos no período, **quando** a bibliotecária pede o relatório, **então** vê uma linha por aluno com o total e a contagem por situação, de quem mais reservou a quem menos reservou (empate, pelo nome), e os totais são a soma das linhas.
- **[9.2]** **Dado** o filtro de situação `"cancelada"`, **quando** ela pede o relatório, **então** só as reservas canceladas são contadas, e o aluno que não tem nenhuma não aparece.
- **[9.3]** **Dado** uma reserva feita na data de início e outra na data de término, **quando** ela pede o relatório, **então** as duas entram, e as da véspera e do dia seguinte ficam de fora.
- **[9.4]** **Dado** uma data ausente ou inexistente, o término antes do início ou um período de mais de 366 dias, **quando** qualquer um dos três relatórios (Histórias 9 e 10, e História 10 da spec 006) é pedido, **então** recebe `400 /problems/validation-error` no campo da data.
- **[9.5]** **Dado** um período sem reservas, **quando** ela pede o relatório, **então** recebe `200` sem linhas e com os totais em zero, e a tela diz que não houve nada no período.
- **[9.6]** **Dado** um aluno autenticado, **quando** pede o relatório, **então** recebe `403 /problems/forbidden`, e o menu "Relatórios" não aparece para ele.
- **[9.7]** **Dado** a tela "Relatórios", **quando** a bibliotecária escolhe o relatório, o período e a situação e confirma, **então** vê a tabela com as linhas e, na última, os totais.

### História 10 — Relatório de obras mais emprestadas (`relatarObrasMaisEmprestadas`) (Prioridade: P3)

**Ator**: Bibliotecária (`bibliotecaria`)
**Alteração**: história acrescentada em 29/12/2026 ([ADR-0036](../../docs/adr/0036-relatorios-como-fatias-de-leitura.md)). No CASE é o `UC28`.
**A pergunta que ele responde**: que obras saem mais, e quais voltam atrasadas?
**Fluxo principal (Cockpit)**:
1. A bibliotecária escolhe o relatório, o período e, se quiser, a situação do empréstimo (`GET /api/v1/circulacao/relatorios/obras-mais-emprestadas?dataInicio&dataTermino&situacao`).
2. O sistema conta os empréstimos feitos no período, lê os títulos na `AcervoFacade` e mostra uma linha por obra, com empréstimos, renovações, devoluções com atraso e multas geradas, e no fim os totais.

**Critérios de aceite**:

- **[10.1]** **Dado** empréstimos de várias obras no período, **quando** a bibliotecária pede o relatório, **então** vê uma linha por obra com empréstimos, renovações, devoluções com atraso e o valor das multas geradas, da mais emprestada à menos emprestada (empate, pelo título), e os totais são a soma das linhas.
- **[10.2]** **Dado** o filtro de situação `"devolvido"`, **quando** ela pede o relatório, **então** só os empréstimos devolvidos são contados; e um empréstimo `"excluido"` não é contado nunca, com ou sem filtro (ADR-0034).
- **[10.3]** **Dado** um período, **quando** ela pede o relatório, **então** conta a data em que o empréstimo foi feito, e não a da devolução, incluindo os dois dias das pontas; um aluno recebe `403 /problems/forbidden`.
- **[10.4]** **Dado** a tela "Relatórios", **quando** a bibliotecária escolhe este relatório, **então** as multas aparecem em reais e o filtro só oferece as situações que o relatório conta.

### Casos de borda

- `PATCH /api/v1/circulacao/tabela-de-multa` com mesmo valor e versão atual -> `200` sem incremento nem evento (`[7.2]`).
- Transição de estados proibida em `Exemplar` (ex.: `baixado -> disponivel` ou `disponivel -> reservado` sem devolução) lançando erro de invariante no domínio (`dominio/`) -> testada sem banco em `circulacao-dominio.test.ts` e morta pelo Stryker.
- Relógio determinístico injetado (`ClockPort`) para testar cálculo de atraso, vencimento em 14 dias letivos e expiração após 3 dias (`[2.2]`, `[3.3]`, `[3.4]`).
- Reservar uma obra e liberar um exemplar dela ao mesmo tempo (devolver, excluir o empréstimo, cancelar ou expirar a reserva) acontecem um depois do outro, para não sobrar reserva na fila com exemplar disponível.
- Dia de um relatório é o dia em UTC, como as outras datas do sistema; período de 1 dia e de 366 dias são aceitos (`[9.3]`, `[9.4]`).

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato em `contracts/openapi/paths/circulacao.yaml`.
- Tabelas `circulacao.*` em `contracts/db/migrations/0003_circulacao.sql`; a situação e a tabela do empréstimo registrado por engano, criadas em `0008_cancelar_emprestimo.sql` e renomeadas para `excluido` e `circulacao.exclusoes_de_emprestimo` em `0011_excluir_emprestimo.sql`; e `circulacao.tabelas_de_multa`, criada em `0005_configuracao.sql` e trazida para este schema em `0009_multa_na_circulacao.sql`.
- Nenhuma FK para `acervo.obras` ou `avisos.*`.

### Regras de negócio, Auditoria e Telemetria

- Implementa integralmente `RN-01` a `RN-08`.
- Eventos auditados: `exemplar.cadastrado`, `exemplar.baixado`, `emprestimo.criado`, `emprestimo.renovado`, `emprestimo.excluido`, `exemplar.devolvido`, `reserva.criada`, `reserva.concluida`, `reserva.expirada`, `reserva.cancelada`, `multa.quitada`, `tabela_de_multa.atualizada` (com `valorDiarioCentavos { antes, depois }`).

## Critérios de sucesso *(obrigatório)*

- **CS-001**: Todos os critérios `[1.1]` a `[10.4]` verificados por testes automatizados, com taxa de mutação ≥ 80% no domínio de Circulação (`Aluno`, `Exemplar`, `Emprestimo`, `Multa`, `Reserva`, `TabelaDeMulta`, `calcularDataPrevista`, `calcularMultaPorAtraso`).

## Fora do escopo

- Processamento agendado em background (cron) para expirar reservas automaticamente — neste projeto a expiração é acionada explicitamente pela bibliotecária (`expirarReserva`) após o prazo de 3 dias.
- Reabrir a reserva que o aluno já tinha retirado: excluído o empréstimo, a reserva continua `"concluida"`, e o aluno que ainda quer a obra reserva de novo.
- Relatório em PDF ou planilha, gráfico e relatório agendado: os relatórios são só de tela.
- Tabelas de multa por categoria de obra ou curso: há uma única tarifa diária (`id = 'padrao'`) na versão reduzida da biblioteca (ADR-0007).
