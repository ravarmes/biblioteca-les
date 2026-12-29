# Tarefas: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Entrada**: [spec.md](spec.md) e [plan.md](plan.md)

Nenhuma tarefa começa antes da aprovação da spec pelo autor. Cada fase fecha sozinha: termina com os portões verdes e pode ser revisada (`revisor-codigo`) antes da seguinte. Dentro de cada tarefa de código vale a ordem do TDD: primeiro o teste vermelho, com o número do critério no nome; depois o código mínimo que o deixa verde; por fim a refatoração com a suíte verde.

Ordem das fases: contrato e banco -> domínio -> fatias da Aquisição -> Avisos -> Circulação -> composição da API -> tela -> documentação. Os Avisos vêm antes do assinante da Circulação porque a Circulação chama a `AvisosFacade`: com o consumidor do `ExemplarNovoReservado` v1 pronto, a fase da Circulação fecha com o `typecheck` verde, sem implementação provisória.

## Fase 1: Contrato e Banco (bloqueante, zona sensível)

Critérios de contrato: `[1.2]`, `[1.3]`, `[3.5]` (código repetido no corpo), `[4.5]`, CS-004.

- [x] T001 Escrever `contracts/openapi/paths/aquisicao.yaml` com as sete rotas, a tag `aquisicao` e as rotas em `openapi.yaml`, os esquemas em `components/schemas.yaml`, os `type` `/problems/situacao-do-pedido-invalida` e `/problems/recebimento-excede-pedido` em `components/problems.yaml` e na descrição de `Conflict` em `components/common.yaml`; em `paths/circulacao.yaml`, a descrição do `201` do cadastro de exemplar passa a dizer `disponivel` ou `reservado` (`[9.1]`).
- [x] T002 Criar o esqueleto do pacote `packages/modules/aquisicao/` (`package.json` com `exports` `./publico` e `./module`) e escrever, antes da migration, o teste PGlite em `infraestrutura/aquisicao.integration.test.ts`: tabelas e `CHECK`s da seção 2.5 do plano, `UNIQUE (codigo_de_barras)`, privilégios da role e `permission denied` de `mod_aquisicao` em `circulacao.exemplares` e `acervo.obras` (CS-004).
- [x] T003 Escrever `contracts/db/migrations/0007_aquisicao.sql` (role `mod_aquisicao`, `GRANT` para `app`, schema, tabelas, índices, privilégios e `INSERT` em `auditoria.eventos`) até o T002 passar, acrescentar a migration e a role em `contracts/db/README.md` e atualizar `packages/core/src/db/migrator/migrator.integration.test.ts` (lista `0001`..`0007` e o nome do teste).
- [x] T004 Escrever em `packages/contract/src/contracts.test.ts` os testes dos esquemas novos (quantidade e preço `0`/`1`, `nomeFornecedor` só com espaços, `itens` e `exemplares` vazios ou com 101 elementos, código repetido no mesmo corpo, eventos com `versaoEsquema: 2` ou campo extra) e implementar em `packages/contract/src/index.ts` os esquemas, DTOs, `SituacaoDoPedidoSchema`, `ExemplaresRecebidosEventV1Schema`, `ExemplarNovoReservadoEventV1Schema` e os dois códigos de problema; acrescentar os títulos e o status `409` em `PROBLEM_CATALOG` (`packages/core/src/http/problems.ts`) com o teste de `core.test.ts`.
- [x] T005 Declarar em `packages/modules/circulacao/publico/index.ts` só o tipo `CirculacaoFacade { tratarExemplaresRecebidos, buscarCodigosDeBarrasCadastrados }`, o contrato entre os dois módulos; a implementação vem na Fase 5.
- [x] T006 Checkpoint: `npm run contract:lint`, `npm run typecheck`, `npm run deps:check`, `npm test`, `npm run docs:check`.

## Fase 2: Domínio da Aquisição (TDD puro, sem banco)

Critérios (parte do domínio): `[1.1]`, `[1.2]`, `[1.3]`, `[2.1]`, `[2.2]`, `[3.1]`–`[3.4]`, `[6.1]`–`[6.3]`, `[8.1]`–`[8.3]`.

