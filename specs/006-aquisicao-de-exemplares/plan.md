# Plano de Implementação: Aquisição de Exemplares — Pedido de Compra, Recebimento e Atendimento da Fila

**Spec**: [spec.md](spec.md)
**Status**: Implementado

## 1. Resumo técnico e aderência à Constituição

- **Contratos**: `contracts/openapi/paths/aquisicao.yaml` (+ `openapi.yaml`, `components/schemas.yaml`, dois `type` em `components/problems.yaml` e em `Conflict` de `components/common.yaml`), `contracts/db/migrations/0007_aquisicao.sql`, esquemas Zod e eventos `ExemplaresRecebidosEventV1` e `ExemplarNovoReservadoEventV1` em `packages/contract`. Não mudam: `ExemplarDevolvidoEventV1`, as migrations `0001`–`0006` (regra 3 do `AGENTS.md`) e `contracts/internal/facades.yaml`.
- **ADRs aplicadas**: ADR-0006, 0009, 0010, 0013, 0014, 0015, 0016, 0017, 0018, 0020, 0021, 0024, 0025, 0028 e 0033 (que substituiu a 0030). **Novas**: [ADR-0031](../../docs/adr/0031-integracao-da-aquisicao-por-eventos.md) (os dois eventos) e [ADR-0032](../../docs/adr/0032-exemplar-novo-atende-a-fila-de-reserva.md) (todo exemplar novo de obra com fila nasce `reservado`).
- **Constituição**: I (contrato antes do código), II (a Aquisição só importa `acervo/publico` e `circulacao/publico`), III (uma transação por contexto, efeito no outro depois do `COMMIT`, idempotente), IV (só `bibliotecaria`), V (um teste por critério, mutação ≥ 80%), VII (auditoria na mesma transação), VIII (migration nova).

## 2. Estrutura no monorepo e fronteiras

### 2.1 Módulo novo `aquisicao`

```text
packages/modules/aquisicao/
├─ package.json            exports ./publico e ./module
├─ publico/index.ts        AquisicaoDeps (só para a composição)
├─ dominio/                dinheiro.ts · objetos-de-valor.ts (NomeDoFornecedor, CodigoDeBarras) · pedido.ts
│                          eventos.ts (ExemplaresRecebidos) · ports.ts (PedidoRepository, ClockPort)
├─ infraestrutura/         aquisicao-scope.ts · system-clock.ts · kysely- e in-memory-pedido-repository.ts
├─ fatias/                 compartilhado.ts · inserir-, enviar-, cancelar-, encerrar-pedido/ · receber-exemplares/
│                          listar-pedidos/ · visualizar-pedido/ · relatar-compras-por-fornecedor/
└─ module.ts               registrarAquisicaoModule(app, mediator, deps)
```

Testes ao lado: `dominio/aquisicao-dominio.test.ts`, `fatias/aquisicao-fatias.test.ts`, `infraestrutura/aquisicao.integration.test.ts`.

### 2.2 O agregado `Pedido`

- `Pedido.abrir({ nomeFornecedor, itens }, now)`: ao menos 1 item; nasce `aberto`, `versao = 1`. `ItemDoPedido`: `quantidade` de 1 a 2147483647 (o `integer` do banco), `precoUnitario: Dinheiro` de 1 a 2147483647 centavos, com o total do item e o do pedido calculados já na abertura (total fora do inteiro seguro -> `validation-error`, nada é gravado), `quantidadeRecebida` de 0 a `quantidade`, `saldo` e `total` calculados.
- `enviar`, `cancelar` e `encerrar(versaoEsperada, now)`: `versao`, depois o estado (`aberto -> enviado`; cancelar só de `aberto` ou `enviado`; encerrar só de `recebido-em-parte`, mantendo `quantidadeRecebida` e o saldo como não entregue).
- `receber(versaoEsperada, linhas, now)` devolve `{ pedido, recebimento, evento }`. Ordem das conferências, como implementada: primeiro o lote lido (confirmação vazia ou código repetido -> `validation-error`), depois `versao` -> estado (`aberto`, `cancelado` e `encerrado` recusados) -> `itemId` do pedido -> por item, `recebido + lidos <= quantidade` (senão `recebimento-excede-pedido`, lote inteiro) -> estado derivado (`recebido-em-parte` ou `recebido`).
- Totais com `Dinheiro.somar` e `Dinheiro.multiplicarPor`, nunca ponto flutuante. Erros com `ProblemError` de `@biblioteca/core`.

### 2.3 Fatias e rotas

