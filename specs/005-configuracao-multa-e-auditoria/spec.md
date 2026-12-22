# Especificação: Tabela de Multa e Consulta da Auditoria

**Pasta da fatia**: `specs/005-configuracao-multa-e-auditoria/`
**Data**: 2026-11-10
**Status**: Implementada
**Módulo(s)**: `configuracao` (`mod_configuracao`) · `auditoria` (`auditoria_reader`)

## Cenários de uso e critérios de aceite *(obrigatório)*

### História 1 — Consultar e atualizar o valor diário da multa com auditoria (Prioridade: P1)

**Ator**: Bibliotecária (`bibliotecaria`) e Aluno (`aluno`, apenas leitura)
**Fluxo principal (Cockpit)**:
1. O usuário consulta `GET /api/v1/configuracao/tabela-de-multa` e obtém `{ id: "padrao", valorDiarioCentavos: 100, versao: 1, atualizadoEm }` (padrão R\$ 1,00/dia definido na ADR-0007).
2. Quando precisa alterar a tarifa diária sem deploy, a bibliotecária envia `PATCH /api/v1/configuracao/tabela-de-multa` com `{ valorDiarioCentavos, versao }`.
3. O agregado `TabelaDeMulta` valida o intervalo (`1..100000` centavos inteiros), aplica o incremento de `versao` e grava `WHERE id = 'padrao' AND versao = $version`.
4. Na mesma transação (`mod_configuracao`), o Mediador grava em `auditoria.eventos` a ação `tabela_de_multa.atualizada` com `alteracoes: { valorDiarioCentavos: { antes, depois } }` (exigência explícita da ADR-0007).
5. Devoluções futuras em Circulação passam a ler o novo valor por `TabelaDeMultaFacade.valorDiarioAtualCentavos()`, enquanto multas já gravadas preservam o `valor_diario_centavos` vigente no momento da devolução (`RN-04`, `RN-08`).

**Fluxos alternativos / exceções**:
- **2a.** Aluno tenta alterar o valor -> `403 /problems/forbidden`.
- **2b.** Valor `valorDiarioCentavos <= 0`, decimal, ausente ou campo desconhecido -> `400 /problems/validation-error`.
- **3a.** `versao` enviada difere da atual no banco -> `409 /problems/version-conflict` com `currentVersion` (ADR-0021).
- **3b.** `valorDiarioCentavos` igual ao atual com a versão atual -> responde `200` com o registro inalterado, sem incrementar versão nem gerar evento de auditoria.

**Por que esta prioridade**: operacionaliza a ADR-0007 (valor em tabela auditada sem deploy) e demonstra concorrência otimista (`409` + componente `VersionConflict`) e integridade histórica das multas antigas.
**Teste independente**: alterar tarifa de `100` para `250`, conferir `tabela_de_multa.atualizada` em `auditoria.eventos`, tentar gravar com a versão antiga recebendo `409`, e confirmar que nova devolução atrasada usa `250` enquanto multa anterior permaneceu `100`.

**Critérios de aceite**:

- **[1.1]** **Dado** o sistema migrado, **quando** qualquer usuário autenticado chama `GET /api/v1/configuracao/tabela-de-multa`, **então** recebe `200` com `{ id: "padrao", valorDiarioCentavos: 100, versao: 1 }`.
- **[1.2]** **Dado** uma bibliotecária autenticada, **quando** envia `PATCH /api/v1/configuracao/tabela-de-multa` com `{ valorDiarioCentavos: 250, versao: 1 }`, **então** recebe `200` com `versao: 2` e evento `tabela_de_multa.atualizada` em `auditoria.eventos` registrando `antes: 100` e `depois: 250` (ADR-0007).
- **[1.3]** **Dado** uma `versao` defasada ou duas alterações simultâneas, **quando** enviadas, **então** a primeira vence e a segunda recebe `409 /problems/version-conflict` com `currentVersion`.
- **[1.4]** **Dado** um aluno tentando `PATCH /api/v1/configuracao/tabela-de-multa`, **quando** envia, **então** recebe `403 /problems/forbidden`.
- **[1.5]** **Dado** uma multa já registrada a `100` centavos/dia antes da alteração, **quando** a tarifa muda para `250` e ocorre nova devolução com atraso, **então** a multa antiga continua com `valorDiarioCentavos: 100` e a nova usa `250`.