- [x] T007 Escrever `dominio/aquisicao-dominio.test.ts` com um teste por critério e por limite: `Dinheiro` (centavos inteiros, soma, multiplicação, recusa de negativo e de decimal), `NomeDoFornecedor` (espaços nas pontas, vazio, 200 e 201 caracteres), `CodigoDeBarras` (normalização da ADR-0006), `Pedido.abrir` (quantidade e preço `0` recusados e `1` aceitos, totais `8990` + `13500` = `22490`), `enviar`, `cancelar` e `encerrar` em cada um dos seis estados, `encerrar` mantendo `quantidadeRecebida` e o saldo, `receber` com falta 1 (passa), um a mais do que falta (recusa o lote inteiro), pedido `aberto`, `cancelado`, `encerrado` e `recebido`, `itemId` fora do pedido e `versao` defasada.
- [x] T008 Implementar `dominio/dinheiro.ts`, `dominio/objetos-de-valor.ts`, `dominio/pedido.ts` (`Pedido`, `ItemDoPedido`, `Recebimento`, ordem das conferências da seção 2.2 do plano), `dominio/eventos.ts` (`ExemplaresRecebidos`) e `dominio/ports.ts` (`PedidoRepository`, `ClockPort`), sem importar `@biblioteca/contract`, `kysely` nem `hono`.
- [x] T009 Checkpoint: `npm test` (domínio), `npm run deps:check`, `npm run typecheck` e `npm run mutation` com nota ≥ 80% em `packages/modules/aquisicao/dominio/`.

## Fase 3: Infraestrutura e Fatias da Aquisição

Critérios: `[1.1]`–`[1.5]`, `[2.1]`–`[2.3]`, `[3.1]`–`[3.7]`, `[6.1]`–`[6.3]`, `[7.1]`, `[7.2]`, `[8.1]`–`[8.3]`.

- [x] T010 Escrever os testes PGlite do repositório (`salvar` com `WHERE versao`, código repetido em dois recebimentos -> `codigo-de-barras-ja-cadastrado`, `CHECK` violado -> `recebimento-excede-pedido`, dois recebimentos em paralelo com a mesma `versao` `[3.6]`, rollback com falha injetada `[3.7]`) e implementar `infraestrutura/aquisicao-scope.ts`, `infraestrutura/system-clock.ts`, `KyselyPedidoRepository` e `InMemoryPedidoRepository`.
- [x] T011 Escrever em `fatias/aquisicao-fatias.test.ts` os testes de `[1.1]`–`[1.5]`, `[2.1]`–`[2.3]`, `[6.1]`–`[6.3]` e `[8.1]`–`[8.3]` (com `AcervoFacade` falsa e relógio fixo) e implementar `fatias/compartilhado.ts`, `abrir-pedido`, `enviar-pedido`, `cancelar-pedido` e `encerrar-pedido` (`endpoint.ts` + `handler.ts`).
- [x] T012 Escrever os testes de `[3.1]`–`[3.7]` com uma `CirculacaoFacade` falsa (que registra os eventos recebidos e responde os códigos já cadastrados) e implementar `receber-exemplares`, com `buscarCodigosDeBarrasCadastrados` no `prepare` (nenhuma fachada dentro da transação, plano §2.3), a tradução do evento de domínio para `ExemplaresRecebidosEventV1` e a publicação no `afterCommit`.
- [x] T013 Escrever os testes de `[7.1]` e `[7.2]` (filtro por `situacao`, cursor `id DESC` sem repetir, títulos vindos da `AcervoFacade`, `404`) e implementar `listar-pedidos` e `consultar-pedido` lendo a página (ou o pedido) e os títulos no `prepare` e só mapeando no `handle`, como o `listar-exemplares`, e `module.ts` (`registrarAquisicaoModule`).
- [x] T014 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check` (a Aquisição importa só `acervo/publico` e `circulacao/publico`) e `npm run mutation` com nota ≥ 80% nos `handler.ts` da Aquisição.

## Fase 4: Avisos — consumidor do `ExemplarNovoReservado` v1

Critérios: `[5.1]`, `[5.2]`.

- [x] T015 Escrever em `avisos/dominio/aviso.test.ts` o teste do texto do aviso de exemplar novo (título, código, prazo, "exemplar novo" e nunca "devolvido") e da chave `res-<reservaId>`, e implementar `montarAvisoDeExemplarNovoReservado` em `dominio/aviso.ts`.
- [x] T016 Escrever em `fatias/avisos-fatias.test.ts` os testes de `[5.1]` e `[5.2]` (inclusive a reentrega com outro `eventoId` e a mesma chave já usada por um aviso de devolução) e implementar `fatias/enviar-aviso-de-exemplar-novo/handler.ts` e `AvisosFacade.tratarExemplarNovoReservado` em `publico/index.ts`; atualizar os falsos de `AvisosFacade` nos testes da Circulação e da composição.
- [x] T017 Acrescentar em `infraestrutura/avisos.integration.test.ts` duas entregas concorrentes do mesmo `ExemplarNovoReservado` v1 (`Promise.all`) com um só e-mail.
- [x] T018 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run mutation` (Avisos ≥ 80%) e os critérios da spec 004 continuam verdes.

