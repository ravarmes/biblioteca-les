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

- [x] T006 Implementar `cadastrar-exemplar`, `dar-baixa-em-exemplar`, `listar-exemplares`, `consultar-disponibilidade-da-obra` (`[5.1]`, `[5.2]`).
- [x] T007 Implementar `emprestar-exemplar` (`[1.1]`–`[1.6]`) e `renovar-emprestimo` (`[4.1]`–`[4.4]`).
- [x] T008 Implementar `devolver-exemplar` com cálculo de multa na mesma tx, promoção FIFO de reserva e `afterCommit` `ExemplarDevolvido` v1 (`[2.1]`–`[2.4]`).
- [x] T009 Implementar `reservar-obra`, `retirar-exemplar-reservado`, `expirar-reserva`, `quitar-multa`, `consultar-resumo-do-aluno` (`[3.1]`–`[3.4]`, `[5.3]`, `[5.4]`).
- [x] T010 Criar suíte de integração PostgreSQL (PGlite) e testes HTTP E2E de todos os critérios `[1.1]`–`[5.4]`.

## Fase 4: Frontend React e Verificação

- [x] T011 Implementar telas React `/balcao` e `/meus-emprestimos` e fluxo de reservar no `/catalogo` (`[5.5]`).
- [x] T012 Rodar Stryker mutation testing em `packages/modules/circulacao/dominio/` exigindo score ≥ 80%.