---

### História 2 — Consultar a trilha de auditoria (`auditoria.eventos`) (Prioridade: P2)

**Ator**: Bibliotecária (`bibliotecaria`)
**Fluxo principal (Cockpit)**:
1. A bibliotecária abre a aba "Auditoria" ou chama `GET /api/v1/eventos-de-auditoria` podendo filtrar por `acao`, `atorId`, `tipoRecurso`, `recursoId`, `resultado`, período (`de` inclusivo a `ate` exclusivo), `limit` e `cursor`.
2. O módulo `auditoria` abre transação somente de leitura com a role `auditoria_reader` (`SELECT` exclusivo em `auditoria.eventos`).
3. Devolve os eventos ordenados do mais recente ao mais antigo (`id DESC`) com `nextCursor`.

**Fluxos alternativos / exceções**:
- **1a.** Usuário `aluno` tenta consultar `GET /api/v1/eventos-de-auditoria` -> `403 /problems/forbidden`.
- **1b.** `from` posterior ou igual a `to`, cursor inválido ou `limit` fora de `1..100` -> `400 /problems/validation-error`.

**Critérios de aceite**:

- **[2.1]** **Dado** operações auditadas (`obra.catalogada`, `emprestimo.criado`, `exemplar.devolvido`, `tabela_de_multa.atualizada`), **quando** a bibliotecária chama `GET /api/v1/eventos-de-auditoria`, **então** vê os eventos em ordem `id DESC` com ator, ação, resultado, `requestId` e `alteracoes`.
- **[2.2]** **Dado** filtros `?acao=tabela_de_multa.atualizada&resultado=sucesso` ou janela `?de=...&ate=...` ou paginação por `cursor`, **quando** consulta, **então** retorna apenas os eventos correspondentes sem pular nem repetir itens; `de >= ate` responde `400 /problems/validation-error`.
- **[2.3]** **Dado** um `aluno` autenticado, **quando** chama `GET /api/v1/eventos-de-auditoria`, **então** recebe `403 /problems/forbidden`.
- **[2.4]** **Dado** a interface React de "Configurações e Auditoria", **quando** duas abas tentam salvar a multa com a mesma versão, **então** a segunda vê o alerta de conflito de versão com botão "Recarregar dados atuais" e consegue revisar os eventos auditados logo abaixo (`[1.3]`, `[2.1]`).

### Casos de borda

- `auditoria_reader` tentando `INSERT` ou `UPDATE` em `auditoria.eventos` é recusada pelo próprio PostgreSQL -> verificado em teste de integração SQL.
- `PATCH /api/v1/configuracao/tabela-de-multa` com mesmo valor e versão atual -> `200` sem incremento nem evento (`[1.2]`).

## Requisitos *(obrigatório)*

### Requisitos funcionais & Contrato da API

- Contrato em `contracts/openapi/paths/configuracao.yaml` e `contracts/openapi/paths/auditoria.yaml`.
- Tabelas `configuracao.tabelas_de_multa` (`0005_configuracao.sql`) e `auditoria.eventos` (`0006_auditoria.sql`).

### Regras de negócio, Auditoria e Telemetria

- Auditoria: `tabela_de_multa.atualizada` (mudanças `valorDiarioCentavos { antes, depois }`). Leitura em `GET /api/v1/eventos-de-auditoria` não grava evento próprio na auditoria (ADR-0012).

## Critérios de sucesso *(obrigatório)*

- **CS-001**: Valor padrão de multa editável em produção sem deploy, com auditoria garantida na mesma transação e proteção contra edição concorrente via `versao`.

## Fora do escopo

- Tabelas distintas por categoria de obra ou curso — há uma única tarifa diária (`id = 'padrao'`) na versão reduzida da biblioteca (ADR-0007).