## Fase 5: Circulação — assinante do `ExemplaresRecebidos` v1, cadastro manual e fila de reserva

Critérios: `[4.1]`–`[4.6]`, `[9.1]`, `[9.2]`.

- [x] T019 Escrever em `circulacao/dominio/circulacao-dominio.test.ts` os testes de `Exemplar.cadastrarReservado` (nasce `reservado`, `versao = 1`) e o teste que mantém proibida a transição `disponivel -> reservado`, e implementar a fábrica em `dominio/exemplar.ts` (ADR-0032).
- [x] T020 Acrescentar `buscarExemplaresPorCodigosDeBarras` à porta e aos dois repositórios da Circulação, com teste em memória e no PGlite.
- [x] T021 Escrever em `fatias/circulacao-fatias.test.ts` os testes de `[4.1]`–`[4.6]` (obra sem fila, fila com `A` e `B`, 1 reserva e 2 exemplares, 3 reservas e 2 exemplares, reentrega, `versaoEsquema: 2`, falha no segundo exemplar e reentrega) e implementar o ajudante `cadastrarExemplarNovo` e `montarExemplarNovoReservadoEventV1` em `fatias/compartilhado.ts` e `fatias/cadastrar-exemplares-recebidos/handler.ts` (títulos pela `AcervoFacade` no `prepare`); acrescentar em `infraestrutura/circulacao.integration.test.ts` o rollback do evento inteiro e a reentrega no PGlite (`[4.6]`).
- [x] T022 Implementar `criarCirculacaoFacadeEmProcesso(mediator, db, deps)` em `publico/index.ts` (`tratarExemplaresRecebidos` valida o evento e chama o caso de uso; `buscarCodigosDeBarrasCadastrados` é leitura `readOnly`), com teste da fachada.
- [x] T023 Escrever os testes de `[9.1]` e `[9.2]` e trocar `Exemplar.cadastrar` por `cadastrarExemplarNovo` em `fatias/cadastrar-exemplar/handler.ts` (ADR-0032), auditando `reservaAtendidaId`; atualizar os testes do `cadastrar-exemplar` que fixam `disponivel` ou o `changes` exato da auditoria, e acrescentar ao `[5.1]` da spec 003 só a nota que aponta o `[9.1]`, se ainda não estiver lá.
- [x] T024 Checkpoint: `npm test` (inclusive os critérios da spec 003), `npm run typecheck`, `npm run deps:check` (a Circulação não importa a Aquisição) e `npm run mutation` (Circulação ≥ 80%).

## Fase 6: Composição da API e Ponta a Ponta

Critérios: `[1.5]`, `[5.3]`, `[9.1]` e a borda HTTP de `[1.2]`, `[3.5]`, `[7.1]`, `[7.2]`.