**Nenhuma fachada de outro módulo é chamada dentro da transação**: toda chamada à `AcervoFacade` ou à `CirculacaoFacade` fica no `prepare` ou no `afterCommit`. A fachada abre a própria unidade de trabalho; no PGlite (pool de uma conexão) a segunda transação esperaria a primeira para sempre, e no `pg` ocuparia uma segunda conexão. O molde é o `listar-exemplares` da Circulação.

| Fatia | Rota | `prepare` | Transação `mod_aquisicao` | Auditoria |
|---|---|---|---|---|
| `inserir-pedido` | `POST /api/v1/aquisicao/pedidos` | `AcervoFacade.buscarObrasPorIds` (`404` se faltar obra) | `aberto` + `inserir` | `pedido.aberto` |
| `enviar-pedido` | `POST .../{pedidoId}/enviar` | `read` do pedido e depois `AcervoFacade.buscarObrasPorIds` (títulos da resposta) | `enviar` + `salvar` | `pedido.enviado` |
| `receber-exemplares` | `POST .../{pedidoId}/recebimentos` | lê os títulos do pedido (`AcervoFacade`); normaliza códigos; `CirculacaoFacade.buscarCodigosDeBarrasCadastrados` (`409`) | `buscarCodigosDeBarrasRecebidos` (`409`), `receber` + `salvar`; `afterCommit` publica `ExemplaresRecebidos` v1 | `pedido.exemplares_recebidos` |
| `cancelar-pedido` | `POST .../{pedidoId}/cancelar` | `read` do pedido e depois os títulos pela `AcervoFacade` | `cancelar` + `salvar` | `pedido.cancelado` |
| `encerrar-pedido` | `POST .../{pedidoId}/encerrar` | `read` do pedido e depois os títulos pela `AcervoFacade` | `encerrar` + `salvar`; nenhum evento | `pedido.encerrado` |
| `listar-pedidos` | `GET /api/v1/aquisicao/pedidos` | `read(AQUISICAO_SCOPE, …)` da página e depois `AcervoFacade.buscarObrasPorIds` | só mapeia para DTO (`readOnly`) | — |
| `visualizar-pedido` | `GET .../{pedidoId}` | `read(AQUISICAO_SCOPE, …)` do pedido com itens e recebimentos e depois os títulos | só mapeia para DTO (`readOnly`) | — |

Todas com `allowedRoles: ["bibliotecaria"]`; as escritas recebem `versao` no corpo. O `afterCommit` roda depois do `COMMIT` e antes da resposta; uma falha nele não desfaz o recebimento (`onAfterCommitError`, que a composição da API registra em `apps/api-node/src/after-commit-log.ts`: uma linha JSON com o caso de uso, o código e a mensagem do erro, sem dado pessoal).

### 2.4 Mudanças na Circulação e nos Avisos

- `circulacao/dominio/exemplar.ts`: fábrica `Exemplar.cadastrarReservado` (ADR-0032). Porta e repositórios: `buscarExemplaresPorCodigosDeBarras`.
- `circulacao/fatias/compartilhado.ts`: ajudante `inserirExemplarNovo` (ADR-0032): uma só leitura da fila (`buscarProximaReservaDaFila`) -> `Exemplar.cadastrarReservado` + `promoverReserva` com a versão lida (mudança paralela da reserva = `version-conflict`; a devolução e a expiração usam o `promoverReservaMaisAntiga`, que lê e promove) e um `ExemplarNovoReservado` v1 no `afterCommit`, ou `Exemplar.cadastrar`; com `{ seAusente: true }` usa `inserirExemplarSeAusente`; e `montarExemplarNovoReservadoEventV1`.
- `circulacao/fatias/inserir-exemplares-recebidos/handler.ts` (sem rota): `prepare` lê os títulos pela `AcervoFacade`; a transação percorre os exemplares na ordem do evento (quem decide se o código já existe é o `inserirExemplarSeAusente`, `ON CONFLICT (codigo_de_barras) DO NOTHING`, e não uma consulta anterior: código existente -> ignora; senão `inserirExemplarNovo`) e audita `exemplar.cadastrado`.
- `circulacao/fatias/inserir-exemplar/handler.ts` (alterado, `[9.1]`, `[9.2]`): troca `Exemplar.cadastrar` por `inserirExemplarNovo` e audita `reservaAtendidaId`; o `prepare` já lê o título. Os testes do `inserir-exemplar` que fixam `disponivel` ou o `changes` exato da auditoria mudam junto, e o `[5.1]` da spec 003 ganha a nota que aponta o `[9.1]`.
- `circulacao/publico/index.ts`: `CirculacaoFacade { tratarExemplaresRecebidos, buscarCodigosDeBarrasCadastrados }` e `criarCirculacaoFacadeEmProcesso(mediator, db, deps)`; `buscarCodigosDeBarrasCadastrados` é leitura `readOnly` em `mod_circulacao`, como a `AcervoFacade` em processo.
- `avisos`: `montarAvisoDeExemplarNovoReservado` em `dominio/aviso.ts`, fatia `enviar-aviso-de-exemplar-novo` e `AvisosFacade.tratarExemplarNovoReservado`; `avisos.envios` não muda. Os falsos de `AvisosFacade` nos testes ganham o método novo.

