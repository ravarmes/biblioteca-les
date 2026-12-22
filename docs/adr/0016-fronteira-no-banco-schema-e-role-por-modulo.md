# ADR-0016: Fronteira no banco — schema e role por módulo

- **Status**: Aceita
- **Data**: 2026-11-10

## Contexto e problema

Limitar acesso entre módulos apenas por regras de lint deixa o banco aberto: qualquer query ad hoc num repositório poderia fazer `JOIN` entre tabelas de `acervo` e `circulacao`.

## Decisão

No PostgreSQL:

- Cada módulo possui um **schema** próprio (`acervo`, `circulacao`, `avisos`, `configuracao`, `auditoria`) e uma **role `NOLOGIN`** dedicada (`mod_acervo`, `mod_circulacao`, `mod_avisos`, `mod_configuracao`, `auditoria_reader`).
- A role de conexão da aplicação (`app`) é `LOGIN NOINHERIT`, sem permissões diretas em tabelas.
- Toda transação na `UnitOfWork` inicia com `SELECT set_config('search_path', $1, true), set_config('role', $2, true)`, vestindo a role do módulo apenas até o fim da transação (`LOCAL`).
- Todas as roles de escrita recebem apenas `USAGE` e `INSERT` em `auditoria.eventos`; somente `auditoria_reader` possui `SELECT` em `auditoria.eventos`. Nenhuma role de módulo possui `UPDATE` ou `DELETE` na auditoria.

## Consequências

- Positivas: vazamento de query cruzada falha no próprio PostgreSQL com erro de permissão.
- Negativas: chamada entre módulos precisa ocorrer em unidade de trabalho separada (executada no estágio `prepare` ou após o `COMMIT`), sem chave estrangeira inter-schemas.
