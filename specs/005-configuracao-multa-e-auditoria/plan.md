# Plano de Implementação: Tabela de Multa e Consulta da Auditoria

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/configuracao.yaml`, `contracts/openapi/paths/auditoria.yaml`, `contracts/db/migrations/0005_configuracao.sql` e `0006_auditoria.sql`.
- **ADRs aplicadas**: ADR-0007 (multa em tabela auditada), ADR-0012/0013 (auditoria append-only e filtros), ADR-0016 (`mod_configuracao` e `auditoria_reader`), ADR-0020 (cursor), ADR-0021 (`versao`).

## 2. Estrutura no monorepo e fronteiras

```text
packages/modules/configuracao/
├─ package.json                      exports: ./publico, ./module
├─ publico/index.ts                  TabelaDeMultaFacade { valorDiarioAtualCentavos }
├─ dominio/
│  ├─ tabela-de-multa.ts             TabelaDeMulta (1..100000 centavos, atualização com versao e idempotência)
│  └─ tabela-de-multa-repository.ts  porta TabelaDeMultaRepository e CONFIGURACAO_SCOPE
├─ infraestrutura/
│  └─ tabela-de-multa-repository.ts  KyselyTabelaDeMultaRepository + InMemoryTabelaDeMultaRepository
├─ fatias/{consultar-tabela-de-multa,atualizar-tabela-de-multa}/
└─ module.ts

packages/modules/auditoria/
├─ package.json                      exports: ./module
├─ dominio/consulta-de-auditoria.ts  validação de filtros e janela temporal (de < ate)
├─ infraestrutura/kysely-auditoria-reader.ts
├─ fatias/listar-eventos-de-auditoria/
└─ module.ts
```

## 3. Estratégia de testes (Pirâmide + Mutação)

- `dominio/tabela-de-multa.test.ts` + `consulta-de-auditoria.test.ts`: validação de limites, `antes`/`depois` diff e janela temporal.
- Integração SQL: prova de `auditoria_reader` bloqueada para escrita em `auditoria.eventos` e atualização atômica com `WHERE versao = $n`.
- Aceite HTTP + fluxo React (`VersionConflict`): critérios `[1.1]`..`[2.4]`.