### 2.5 Banco: schema `aquisicao` e role `mod_aquisicao`

| Tabela | Colunas | Restrições |
|---|---|---|
| `pedidos` | `id`, `nome_fornecedor`, `situacao`, `versao`, `criado_em`, `enviado_em`, `cancelado_em`, `encerrado_em`, `atualizado_em` | `CHECK` da `situacao` (6 valores) e de `char_length(nome_fornecedor)` 1..200; índice `(situacao, id DESC)` |
| `itens_do_pedido` | `id`, `pedido_id` (FK), `obra_id` (sem FK), `quantidade`, `preco_unitario_centavos`, `quantidade_recebida` | `quantidade >= 1`, `preco_unitario_centavos >= 1`, `quantidade_recebida BETWEEN 0 AND quantidade` |
| `recebimentos` | `id`, `pedido_id` (FK), `recebido_em` | só acréscimo |
| `exemplares_recebidos` | `id`, `recebimento_id` (FK), `item_do_pedido_id` (FK), `codigo_de_barras` | `UNIQUE (codigo_de_barras)`; só acréscimo |

A `0007` cria a role (`DO $$` idempotente, como a `0001`), faz `GRANT mod_aquisicao TO app`, dá `USAGE` nos schemas `aquisicao` e `auditoria`, `INSERT` em `auditoria.eventos`, `SELECT, INSERT, UPDATE` em pedidos e itens e só `SELECT, INSERT` em recebimentos. `contracts/db/README.md` ganha a migration e a role.

### 2.6 Contrato, composição e tela

- `packages/contract`: os dois códigos de problema (e o `PROBLEM_CATALOG` de `packages/core/src/http/problems.ts`), `SituacaoDoPedidoSchema`, requisições `.strict()` (`itens` e `exemplares` com 1 a 100 elementos, códigos sem repetição), DTOs de pedido, item, recebimento e página, os dois eventos. Em `circulacao.yaml`, a descrição do `201` do cadastro de exemplar passa a dizer `disponivel` ou `reservado`.
- `apps/api-node/src/composition.ts`: `aquisicao` em `AVAILABLE_MODULES`; com ele ativo, a partida exige `acervo` e `circulacao` no mesmo processo e monta a `CirculacaoFacade` em processo.
- `apps/web-react`: `AquisicaoPage.tsx` em `/aquisicoes` (`ExigirBibliotecaria`), item `nav.aquisicao`, hooks, chaves `pt-BR` e MSW. Preço digitado em reais e enviado em centavos; leitor de código com o campo em foco e contagem do que falta por item; ação "Encerrar pedido" só em pedido recebido em parte, e saldo "não entregue" no pedido encerrado.

## 3. Estratégia de testes (Pirâmide + Mutação)

Um teste por critério, com o número no nome; nos testes de ponta a ponta e da tela, o prefixo `[spec 006 [n.n]]`.

- **Domínio puro** (`aquisicao-dominio.test.ts`, `circulacao-dominio.test.ts`): limites `0`/`1` de quantidade e preço, estados de `enviar`, `cancelar`, `encerrar` e `receber`, falta 1 contra um a mais, `Exemplar.cadastrarReservado` e a proibição de `disponivel -> reservado` (`[1.1]`–`[1.3]`, `[2.2]`, `[3.2]`–`[3.4]`, `[6.1]`–`[6.3]`, `[8.1]`–`[8.3]`).
- **Fatias em memória**, com `AcervoFacade`, `CirculacaoFacade` e `AvisosFacade` falsas e relógio fixo: `[1.1]`–`[7.2]`, `[8.1]`–`[8.3]`, `[9.1]`, `[9.2]`, inclusive as falhas injetadas de `[3.7]` e `[4.6]`.
- **Integração PGlite**: `CHECK`s e `UNIQUE` da `0007`, concorrência `[3.6]`, rollback e reentrega `[4.6]`, entrega concorrente do aviso, `permission denied` da role (CS-004).
- **API E2E e React**: `[1.5]` nas sete rotas, `[5.3]` e `[9.1]` de ponta a ponta, `[7.3]` e `[8.4]` com MSW.
- **Mutação** (Stryker ≥ 80%; o `stryker.config.mjs` cobre `modules/*/dominio`, `fatias/**/handler.ts` e `fatias/compartilhado.ts`, onde moram `inserirExemplarNovo` e `promoverReservaMaisAntiga`): os limites `<=` da invariante e `>= 1` de quantidade e preço morrem em `[1.2]`, `[3.2]` e `[3.3]`; a ordem FIFO e a idempotência, em `[4.3]` e `[4.4]`.
- **Relatório de compras por fornecedor** (`[10.1]`–`[10.4]`, ADR-0036): fatia em memória, o mesmo resultado no PGlite e a tela com MSW.

