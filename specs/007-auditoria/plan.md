# Plano de Implementação: Consulta da Trilha de Auditoria

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/auditoria.yaml` e `contracts/db/migrations/0006_auditoria.sql`.
- **ADRs aplicadas**: ADR-0012/0013 (auditoria append-only e filtros), ADR-0016 (`auditoria_reader`), ADR-0020 (cursor).

## 2. Estrutura no monorepo e fronteiras

```text
packages/modules/auditoria/
├─ package.json                      exports: ./module
├─ dominio/consulta-de-auditoria.ts  validação de filtros e janela temporal (de < ate)
├─ infraestrutura/kysely-auditoria-reader.ts
├─ fatias/listar-eventos-de-auditoria/
└─ module.ts
```

## 3. Estratégia de testes (Pirâmide + Mutação)

- `dominio/consulta-de-auditoria.test.ts`: validação dos filtros e da janela temporal.
- Integração SQL: prova de `auditoria_reader` bloqueada para escrita em `auditoria.eventos`.
- Aceite HTTP + tela React: critérios `[1.1]`..`[1.4]`.
