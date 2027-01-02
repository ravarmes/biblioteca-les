# Tarefas: Circulação — Empréstimos, Devoluções, Reservas e Multas

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir endpoints e esquemas em `contracts/openapi/paths/circulacao.yaml`.
- [x] T002 Definir tabelas e índices em `contracts/db/migrations/0003_circulacao.sql`.

## Fase 2: Domínio Puro e Adaptadores de Borda (TDD)

- [x] T003 Implementar VOs (`CodigoDeBarras`, `Matricula`, `Dinheiro`, `Email`) e `calendario.ts` (`calcularDataPrevista`, `contarDiasDeAtraso`) + testes de unidade.
- [x] T004 Implementar agregados/entidades (`Exemplar`, `Emprestimo`, `Multa`, `Reserva`, `Aluno`) e portas + `dominio/circulacao-dominio.test.ts` cobrindo `RN-01`..`RN-08`.
- [x] T005 Implementar ACL `tradutor-da-secretaria.ts`, Conformista `calendario-client.ts`, `InMemoryCirculacaoRepository` e `KyselyCirculacaoRepository`.

## Fase 3: Fatias Verticais e Testes

- [x] T006 Implementar `inserir-exemplar`, `excluir-exemplar`, `listar-exemplares`, `visualizar-disponibilidade-da-obra` (`[5.1]`, `[5.2]`).
- [x] T007 Implementar `inserir-emprestimo` (`[1.1]`–`[1.6]`) e `renovar-emprestimo` (`[4.1]`–`[4.4]`).
- [x] T008 Implementar `inserir-devolucao` com cálculo de multa na mesma tx, promoção FIFO de reserva e `afterCommit` `ExemplarDevolvido` v1 (`[2.1]`–`[2.4]`).
- [x] T009 Implementar `inserir-reserva`, `retirar-exemplar-reservado`, `expirar-reserva`, `quitar-multa`, `visualizar-resumo-do-aluno` (`[3.1]`–`[3.4]`, `[5.3]`, `[5.4]`).
- [x] T010 Criar suíte de integração PostgreSQL (PGlite) e testes HTTP E2E de todos os critérios `[1.1]`–`[5.4]`.

## Fase 4: Frontend React e Verificação

- [x] T011 Implementar telas React `/balcao` e `/meus-emprestimos` e fluxo de reservar no `/catalogo` (`[5.5]`).
- [x] T012 Rodar Stryker mutation testing em `packages/modules/circulacao/dominio/` exigindo score ≥ 80%.

## Fase 5: Excluir empréstimo registrado por engano (História 6)

- [x] T013 Contrato: situação `excluido`, rota `excluir` em `circulacao.yaml` e migrations `0008_cancelar_emprestimo.sql` e `0011_excluir_emprestimo.sql`, que troca os nomes (ADR-0038).
- [x] T014 Domínio: `Emprestimo.excluir` com motivo obrigatório e `Exclusao` (`[6.1]`, `[6.2]`, `[6.4]`, `[6.5]`, `[6.9]`).
- [x] T015 Fatia `excluir-emprestimo` com atendimento da fila e auditoria, mais a prova no PostgreSQL (`[6.1]`–`[6.9]`).
- [x] T016 Tela do balcão: lista de empréstimos ativos com a exclusão (`[6.10]`).
- [x] T017 Rodar todos os portões.

## Fase 6: Valor diário da multa (História 7, vinda da spec 005)

- [x] T018 Contrato: rota `/api/v1/circulacao/tabela-de-multa` em `circulacao.yaml` e migration `0009_multa_na_circulacao.sql`, que leva a tabela com o valor e a versão que ela tem.
- [x] T019 Domínio e fatias `visualizar-tabela-de-multa` e `atualizar-tabela-de-multa` dentro de `circulacao` (`[7.1]`–`[7.4]`).
- [x] T020 `inserir-devolucao` lê o valor vigente na própria transação, sem fachada (`[2.2]`, `[7.5]`).
- [x] T021 Tela `/multa-e-auditoria`: editor da multa com `VersionConflictBanner` (`[7.6]`).
- [x] T022 Retirar o módulo `configuracao` e rodar todos os portões.

## Fase 7: Cancelar reserva e relatórios (Histórias 8 a 10)

- [x] T023 Contrato: rota `cancelar` da reserva, as duas rotas de `/relatorios` e os esquemas do período em `packages/contract`. Sem migration: a situação `cancelada` já existia na `0003`.
- [x] T024 Domínio e fatia `cancelar-reserva`, com `repassarExemplarDaReserva` servindo também a `expirar-reserva` (`[8.1]`–`[8.7]`).
- [x] T025 `contarReservasPorAluno` e `contarEmprestimosPorObra` na porta e nos dois repositórios, com a prova de que dão o mesmo resultado, e as fatias `relatar-reservas-por-aluno` e `relatar-obras-mais-emprestadas` (`[9.1]`–`[9.6]`, `[10.1]`–`[10.3]`).
- [x] T026 Telas: cancelar em "Meus Empréstimos" e no balcão, e a página `/relatorios` (`[8.8]`, `[9.7]`, `[10.4]`).
- [x] T027 Movimento do último mês nos dados de demonstração (`seed-historico.ts`), para os relatórios não abrirem vazios.
- [x] T028 Rodar todos os portões.
