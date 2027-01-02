# Plano de Implementação: Circulação — Empréstimos, Devoluções, Reservas e Multas

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/circulacao.yaml`, `contracts/db/migrations/0003_circulacao.sql`, para a História 6, `0008_cancelar_emprestimo.sql` e `0011_excluir_emprestimo.sql`, que troca os nomes, e, para a História 7, `0009_multa_na_circulacao.sql`.
- **ADRs aplicadas**: ADR-0006 (`CodigoDeBarras`), ADR-0007 (multa em tabela auditada), ADR-0013 (auditoria atômica e `afterCommit`), ADR-0015 (fatias verticais híbridas), ADR-0016 (`mod_circulacao`, sem FK cruzada), ADR-0017 (cópia local `circulacao.alunos`), ADR-0021 (`versao` + `409`), ADR-0023 (ACL Secretaria + Conformista Calendário), ADR-0024 (`ExemplarDevolvido` v1), ADR-0025 (VOs e máquina de estados), ADR-0034 (empréstimo registrado por engano), ADR-0038 (nomes dos casos de uso), ADR-0035 (o valor da multa é da Circulação), ADR-0036 (relatórios como fatias de leitura).

## 2. Estrutura no monorepo e fronteiras

```text
packages/modules/circulacao/
├─ package.json                   exports: ./publico, ./module
├─ publico/
│  └─ index.ts                    CirculacaoDeps, InMemorySecretaria, CalendarioConformistaClient, ClockPort e portas
├─ dominio/
│  ├─ objetos-de-valor.ts         CodigoDeBarras, Matricula, Dinheiro, Email, ClockPort
│  ├─ calendario.ts               CalendarioAcademico, calcularDataPrevista, contarDiasDeAtraso (Conformista)
│  ├─ exemplar.ts                 Exemplar + estados (disponivel | emprestado | reservado | baixado)
│  ├─ emprestimo.ts               Emprestimo + renovar + encerrar + excluir
│  ├─ multa.ts                    Multa + Dinheiro + quitar
│  ├─ tabela-de-multa.ts          TabelaDeMulta (1..100000 centavos, `versao`, sem mudança quando o valor é igual)
│  ├─ tabela-de-multa.test.ts     Limites e `antes`/`depois`
│  ├─ reserva.ts                  Reserva + atribuirExemplar + concluir + expirar + cancelar
│  ├─ aluno.ts                    Agregado Aluno (RN-01, RN-02, RN-03)
│  ├─ ports.ts                    Repositórios, SecretariaPort, CalendarioAcademicoPort
│  └─ circulacao-dominio.test.ts Testes puros do domínio de circulação
├─ infraestrutura/
│  ├─ tradutor-da-secretaria.ts   ACL (discente -> AlunoDaSecretaria)
│  ├─ calendario-client.ts        Conformista (dias_letivos)
│  ├─ kysely-circulacao-repo.ts   Consultas SQL em circulacao.*
│  ├─ in-memory-circulacao-repo.ts
│  ├─ tabela-de-multa-repository.ts KyselyTabelaDeMultaRepository + InMemoryTabelaDeMultaRepository
│  ├─ integracoes.test.ts         Testes da ACL Secretaria e Conformista Calendário
│  └─ circulacao.integration.test.ts Testes PGlite (constraints, concorrência e version-conflict)
├─ fatias/
│  ├─ listar-exemplares/
│  ├─ inserir-exemplar/
│  ├─ excluir-exemplar/
│  ├─ visualizar-disponibilidade-da-obra/
│  ├─ inserir-emprestimo/
│  ├─ renovar-emprestimo/
│  ├─ inserir-devolucao/
│  ├─ excluir-emprestimo/
│  ├─ inserir-reserva/
│  ├─ retirar-exemplar-reservado/
│  ├─ expirar-reserva/
│  ├─ cancelar-reserva/
│  ├─ quitar-multa/
│  ├─ visualizar-tabela-de-multa/
│  ├─ atualizar-tabela-de-multa/
│  ├─ visualizar-resumo-do-aluno/
│  ├─ relatar-reservas-por-aluno/
│  └─ relatar-obras-mais-emprestadas/
└─ module.ts
```

## 3. Estratégia de testes (Pirâmide + Mutação)

- **Domínio puro** (`dominio/*.test.ts`):
  - `Exemplar`: todas as transições válidas e proibidas (`[1.3]`, `[2.4]`, `[5.2]`).
  - `Aluno` + `Emprestimo`: limite 3 empréstimos (`< 3` vs `=== 3` -> mutação!), bloqueio por multa pendente, bloqueio de renovação por reserva aguardando (`[1.2]`, `[1.4]`, `[4.2]`).
  - `calendario`: `calcularDataPrevista` pulando finais de semana e feriados + `contarDiasDeAtraso` com limites (`0`, `1`, `3` dias).
- **Fatias em memória**: cobrir `[1.1]`..`[5.4]` incluindo falha injetada na gravação da multa provando rollback/ausência de `afterCommit`.
- **Integração PostgreSQL (PGlite)**: `UNIQUE emprestimos_um_ativo_por_exemplar_idx`, `UNIQUE reservas_uma_ativa_por_aluno_e_obra_idx`, `UNIQUE codigo_de_barras`, concorrência de empréstimo paralelo (`[1.6]`), `version-conflict` (`[4.4]`).
- **API E2E + React**: cenários completos ponta a ponta (`[5.5]`, `[6.10]`).
- **Excluir empréstimo** (`[6.1]`–`[6.10]`): domínio (`Emprestimo.excluir`), fatia em memória, PGlite (a exclusão só se acrescenta e só uma entre duas simultâneas vale), rota em `excluir-emprestimo.e2e.test.ts` e tela do balcão.
- **Valor diário da multa** (`[7.1]`–`[7.6]`): domínio (`TabelaDeMulta`), fatia em memória, PGlite (multa antiga preservada depois do reajuste), a migration `0009` levando o valor e a versão que já existiam, HTTP em `api.e2e.test.ts` e tela com `VersionConflictBanner`.
- **Cancelar reserva** (`[8.1]`–`[8.8]`): domínio (`Reserva.cancelar`), fatia em memória, PGlite (a próxima da fila é avisada depois do `COMMIT`; a fila da obra fica presa até o fim da transação), rota em `relatorios.e2e.test.ts` e as duas telas em `relatorios.test.tsx`. Expirar e cancelar passam o exemplar adiante pela mesma função, `repassarExemplarDaReserva`.
- **Relatórios** (`[9.1]`–`[9.7]`, `[10.1]`–`[10.4]`): fatias em memória com datas fixas, o mesmo resultado no PGlite (os dois repositórios contra os mesmos dados), as validações do período no contrato e a tela com MSW.
