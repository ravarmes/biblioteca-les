# Biblioteca Universitária — orientações para o agente

Este repositório implementa a versão do domínio da **biblioteca universitária** seguindo padrões de monólito modular, fatias verticais, contrato primeiro e desenvolvimento assistido por IA com o Spec Kit, sobre stack única **Node.js + TypeScript** (backend Hono) e **React** (frontend). Leia antes de propor ou editar qualquer arquivo.

## Visão do sistema

- **Objetivo**: materializar de ponta a ponta os conceitos dos quatro capítulos do curso Laboratório de Engenharia de Software (DDD estratégico, DDD tático + Arquitetura Limpa, Monólito Modular + Fatias Verticais + SDD, TDD + Mutação), sem multiplicar stacks (sem Go, .NET ou Blazor).
- **Módulos de negócio** (`packages/modules/`):
  - `acervo` (**Acervo**, subdomínio de suporte): obras (`Obra`), busca no catálogo em ≤ 1 s e fachada pública `AcervoFacade`.
  - `circulacao` (**Circulação**, subdomínio principal): exemplares (`Exemplar` com código de barras e máquina de estados), contas/alunos (`Aluno`, que decide o empréstimo em `Aluno.tomarEmprestado`), empréstimos (`Emprestimo`), multas (`Multa`) e o valor diário delas (`TabelaDeMulta`, em centavos, com `versao` e cada mudança auditada, ADR-0007 e ADR-0035), fila de reservas (`Reserva`), os relatórios de reservas por aluno e de obras mais emprestadas (ADR-0036), serviços de domínio (`calcularDataPrevista`, `calcularMultaPorAtraso`), integrações externas (`Secretaria` via ACL, `Calendário` via Conformista) e a `CirculacaoFacade`, que cadastra os exemplares recebidos pela Aquisição; todo exemplar novo, recebido ou cadastrado, atende a fila de reserva (ADR-0032).
  - `aquisicao` (**Aquisição**, subdomínio de suporte): pedidos de compra a fornecedores (`Pedido`, `ItemDoPedido`, `Recebimento`), recebimento pelo código de barras e entrega dos exemplares à Circulação pelo evento `ExemplaresRecebidos` v1 depois do `COMMIT` (ADR-0031), e o relatório de compras por fornecedor (ADR-0036); só a bibliotecária opera.
  - `avisos` (**Avisos**, subdomínio de suporte): reage aos eventos `ExemplarDevolvido` e `ExemplarNovoReservado` e envia notificações idempotentes por `chaveDeIdempotencia` (`res-<reservaId>`).
  - `auditoria` (auditoria transversal): consulta somente leitura em `auditoria.eventos` (gravação atômica via mediador em `packages/core`).
- **Núcleo transversal** (`packages/core/`): mediador com pipeline (`rastreamento → autorização → preparo → unidade de trabalho → auditoria`), problemas RFC 9457, paginação por cursor opaco, executor SQL/migrations Kysely (`pg` + suporte em memória/PGlite para testes locais), utilitários de domínio/eventos e apoios de teste (`packages/core/src/testing`).
- **Contrato único** (`contracts/` + `packages/contract/`): OpenAPI 3.1.1 + SQL PostgreSQL 18 com schema e role por módulo.
- **Aplicações** (`apps/`): `api-node` (composição modular por `MODULES=*` ou subconjunto, adaptador em processo ou HTTP entre módulos) e `web-react` (React 19, Vite, Tailwind, componentes acessíveis estilo shadcn, TanStack Router/Query/Form, i18next `pt-BR`, MSW nos testes).

## Oito regras operacionais

1. **Testes de aceite e critérios `[n.n]`**: todo critério `[n.n]` de `specs/*/spec.md` tem teste correspondente; um agente implementador não enfraquece nem apaga critérios de aceite. Correções de ambiguidade na spec exigem registro explícito na própria spec e no plano.
2. **Nada gerado se edita à mão**: código gerado a partir de contrato (quando aplicável em `*/generated/`) nunca é editado manualmente; altera-se o YAML em `contracts/` primeiro.
3. **Migration aplicada é imutável**: nunca alterar uma migration já versionada para mudar schema em uso; use o padrão expandir/contrair em nova migration numerada.
4. **Fronteiras de módulo no código e no banco**:
   - Um módulo só conversa com outro pelo `publico/` dele (interface + DTOs + cliente HTTP opcional), nunca importando `dominio/`, `infraestrutura/` ou `fatias/`. Verificado por `.dependency-cruiser.cjs` e `"exports"` em `package.json`.
   - Dentro do módulo, `dominio/` não importa `infraestrutura/`, `fatias/`, Kysely nem Hono (também verificado). Nenhuma regra barra uma fatia que importa outra do mesmo módulo: isso fica para a revisão.
   - `packages/core` não conhece nenhum módulo (`acervo`, `circulacao`, `aquisicao`, `avisos`, `auditoria`).
   - Código de produção não importa código de teste ou `packages/core/src/testing`.
   - No banco, cada módulo tem seu próprio `schema` e `role` (`mod_acervo`, `mod_circulacao`, `mod_aquisicao`, `mod_avisos`, `auditoria_reader`), sem `FOREIGN KEY` entre schemas diferentes (referência apenas por ID).
