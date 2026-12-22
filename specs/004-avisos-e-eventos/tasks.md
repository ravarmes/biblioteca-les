# Tarefas: Avisos por E-mail e Eventos de Domínio

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir `contracts/openapi/paths/avisos.yaml` e `contracts/db/migrations/0004_avisos.sql`.

## Fase 2: Domínio, Adaptadores e Fatias (TDD)

- [x] T002 Definir esquema `ExemplarDevolvidoEventV1` em `packages/contract`.
- [x] T003 Implementar `packages/modules/avisos/dominio/aviso.ts`, `aviso-ports.ts` e `aviso.test.ts` (`res-<reservaId>`).
- [x] T004 Implementar `KyselyAvisoRepository` (`ON CONFLICT DO NOTHING`), `InMemoryAvisoRepository` e `InMemoryEnvioDeEmail` em `infraestrutura/aviso-adapters.ts`.
- [x] T005 Implementar fatias `enviar-aviso` e `listar-avisos` + `AvisosFacade` em `publico/index.ts`.

## Fase 3: Integração e Frontend

- [x] T006 Escrever testes de concorrência SQL no PGlite (`CS-001`) e aceite HTTP/pós-commit (`[1.1]`–`[2.2]`).
- [x] T007 Exibir seção de Avisos em `/meus-emprestimos` e `/balcao` em `apps/web-react`.
