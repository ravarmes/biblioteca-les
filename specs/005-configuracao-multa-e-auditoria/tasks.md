# Tarefas: Tabela de Multa e Consulta da Auditoria

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir `contracts/openapi/paths/{configuracao,auditoria}.yaml` e `0005_configuracao.sql` / `0006_auditoria.sql`.

## Fase 2: Módulos `configuracao` e `auditoria` (TDD)

- [x] T002 Implementar `TabelaDeMulta`, `TabelaDeMultaFacade`, `consultar-tabela-de-multa`, `atualizar-tabela-de-multa` e testes de unidade (`[1.1]`–`[1.4]`).
- [x] T003 Implementar `packages/modules/auditoria` (`auditoria_reader`, filtros, cursor, `listar-eventos-de-auditoria`) e testes (`[2.1]`–`[2.3]`).
- [x] T004 Escrever teste integrado entre `configuracao`, `circulacao` (`devolverExemplar`) e `auditoria` provando `[1.5]`.

## Fase 3: Frontend React e Verificação Final

- [x] T005 Implementar tela `/configuracoes-auditoria` com editor de multa, componente reutilizável `VersionConflictBanner` e tabela filtrável de `auditoria.eventos` (`[2.4]`).
- [x] T006 Rodar todos os portões (`docs:check`, `contract:lint`, `typecheck`, `deps:check`, `test`, `mutation`, `build`).
