# ADR-0017: Distribuição de dados entre schemas

- **Status**: Aceita — `tabelas_de_multa` foi para o schema `circulacao`, e o `configuracao` deixou de existir ([ADR-0035](0035-valor-da-multa-na-circulacao.md))
- **Data**: 2026-11-10

## Contexto e problema

O sistema da biblioteca não é multi-tenant, mas precisa separar claramente os contextos delimitados em tabelas distintas.

## Decisão

Distribuir os dados em cinco schemas PostgreSQL sem chaves estrangeiras entre schemas distintos:

| Schema | Role com acesso | Tabelas |
|---|---|---|
| `acervo` | `mod_acervo` | `obras` |
| `circulacao` | `mod_circulacao` | `alunos`, `exemplares`, `emprestimos`, `multas`, `reservas` |
| `avisos` | `mod_avisos` | `envios` (controle por `chave_de_idempotencia` único) |
| `configuracao` | `mod_configuracao` (escrita/leitura), leitura pela `TabelaDeMultaFacade` | `tabelas_de_multa` |
| `auditoria` | Todos `INSERT`; leitura apenas `auditoria_reader` | `eventos` (append-only), além de `auth_accounts` em `public`/controle no escopo de login local quando aplicável ou tabela `configuracao`/`identity` conforme migration |

> Nota: `exemplares.obra_id`, `multas.valor_diario_centavos` e `reservas.obra_id` guardam apenas o identificador/valor copiado por fronteira, consultando o módulo dono pelas fachadas públicas antes ou depois da transação.

## Consequências

- Positivas: extração de qualquer módulo para banco próprio no futuro exige zero quebra de chave estrangeira SQL.
- Negativas: existência de `obraId` ou estado atualizado da obra requer verificação via `AcervoFacade` na fronteira.
