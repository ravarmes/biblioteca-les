# Plano de Implementação: Configuração da Tabela de Multa

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/configuracao.yaml` e `contracts/db/migrations/0005_configuracao.sql`.
- **ADRs aplicadas**: ADR-0007 (multa em tabela auditada), ADR-0013 (auditoria na mesma transação), ADR-0016 (`mod_configuracao`), ADR-0021 (`versao`).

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
```

## 3. Estratégia de testes (Pirâmide + Mutação)

- `dominio/tabela-de-multa.test.ts`: validação de limites e `antes`/`depois`.
- Integração SQL: atualização atômica com `WHERE versao = $n`.
- Aceite HTTP + fluxo React (`VersionConflict`): critérios `[1.1]`..`[1.6]`.
