# Tarefas: Configuração da Tabela de Multa

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir `contracts/openapi/paths/configuracao.yaml` e `0005_configuracao.sql`.

## Fase 2: Módulo `configuracao` (TDD)

- [x] T002 Implementar `TabelaDeMulta`, `TabelaDeMultaFacade`, `consultar-tabela-de-multa`, `atualizar-tabela-de-multa` e testes de unidade (`[1.1]`–`[1.4]`).
- [x] T003 Escrever teste integrado entre `configuracao` e `circulacao` (`devolverExemplar`) provando `[1.5]`.

## Fase 3: Frontend React e Verificação Final

- [x] T004 Implementar em `/configuracoes-auditoria` o editor de multa e o componente reutilizável `VersionConflictBanner` (`[1.6]`).
- [x] T005 Rodar todos os portões (`docs:check`, `contract:lint`, `typecheck`, `deps:check`, `test`, `mutation`, `build`).