5. **Contrato antes do código**: toda mudança de rota, payload, problema RFC 9457 ou tabela começa por `contracts/openapi/` ou `contracts/db/`.
6. **Zonas sensíveis**: alterações em `contracts/openapi/`, `contracts/db/migrations/` e regras de autorização exigem revisão cuidadosa de contrato e impactos antes de implementar.
7. **Idioma dos nomes ([ADR-0033](docs/adr/0033-nomes-do-negocio-em-portugues.md))**:
   - **Nome do negócio em português**, em todo lugar: classes, métodos, funções, atributos, variáveis, arquivos, pastas, pacotes, rotas da API, campos JSON, schemas/tabelas/colunas SQL, valores de situação, eventos de domínio e códigos `/problems/...` (`Obra`, `Exemplar`, `Aluno`, `Emprestimo`, `Multa`, `Reserva`, `incluirEmprestimo`, `incluirDevolucao`, `ExemplarDevolvido`, `/problems/multa-pendente`).
   - **Nome de padrão em inglês**, como sufixo: `Repository`, `Facade`, `Dto`, `Port`, `Adapter`, `Factory`, `Command`, `Query`, `Props`, `Deps`, `EventV1` (`ObraRepository`, `CirculacaoFacade`, `EmprestimoDto`).
   - **Infraestrutura técnica em inglês**: `Mediator`, `UnitOfWork`, `ProblemError`, runner de migrations, autenticação e sessão, `ClockPort`, paginação e os códigos de problema genéricos (`validation-error`, `not-found`, `version-conflict`).
   - **Nome do caso de uso ([ADR-0038](docs/adr/0038-nomes-dos-casos-de-uso.md))**: `incluir`, `alterar`, `excluir` e `visualizar` + conceito, em cadastro e em processo (`incluirEmprestimo`, `visualizarObra`). Excluir é para o lançamento feito por engano e para a baixa do exemplar; cancelar, para o que aconteceu e continua à vista como cancelado. O que só o negócio faz fica com o verbo dele (`renovarEmprestimo`, `quitarMulta`), assim como os métodos dos agregados (`tomarEmprestado`, `darBaixa`).
   - **Sem acento e sem cedilha** em identificador, arquivo, pasta, tabela, coluna, rota e valor: `Emprestimo`, `situacao`, `aquisicao`. As camadas do módulo são `dominio/`, `fatias/`, `infraestrutura/` e `publico/`; as pastas de raiz do monorepo não mudam.
   - **Exceção explícita da camada anticorrupção (ACL)**: os tipos crus recebidos dos sistemas externos na borda (`discente`, `ra`, `nome_civil`, `sit_matricula`, `cod_curso` da Secretaria; `dias_letivos` do Calendário) mantêm os nomes originais do fornecedor exclusivamente dentro do módulo adaptador/tradutor (`infraestrutura/tradutor-da-secretaria.ts`, `infraestrutura/calendario-client.ts`).
   - Documentação, especificações (`specs/`), ADRs, comentários no código, textos de interface (`pt-BR.json`), detalhes de `ProblemError` e descrições de `test(...)` / `describe(...)`: em **português (`pt-BR`)**, com a ortografia normal.
8. **Qualidade antes de concluir**: `npm run docs:check`, `npm run contract:lint`, `npm run typecheck`, `npm run deps:check`, `npm test`, `npm run mutation` (nota ≥ 80% em domínio e fatias) e `npm run build` devem passar com evidência real registrada.

## Glossário da Linguagem Ubíqua (por contexto)

