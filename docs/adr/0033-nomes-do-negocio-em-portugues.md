# ADR-0033: Nomes do negócio em português no código

- **Status**: Aceita — **Substitui a [ADR-0030](0030-idioma-dos-identificadores-e-documentacao.md)**
- **Data**: 2026-12-22

## Contexto e problema

A ADR-0030 pôs todo identificador em inglês e deixou a documentação, a interface e os testes em português. O resultado é uma tradução a cada leitura: a bibliotecária diz "empréstimo", a spec diz "empréstimo", a tela diz "Empréstimo" e o código diz `Loan`. O glossário do [`AGENTS.md`](../../AGENTS.md) virou uma tabela de tradução, e quem lê o código precisa dela aberta.

A linguagem ubíqua pede o contrário: o termo que o negócio usa é o termo que aparece no código. Nesta biblioteca o negócio fala português, e as conversas sobre o modelo também.

Os nomes de padrão são outro caso. `Repository`, `Facade` e `Mediator` não são palavras da biblioteca: são vocabulário de quem programa, e a literatura os usa em inglês.

## Opções consideradas

1. Manter tudo em inglês (ADR-0030). O código fica uniforme, mas a tradução continua, e cada termo novo precisa de uma escolha de vocabulário que o negócio não reconhece.
2. Passar tudo para o português, inclusive os padrões (`RepositorioDeEmprestimos`, `UnidadeDeTrabalho`). Afasta o código da documentação das bibliotecas e dos livros, e obriga a traduzir nomes que ninguém traduz.
3. Português para o negócio e inglês para o padrão e para a infraestrutura técnica.

## Decisão

Adotar a opção **3**, de ponta a ponta.

1. **Em português, o nome do negócio**: classes, tipos, métodos, funções, atributos e variáveis (`Emprestimo`, `Exemplar`, `Pedido`, `tomarEmprestado`, `dataPrevista`), e também:
   - módulos, pastas, arquivos e pacotes (`packages/modules/circulacao/fatias/emprestar-exemplar/`, `@biblioteca/module-circulacao`);
   - schemas, roles, tabelas, colunas e valores de situação (`circulacao.emprestimos`, `data_prevista`, `situacao = 'ativo'`);
   - rotas, parâmetros, campos JSON e códigos de problema (`POST /api/v1/circulacao/emprestimos`, `matriculaAluno`, `/problems/multa-pendente`);
   - eventos (`ExemplarDevolvido`, `ExemplarNovoReservado`, `ExemplaresRecebidos`), ações de auditoria e chaves de texto do front.
2. **Em inglês, o nome do padrão**, como sufixo: `Repository`, `Facade`, `Dto`, `Port`, `Adapter`, `Factory`, `Command`, `Query`, `Props`, `Deps` e `EventV1`. O nome completo junta os dois: `ObraRepository`, `CirculacaoFacade`, `EmprestimoDto`, `ExemplarDevolvidoEventV1`.
3. **Em inglês, a infraestrutura técnica**, que não é vocabulário da biblioteca: `Mediator`, `UnitOfWork`, `ProblemError`, o runner de migrations, a autenticação e a sessão, `ClockPort`, a paginação (`items`, `nextCursor`, `limit`), os campos da RFC 9457 e os códigos de problema genéricos (`validation-error`, `not-found`, `version-conflict`). A autorização e o envelope da auditoria seguem a mesma regra: a ação `authz.denied`, o tipo de recurso `usecase` e os campos do `AuditEventInput` (`action`, `actorRole`, `resourceType`, `changes`) ficam em inglês, e só o que eles carregam sobre a biblioteca vem em português (`exemplar.cadastrado`, `bibliotecaria`). As pastas de raiz do monorepo (`apps/`, `packages/`, `packages/modules/`, `contracts/`, `docs/`, `tools/`, `specs/`) também não mudam.
4. **Pastas de camada em português**: `dominio/`, `fatias/`, `infraestrutura/` e `publico/`.
5. **Sem acento e sem cedilha** em qualquer identificador: `Emprestimo`, `situacao`, `aquisicao`. A prosa, a interface, as mensagens e os testes seguem a ortografia normal.
6. **Exceção da camada anticorrupção**: os nomes crus que a Secretaria (`discente`, `ra`, `nome_civil`, `sit_matricula`, `cod_curso`) e o Calendário (`dias_letivos`) enviam continuam como chegam, só dentro do adaptador. A tradução passa a ser da abreviação do fornecedor para o nome completo do modelo: `sit_matricula` vira `situacaoMatricula`.
7. **Documentação, specs, ADRs, comentários, interface e descrições de teste** continuam em português, como já eram.

O glossário do [`AGENTS.md`](../../AGENTS.md) é a referência para um termo novo: ele entra lá antes de entrar no código.

### Migrations editadas no lugar

A troca edita as migrations `0001` a `0007` em vez de criar uma nova. Isso contraria a regra 3 do `AGENTS.md` e só vale porque **este exemplo não tem banco em produção**: por padrão, cada execução local e cada teste sobem um PGlite vazio em memória e aplicam tudo do zero. Num sistema com dados, a troca entraria como migration nova, no caminho expandir, migrar e contrair da [ADR-0018](0018-runner-de-migrations-especificado.md). Quem tiver um PostgreSQL local criado antes desta decisão precisa recriá-lo, porque o runner recusa uma migration cujo checksum mudou.

## Consequências

- Positivas: o termo é um só na conversa, na spec, na tela, na API, no banco e no código; o glossário deixa de ser tabela de tradução e passa a dizer o que cada termo significa; a camada anticorrupção fica mais clara, porque traduz o vocabulário do fornecedor, e não a língua.
- Positivas: o idioma separa o que é regra da biblioteca do que é encanamento. Em `PedidoRepository`, `Pedido` é da biblioteca e `Repository` é o padrão.
- Negativas: o código mistura duas línguas de propósito, e a fronteira exige julgamento. Na dúvida, vale a pergunta: a bibliotecária usa essa palavra?
- Negativas: a palavra sem acento pode ficar ambígua ou estranha à primeira leitura (`publico`, `matricula`), e alguns nomes ficam mais longos.
- Negativas: a troca quebra os contratos de API, de banco e de eventos de uma só vez. É aceitável aqui, porque nenhum cliente externo os consome.
- Neutras: a história do Git não é reescrita. Os commits anteriores a esta decisão mostram os nomes em inglês.
