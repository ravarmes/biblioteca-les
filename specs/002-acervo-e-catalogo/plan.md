# Plano de Implementação: Acervo e Catálogo Bibliográfico

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/acervo.yaml`, `contracts/internal/facades.yaml`, `contracts/db/migrations/0002_acervo.sql`.
- **ADRs aplicadas**: ADR-0005 (busca no próprio PostgreSQL), ADR-0009/0015 (fachada + modo split HTTP), ADR-0016 (`mod_acervo` / schema `acervo`), ADR-0020 (cursor opaco), ADR-0021 (`versao`), ADR-0025 (VO `Isbn`), ADR-0028 (mutação Stryker ≥ 80%).

## 2. Estrutura no monorepo e fronteiras

```text
packages/modules/acervo/
├─ package.json                exports apenas ./publico e ./module
├─ publico/
│  └─ index.ts                 AcervoFacade, criarAcervoFacadeEmProcesso e AcervoHttpClient (/internal/v1/acervo/*)
├─ dominio/
│  ├─ obra.ts                  Isbn, TituloDaObra, entidade Obra
│  ├─ obra.test.ts             Testes de unidade de Obra/Isbn/TituloDaObra
│  └─ obra-repository.ts       Porta ObraRepository e ACERVO_SCOPE
├─ infraestrutura/
│  ├─ kysely-obra-repository.ts
│  └─ in-memory-obra-repository.ts
├─ fatias/
│  ├─ catalogar-obra/          endpoint + command + handler
│  ├─ atualizar-obra/          endpoint + command + handler
│  ├─ consultar-obra/          endpoint + query + handler
│  └─ buscar-obras/            endpoint + query + handler
└─ module.ts                   rotas públicas e /internal/v1/acervo/*
```

**Regra de dependência**: `acervo` não importa nenhum outro módulo de negócio; importa apenas `@biblioteca/core` e `@biblioteca/contract`.

## 3. Estratégia de testes (Pirâmide + Mutação)

- `dominio/obra.test.ts`: validação matemática do dígito verificador de ISBN-10 (incluindo `X`) e ISBN-13, limites 1..200 de título, normalização e idempotência no `editar()` (`[1.1]`, `[1.2]`, `[1.5]`).
- `fatias/acervo-fatias.test.ts`: handlers em memória com `[1.3]` (`isbn-ja-cadastrado`), `[1.4]`, `[1.5]` (`version-conflict`), `[2.1]`–`[2.4]`.
- `infraestrutura/acervo.integration.test.ts`: SQL real em PGlite verificando índice de busca textual, cursor e tempo p95 em 1.000 obras (`[2.5]`, `CS-001`).
- React + MSW em `apps/web-react`: tela de catálogo cobrindo `[2.6]`.