| Conceito | Contexto | Identificador no código | Observação |
|---|---|---|---|
| Obra | `acervo` | `Obra`, `TituloDaObra`, `Isbn` | Unidade bibliográfica catalogada (título, autores, assunto, ISBN). Catalogar, no sistema, é *Incluir Obra* (`incluirObra`) |
| Exemplar | `circulacao` | `Exemplar`, `CodigoDeBarras`, `SituacaoDoExemplar` | Cópia física na estante; referencia `Obra` apenas por `obraId`; nasce `disponivel` ou, havendo fila de reserva, `reservado` (`Exemplar.cadastrarReservado`); sai do acervo por baixa (`baixado`), que no sistema é *Excluir Exemplar* (`excluirExemplar`) |
| Aluno (balcão) | `circulacao` | `Aluno`, `Matricula` | Raiz de agregado com empréstimos ativos, multas e versão otimista |
| Discente (origem) | `Secretaria` (ACL) | `RegistroBrutoDaSecretaria` (`discente`) | Formato externo traduzido na borda por `tradutor-da-secretaria.ts` para `AlunoDaSecretaria` |
| Empréstimo | `circulacao` | `Emprestimo`, `incluirEmprestimo`, `tomarEmprestado` | Entidade filha de `Aluno`; vincula `exemplarId`, prazo e devolução; situações `ativo`, `devolvido` e `excluido`. Emprestar, no sistema, é *Incluir Empréstimo* |
| Devolução | `circulacao` | `incluirDevolucao`, `devolver` | Encerra um empréstimo que aconteceu. Devolver, no sistema, é *Incluir Devolução* |
| Empréstimo excluído | `circulacao` | `excluirEmprestimo`, `Exclusao` | Desfaz um empréstimo registrado por engano (ADR-0034, ADR-0038): motivo obrigatório, sem multa, e o registro fica no histórico. Não é devolver |
| Multa | `circulacao` | `Multa`, `Dinheiro`, `quitarMulta` | Valor em centavos (`valorCentavos`), calculado na mesma transação da devolução; situações `pendente` e `quitada` |
| Reserva / Fila | `circulacao` | `Reserva`, `SituacaoDaReserva`, `incluirReserva`, `retirarExemplarReservado`, `cancelarReserva` | Reserva vinculada a um `obraId`; situações `aguardando`, `pronta`, `concluida`, `expirada` e `cancelada`; janela de retirada de 3 dias após retorno; quem desiste cancela a sua e perde o lugar na fila. Reservar, no sistema, é *Incluir Reserva* |
| Tabela de multa | `circulacao` | `TabelaDeMulta`, `valorDiarioCentavos` | Padrão 100 centavos (R$ 1,00/dia); alterações auditadas |
| Aviso | `avisos` | `AvisoDto`, `chaveDeIdempotencia`, `ExemplarDevolvido`, `ExemplarNovoReservado` | Envio único de e-mail por `chaveDeIdempotencia` (`res-<reservaId>`) ao retornar exemplar reservado ou ao chegar exemplar novo que atende a reserva |
| Pedido de compra | `aquisicao` | `Pedido`, `SituacaoDoPedido`, `incluirPedido`, `encerrarPedido` | Feito a um fornecedor, com ao menos um item; situações `aberto`, `enviado`, `recebido-em-parte`, `recebido`, `cancelado`, `encerrado`. Abrir um pedido, no sistema, é *Incluir Pedido de Compra* |
| Item do pedido | `aquisicao` | `ItemDoPedido`, `Dinheiro`, `precoUnitarioCentavos` | Obra pedida (só o `obraId`), quantidade e preço unitário em centavos; nunca recebe mais do que encomendou |
| Recebimento | `aquisicao` | `Recebimento`, `receberExemplares`, `ExemplaresRecebidos` | Conferência de uma caixa pelo código de barras; cada código vira `Exemplar` na Circulação depois do `COMMIT` |
| Fornecedor | `aquisicao` | `NomeDoFornecedor`, `nomeFornecedor` | Só o nome no pedido (1 a 200 caracteres); não há cadastro de fornecedores |
| Relatório | `circulacao`, `aquisicao` | `relatarReservasPorAluno`, `relatarObrasMaisEmprestadas`, `relatarComprasPorFornecedor`, `sumColumn` | Fatia de leitura com período obrigatório (até 366 dias), filtro de situação e totais somados no servidor (ADR-0036) |
| Dia letivo | `Calendário` | `CalendarioAcademico`, `calcularDataPrevista` | Relação Conformista: consome `{ dias_letivos }` direto no serviço de domínio |

## Fontes principais

- Constituição: [`docs/constitution.md`](docs/constitution.md)
- Modelo estratégico e vocabulário: [`docs/dominio.md`](docs/dominio.md)
- Arquitetura: [`docs/architecture.md`](docs/architecture.md) e [`docs/architecture.html`](docs/architecture.html)
- Decisões arquiteturais: [`docs/adr/README.md`](docs/adr/README.md)
- Divisão e guia das specs: [`specs/README.md`](specs/README.md)
- Mapa e comandos do projeto: [`README.md`](README.md)
