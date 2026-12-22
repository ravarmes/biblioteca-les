# Tarefas: Acervo e Catálogo Bibliográfico

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

## Fase 1: Contrato e Banco (bloqueante)

- [x] T001 Definir `contracts/openapi/paths/acervo.yaml`, `contracts/internal/facades.yaml` e `contracts/db/migrations/0002_acervo.sql`.

## Fase 2: Domínio e Testes (TDD)

- [x] T002 Implementar VOs (`Isbn`, `TituloDaObra`) e entidade `Obra` em `packages/modules/acervo/dominio/obra.ts` + `obra.test.ts` citando `[1.1]`, `[1.2]`, `[1.5]`.
- [x] T003 Implementar `ObraRepository` (`dominio/obra-repository.ts`) em memória e Kysely PostgreSQL (`search`, cursor `id DESC`, conflito `23505` em `isbn` e `WHERE versao = $n`).

## Fase 3: Fatias Verticais, Fachada e Rotas Internas

- [x] T004 Implementar fatias `catalogar-obra`, `atualizar-obra`, `consultar-obra`, `buscar-obras` e `module.ts` com rotas públicas e `/internal/v1/acervo/*`.
- [x] T005 Implementar `AcervoHttpClient` em `publico/index.ts`.
- [x] T006 Escrever testes de fatia, integração SQL (incluindo medição de 1.000 obras para `[2.5]`) e aceite HTTP para `[1.1]`–`[2.5]`.

## Fase 4: Frontend React e Verificação

- [x] T007 Construir página `/catalogo` e formulário de cadastro/edição de obra na UI React (`[2.6]`).
- [x] T008 Verificar `deps:check` (zero acesso interno a outros módulos) e cobertura Stryker ≥ 80% no domínio do catálogo.
