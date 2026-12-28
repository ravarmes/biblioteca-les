# Especificação: Consulta da Trilha de Auditoria

**Pasta da fatia**: `specs/007-auditoria/`
**Data**: 2026-11-10 (separada da spec 005 em 28/12/2026)
**Status**: Implementada
**Módulo(s)**: `auditoria` (`auditoria_reader`)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Consultar a trilha de auditoria (`auditoria.eventos`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária abre a aba "Auditoria" ou chama `GET /api/v1/eventos-de-auditoria` podendo filtrar por `acao`, `atorId`, `tipoRecurso`, `recursoId`, `resultado`, período (`de` inclusivo a `ate` exclusivo), `limit` e `cursor`.
2. O módulo `auditoria` abre transação somente de leitura com a role `auditoria_reader` (`SELECT` exclusivo em `auditoria.eventos`).
3. Devolve os eventos ordenados do mais recente ao mais antigo (`id DESC`) com `nextCursor`.

**Fluxos alternativos / exceções**:
- **1a.** Usuário `aluno` tenta consultar `GET /api/v1/eventos-de-auditoria` -> `403 /problems/forbidden`.
- **1b.** `de` posterior ou igual a `ate`, cursor inválido ou `limit` fora de `1..100` -> `400 /problems/validation-error`.

**Critérios de aceite**:

- **[1.1]** **Dado** operações auditadas (`obra.catalogada`, `emprestimo.criado`, `exemplar.devolvido`, `tabela_de_multa.atualizada`), **quando** a bibliotecária chama `GET /api/v1/eventos-de-auditoria`, **então** vê os eventos em ordem `id DESC` com ator, ação, resultado, `requestId` e `alteracoes`.
- **[1.2]** **Dado** filtros `?acao=tabela_de_multa.atualizada&resultado=sucesso` ou janela `?de=...&ate=...` ou paginação por `cursor`, **quando** consulta, **então** retorna apenas os eventos correspondentes sem pular nem repetir itens; `de >= ate` responde `400 /problems/validation-error`.
- **[1.3]** **Dado** um `aluno` autenticado, **quando** chama `GET /api/v1/eventos-de-auditoria`, **então** recebe `403 /problems/forbidden`.
- **[1.4]** **Dado** a tela React de "Configurações e Auditoria", **quando** a bibliotecária salva um novo valor de multa, **então** consegue revisar logo abaixo os eventos auditados (`[1.1]`).

### Casos de borda

- `auditoria_reader` tentando `INSERT` ou `UPDATE` em `auditoria.eventos` é recusada pelo próprio PostgreSQL -> verificado em teste de integração SQL.

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato em `contracts/openapi/paths/auditoria.yaml`.
- Tabela `auditoria.eventos` (`0006_auditoria.sql`).

### Regras de negócio, Auditoria e Telemetria

- Quem grava os eventos é o mediador, na transação de cada caso de uso (ADR-0013); este módulo só lê.
- Leitura em `GET /api/v1/eventos-de-auditoria` não grava evento próprio na auditoria (ADR-0012).

## Critérios de sucesso *(obrigatório)*

- **CS-001**: A bibliotecária encontra quem mudou o quê e quando, com filtros e paginação, sem que a aplicação consiga alterar um evento gravado.

## Fora do escopo

- Exportar a trilha para outro sistema.