## 4. Decisões e riscos

Tomadas ao especificar, dentro do domínio aprovado. As três questões levadas ao autor foram respondidas em 21/12/2026 e viraram regra na spec: encerrar pedido recebido em parte (`RN-14`, História 8), todo exemplar novo atende a fila (`RN-13`, História 9) e o `inserir-reserva` sem mudança (casos de borda).

- **Aviso por evento próprio** `ExemplarNovoReservado` v1, não o `ExemplarDevolvido` v1, porque nada foi devolvido; mesma chave `res-<reservaId>` (ADR-0031).
- **Todo exemplar novo com fila nasce `reservado`**, recebido pela Aquisição ou cadastrado à mão, por `Exemplar.cadastrarReservado`, na mesma transação que promove a `Reserva`, uma `Reserva` por exemplar (na ordem do evento, no recebimento) (ADR-0032).
- **Código conferido antes de gravar**: `buscarCodigosDeBarrasCadastrados` no `prepare` e `UNIQUE (codigo_de_barras)` em `exemplares_recebidos` (ADR-0031). No assinante da Circulação, o `inserirExemplarSeAusente` (`ON CONFLICT (codigo_de_barras) DO NOTHING`) decide o código repetido sem corrida.
- **Fornecedor** é só o nome no pedido (`nomeFornecedor`, 1 a 200 caracteres); não há cadastro de fornecedores (CNPJ, contato).
- **`ItemDoPedido`** mantém o nome do glossário e aponta a obra pelo `obraId`; o fornecedor sobe para o pedido.
- **Mesma obra em dois itens do mesmo pedido** é aceita: cada item é independente e o recebimento aponta o `itemId`.
- **Itens não se editam**: o pedido nasce completo; para mudar, cancela-se e abre-se outro.
- **Recebimento parcial por item** (`quantidadeRecebida`), estado derivado dos itens; cada confirmação é um `Recebimento`, tudo ou nada.
- **Dinheiro** em centavos com `Dinheiro` próprio da Aquisição; totais calculados, não gravados; preço mínimo 1 centavo (preço zero seria doação, fora do domínio).
- **Sem teto de negócio** para quantidade e preço: o limite é o `integer` do PostgreSQL, e o `Dinheiro` recusa total fora de `Number.MAX_SAFE_INTEGER`. Os dois tetos e o total são conferidos na abertura (`400`), no Zod, no domínio e no OpenAPI, para um pedido gravado nunca ficar ilegível.
- **`versao` no corpo também no recebimento** (ADR-0021), com o `CHECK` do banco como segunda barreira.
- **Pedido `recebido` + novo exemplar -> `recebimento-excede-pedido`**: nada falta, então a invariante recusa; `aberto` e `cancelado` -> `situacao-do-pedido-invalida`.
- **Obra fora do Acervo e `itemId` de outro pedido -> `404 not-found`**, como o `obraId` inexistente da spec 003 `[5.1]`.
- **Lotes de 1 a 100** em `itens` e `exemplares`, a convenção do `ObrasEmLoteRequest`.
- **Domínio da Aquisição sem `@biblioteca/contract`**, com escopo do banco e relógio do sistema em `infraestrutura/` e o evento registrado pelo agregado: o módulo novo evita as ressalvas "parcial" do quadro 07.
- **Encerrar não publica evento** (nada a jusante o consome) e não grava coluna de saldo: o não entregue é o `saldo` de um pedido `encerrado`; `encerradoEm` e `pedido.encerrado`, como no cancelamento.
- **Reserva de obra sem exemplar em circulação continua recusada** (spec 003, `inserir-reserva`): não há fila para obra só encomendada, e todos os exemplares novos dela nascem `disponivel`.
- **Sem outbox**: se o processo cair entre o `COMMIT` do recebimento e o cadastro na Circulação, o exemplar fica só na Aquisição. O risco é o que a ADR-0024 já aceitou; o contorno é o `inserir-exemplar` manual, e a reentrega o ignora.
- **Os dois eventos de reserva pronta convivem**: a devolução e a expiração de reserva seguem com `ExemplarDevolvido` v1; unificar num `ReservaPronta` v1 mexeria nas specs 003 e 004 e fica fora desta entrega.
- Qualquer mudança de critério durante a implementação volta primeiro para a spec, com registro aqui (regra 1 do `AGENTS.md`).
