# Tarefas: Consulta da Trilha de Auditoria

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir `contracts/openapi/paths/auditoria.yaml` e `0006_auditoria.sql`.

## Fase 2: Módulo `auditoria` (TDD)

- [x] T002 Implementar `packages/modules/auditoria` (`auditoria_reader`, filtros, cursor, `listar-eventos-de-auditoria`) e testes (`[1.1]`–`[1.3]`).

## Fase 3: Frontend React e Verificação Final

- [x] T003 Implementar em `/configuracoes-auditoria` a tabela filtrável de `auditoria.eventos` (`[1.4]`).
- [x] T004 Rodar todos os portões (`docs:check`, `contract:lint`, `typecheck`, `deps:check`, `test`, `mutation`, `build`).