- [x] T025 Escrever em `apps/api-node/src/api.e2e.test.ts` os testes `[spec 006 [1.5]]` (as sete rotas com aluno, `it.each`), `[spec 006 [5.3]]` (obra com um exemplar emprestado a `C`; recebimento -> reserva `pronta` e 1 aviso para `A`, nada para `B`), `[spec 006 [9.1]]` (cadastro manual com fila -> `reservado` e 1 aviso) e os `400` de borda, e alterar `composition.ts`: `aquisicao` em `AVAILABLE_MODULES`, erro de partida se faltar `acervo` ou `circulacao` no processo, montagem da `CirculacaoFacade` em processo e `registrarAquisicaoModule`.
- [x] T026 Conferir que `split.accept.test.ts` continua verde e que `MODULES=acervo` não sobe a Aquisição.
- [x] T027 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run build:api`.

## Fase 7: Tela React da Bibliotecária

Critérios: `[7.3]`, `[8.4]`.

- [x] T028 Escrever os testes `[spec 006 [7.3]]` e `[spec 006 [8.4]]` com MSW (abrir pedido com obra do catálogo e preço em reais, enviar, receber lendo códigos com a contagem do que falta, recusas de recebimento acima do pedido, código repetido e estado inválido, `VersionConflict`, "Encerrar pedido" só em pedido recebido em parte e saldo "não entregue" depois, aluno sem o menu e com o aviso de área exclusiva) e implementar `pages/AquisicaoPage.tsx`, a rota `/aquisicoes` em `router.tsx`, o item `nav.aquisicao` em `app-shell.tsx`, os hooks em `api/queries.ts`, as chaves em `i18n/pt-BR.json` e os manipuladores em `mocks/handlers.ts`.
- [x] T029 Checkpoint: `npm test`, `npm run typecheck`, `npm run deps:check`, `npm run build:web`.

## Fase 8: Documentação e Portões Finais

- [x] T030 Atualizar `docs/dominio.md`: RN-09 a RN-13 na tabela de regras, Aquisições implementada em §3, a linguagem de `Pedido`, `ItemDoPedido`, `Recebimento` e fornecedor em §4, o mapa de contexto em §5 (Acervo -> Aquisição pela `AcervoFacade`; Aquisição -> Circulação por `ExemplaresRecebidos` v1; Circulação -> Avisos por `ExemplarNovoReservado` v1), a entrada `[*] --> reservado` na máquina do `Exemplar` em §6 e a máquina do pedido.
- [x] T031 Atualizar `docs/architecture.md`, `docs/architecture.html`, as páginas de `docs/architecture/` e os JSON de `docs/architecture/specs/` (sexto módulo, schema e role `mod_aquisicao`, as duas fachadas novas), a página `07-codigo-por-contexto.html` (Aquisição deixa de ser "só no desenho"), o `README.md` e o `AGENTS.md` (lista de módulos, regra 4 com `mod_aquisicao`, glossário). As ADRs aceitas, como a 0017, não se editam (ADR-0001): a tabela de schemas atualizada mora no `contracts/db/README.md` e na arquitetura.
- [x] T032 Marcar a spec, o plano e estas tarefas como implementados, a spec 006 como "Implementada" em `specs/README.md`, e as ADR-0031 e ADR-0032 como "Aceita" no `docs/adr/README.md`.
- [x] T033 Rodar e registrar a evidência dos portões da regra 8 do `AGENTS.md`: `npm run docs:check`, `npm run contract:lint`, `npm run typecheck`, `npm run deps:check`, `npm test`, `npm run mutation` (≥ 80% em domínio e fatias) e `npm run build`; depois a revisão independente pelo `revisor-codigo` (ADR-0029). Push só com o ok do autor.

## Fase 9: Relatório de compras por fornecedor (História 10)

- [x] T034 Contrato, `somarComprasPorFornecedor` na porta e nos dois repositórios e a fatia `relatar-compras-por-fornecedor` (`[10.1]`–`[10.3]`).
- [x] T035 O relatório na página `/relatorios` (`[10.4]`), com todos os portões.
