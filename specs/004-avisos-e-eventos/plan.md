# Plano de Implementação: Avisos por E-mail e Eventos de Domínio

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/avisos.yaml`, `contracts/db/migrations/0004_avisos.sql`, esquema `ExemplarDevolvidoEventV1` em `@biblioteca/contract`.
- **ADRs aplicadas**: ADR-0004/0008 (e-mail, sem SMS), ADR-0016 (`mod_avisos`, schema `avisos`), ADR-0024 (evento pós-commit com `chaveDeIdempotencia = res-<reservaId>`).

## 2. Estrutura no monorepo e fronteiras

```text
packages/modules/avisos/
├─ package.json                    exports: ./publico, ./module
├─ publico/
│  └─ index.ts                     AvisosFacade { tratarExemplarDevolvido }
├─ dominio/
│  ├─ aviso.ts                     montarAvisoDeReservaPronta, formatarChaveDeIdempotenciaDaReserva
│  ├─ aviso.test.ts                testes de unidade de avisos
│  └─ aviso-ports.ts               AvisoRepository, EnvioDeEmailPort e AVISOS_SCOPE
├─ infraestrutura/
│  ├─ aviso-adapters.ts            KyselyAvisoRepository (ON CONFLICT), InMemoryAvisoRepository e InMemoryEnvioDeEmail
│  └─ avisos.integration.test.ts   testes de concorrência idempotente em PGlite
├─ fatias/
│  ├─ enviar-aviso/                processa ExemplarDevolvido v1 em transação mod_avisos
│  └─ listar-avisos/               consulta paginada com isolamento de papel (aluno vs bibliotecaria)
└─ module.ts
```

## 3. Estratégia de testes (Pirâmide + Mutação)

- `dominio/aviso.test.ts`: formato exato de `res-<reservaId>`, validação de `versaoEsquema === 1`, conteúdo do assunto e corpo em `pt-BR`.
- `fatias/avisos-fatias.test.ts`: critérios `[1.1]`, `[1.2]`, `[2.1]`, `[2.2]`.
- `infraestrutura/avisos.integration.test.ts`: duas execuções concorrentes (`Promise.all`) no `PGlite` verificando que `ON CONFLICT (chave_de_idempotencia) DO NOTHING` garante apenas 1 e-mail enviado (`CS-001`).
- Integração com Circulação cobrindo `[1.3]` (rollback cancela aviso).
