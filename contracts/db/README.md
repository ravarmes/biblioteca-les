# Migrations e runner especificado

> Contrato do banco da Biblioteca Universitária ([ADR-0016](../../docs/adr/0016-fronteira-no-banco-schema-e-role-por-modulo.md), [ADR-0017](../../docs/adr/0017-distribuicao-de-dados-entre-schemas.md), [ADR-0018](../../docs/adr/0018-runner-de-migrations-especificado.md)).

## 1. Estrutura

```text
contracts/db/
├─ migrations/
│  ├─ 0001_roles_and_schemas.sql
│  ├─ 0002_acervo.sql
│  ├─ 0003_circulacao.sql
│  ├─ 0004_avisos.sql
│  ├─ 0005_configuracao.sql
│  ├─ 0006_auditoria.sql
│  ├─ 0007_aquisicao.sql
│  ├─ 0008_cancelar_emprestimo.sql
│  ├─ 0009_multa_na_circulacao.sql
│  ├─ 0010_referencias_como_no_diagrama.sql
│  └─ 0011_excluir_emprestimo.sql
└─ README.md
```

- `NNNN` tem quatro dígitos e define a ordem (`0001` a `9999`). A **versão** é `NNNN` e o **nome** é o trecho após `_`, sem `.sql`.
- Duas migrations com a mesma versão geram erro explícito antes de tocar o banco.
- Arquivos em UTF-8 com LF; o checksum é o **SHA-256** hexadecimal minúsculo dos bytes exatos do arquivo.
- **Migration já aplicada é imutável.** Alterações de esquema seguem expandir -> migrar código -> contrair.
- O `id` de outra tabela do mesmo schema é chave estrangeira; o de outro schema é uma coluna comum ([ADR-0037](../../docs/adr/0037-referencias-entre-classes-e-tabelas.md)). Onde o diagrama diz *no máximo um*, a coluna leva `UNIQUE`. O desenho das tabelas está em [`docs/analise/banco.md`](../../docs/analise/banco.md).
- Nomes são qualificados com o schema (`acervo.obras`, `circulacao.emprestimos`, `aquisicao.pedidos`, `avisos.envios`, `auditoria.eventos`).

## 2. Schemas e roles

| Módulo / Uso | Role (`NOLOGIN`) | Schema | Privilégios |
|---|---|---|---|
| Autenticação local (`packages/core` / auth) | `mod_auth` | `auth` | `SELECT, INSERT, UPDATE, DELETE` em `auth.*` |
| Acervo (`packages/modules/acervo`) | `mod_acervo` | `acervo` | `SELECT, INSERT, UPDATE` em `acervo.obras` + `INSERT` em `auditoria.eventos` |
| Circulação (`packages/modules/circulacao`) | `mod_circulacao` | `circulacao` | `SELECT, INSERT, UPDATE` em `alunos`, `exemplares`, `emprestimos`, `multas` e `reservas`; só `SELECT, INSERT` em `exclusoes_de_emprestimo`; só `SELECT, UPDATE` em `tabelas_de_multa` + `INSERT` em `auditoria.eventos` |
| Aquisição (`packages/modules/aquisicao`) | `mod_aquisicao` | `aquisicao` | `SELECT, INSERT, UPDATE` em `pedidos` e `itens_do_pedido`; só `SELECT, INSERT` em `recebimentos` e `exemplares_recebidos` + `INSERT` em `auditoria.eventos` |
| Avisos (`packages/modules/avisos`) | `mod_avisos` | `avisos` | `SELECT, INSERT` em `avisos.envios` + `INSERT` em `auditoria.eventos` |
| Leitura da auditoria (`packages/modules/auditoria`) | `auditoria_reader` | `auditoria` | Somente `SELECT` em `auditoria.eventos` |

Até a `0008` havia um sétimo schema, `configuracao`, só com o valor diário da multa; a `0009` levou a tabela para `circulacao` e o removeu ([ADR-0035](../../docs/adr/0035-valor-da-multa-na-circulacao.md)). A role `mod_configuracao` continua existindo no servidor, sem privilégio nenhum.

A aplicação executa com uma identidade base sem permissões diretas (`app`, `NOINHERIT`) e, a cada `UnitOfWork`, veste a role do módulo com `SELECT set_config('role', '<role>', true), set_config('search_path', '<schema>, public', true)`.

## 3. Tabela de controle (`meta.schema_migrations`)

```sql
CREATE TABLE IF NOT EXISTS meta.schema_migrations (
  version      text        PRIMARY KEY,
  name         text        NOT NULL,
  checksum     text        NOT NULL,
  applied_at   timestamptz NOT NULL DEFAULT now(),
  execution_ms integer     NOT NULL
);
```

## 4. Algoritmo do runner (`migrate` e `status`)

1. Adquire trava consultiva de sessão `SELECT pg_advisory_lock(20261110)` (em PostgreSQL em rede; em `PGlite` em processo único, também é válida na sessão).
2. Garante `CREATE SCHEMA IF NOT EXISTS meta` e `meta.schema_migrations`.
3. Lê `contracts/db/migrations/*.sql` em ordem crescente e lê `meta.schema_migrations`:
   - toda versão já aplicada precisa existir no disco com o **mesmo checksum** (senão falha citando `checksum` ou `ausente`);
   - toda versão pendente precisa ser **maior** que a maior versão aplicada (senão falha com `fora de ordem`).
4. Para cada arquivo pendente, abre transação própria, aplica `set_config('search_path', 'public', true)` e `set_config('lock_timeout', '5s', true)`, executa o SQL completo, grava o registro em `meta.schema_migrations` e faz `COMMIT`. Em erro, executa `ROLLBACK` e libera a trava.
5. Libera `SELECT pg_advisory_unlock(20261110)` em bloco `finally`.

`statusJson()` não cria o schema `meta` nem altera o banco: devolve `{ applied, pending, errors }`.

## 5. Compatibilidade PostgreSQL 18 e PGlite

- Os `id` (`uuid PRIMARY KEY`) são UUIDv7 gerados pela aplicação (`packages/core/src/ids.ts`), evitando dependência exclusiva da função `uuidv7()` do PostgreSQL 18 quando os testes e o modo embarcado rodam em `PGlite` (PostgreSQL 17 WASM).
- Nenhuma migration contém senhas ou credenciais literais (`AGENTS.md`, regra de segredos).
