# O Domínio da Biblioteca Universitária — Modelo Estratégico e Requisitos

Consolidação completa do modelo estratégico definido no **Capítulo 1** do curso Laboratório de Engenharia de Software e refinado nos **Capítulos 2, 3 e 4**, servindo como base única para os contratos, especificações (`specs/`) e implementação deste projeto.

---

## 1. PRD — Requisitos Funcionais e Não Funcionais

### Requisitos Funcionais

| ID | Descrição | Fatias / Casos de uso associados |
|---|---|---|
| **RF-01** | A bibliotecária registra no balcão o empréstimo, a devolução, a renovação, a exclusão do empréstimo registrado por engano, o cadastro de exemplar, a baixa de exemplar (ele sai do acervo), a retirada do exemplar reservado pelo aluno, a expiração da reserva e o cancelamento da reserva de quem desistiu. | `inserirEmprestimo`, `inserirDevolucao`, `renovarEmprestimo`, `excluirEmprestimo`, `inserirExemplar`, `excluirExemplar`, `retirarExemplarReservado`, `expirarReserva`, `cancelarReserva` |
| **RF-02** | O aluno vê os exemplares que tem emprestados, prazos de devolução, reservas na fila e multas pendentes (podendo quitá-las no balcão). | `visualizarResumoDoAluno`, `quitarMulta` |
| **RF-03** | O aluno reserva uma obra cujo exemplar está emprestado e recebe a prioridade FIFO quando o exemplar retornar. Se desistir, ele mesmo cancela. | `inserirReserva`, `visualizarResumoDoAluno`, `cancelarReserva`, `retirarExemplarReservado` |
| **RF-04** | O sistema avisa o aluno por e-mail quando o exemplar reservado volta ao balcão ou quando um exemplar novo é reservado para ele (uma reserva gera no máximo um e-mail, com entrega garantidamente idempotente). | Eventos `ExemplarDevolvido` e `ExemplarNovoReservado`, `enviarAviso`, `enviarAvisoDeExemplarNovo`, `listarMeusAvisos` |
| **RF-05** | A bibliotecária cataloga obras e ajusta o valor diário da multa em tabela própria com histórico auditado (ADR-0007). | `inserirObra`, `buscarObras`, `atualizarTabelaDeMulta`, `listarEventosDeAuditoria` |
| **RF-06** | A bibliotecária abre pedidos de compra a fornecedores, envia, cancela e encerra o pedido recebido em parte, e recebe os exemplares lendo o código de barras de cada um. Todo exemplar novo, recebido ou cadastrado à mão, vai para a reserva mais antiga da obra, se houver fila. | `inserirPedido`, `enviarPedido`, `receberExemplares`, `cancelarPedido`, `encerrarPedido`, `listarPedidos`, `visualizarPedido`, `inserirExemplaresRecebidos` |
| **RF-07** | A bibliotecária tira três relatórios de um período, com filtro de situação e totais: reservas por aluno, obras mais emprestadas e compras por fornecedor (ADR-0036). | `relatarReservasPorAluno`, `relatarObrasMaisEmprestadas`, `relatarComprasPorFornecedor` |

### Requisitos Não Funcionais

- **RNF-01 (Desempenho na busca)**: busca por título, autor, assunto ou ISBN no próprio banco do acervo (ADR-0005) responde em **≤ 1 segundo**.
- **RNF-02 (Fronteiras verificáveis)**: fronteiras entre módulos checadas estaticamente (`dependency-cruiser`) e no PostgreSQL (schema + role dedicada por módulo, sem FK cruzada entre schemas).
- **RNF-03 (Qualidade e mutação)**: nota de mutação **≥ 80%** no domínio e nas fatias de aplicação; 100% dos critérios `[n.n]` cobertos por testes automatizados.
- **RNF-04 (Auditabilidade)**: alterações de tabela de multa, mutações de circulação/acervo/aquisição/avisos e tentativas negadas de autorização gravadas de forma append-only em `auditoria.eventos`.

---

## 2. Regras de Negócio (RN-01 a RN-14)

| Regra | Enunciado | Onde mora na arquitetura |
|---|---|---|
| **RN-01** | Aluno com multa pendente não pode retirar novo exemplar nem renovar empréstimo; a recusa informa o valor devido em reais. | Invariante do agregado `Aluno` (`Aluno.tomarEmprestado()` nas fatias `inserir-emprestimo` e `retirar-exemplar-reservado`; `Aluno.garantirQuePodeRenovar()` em `renovar-emprestimo`), conferida pelas multas pendentes que a raiz guarda |
| **RN-02** | Cada aluno pode manter no máximo **3 empréstimos ativos** ao mesmo tempo. | Invariante do agregado `Aluno` (`LIMITE_DE_EMPRESTIMOS_DO_ALUNO = 3`): `Aluno.tomarEmprestado()` conta os empréstimos ativos que a raiz guarda, e o repositório grava o Aluno inteiro com a versão lida (`salvarAluno`), o único caminho para criar empréstimo |
| **RN-03** | Todo empréstimo referencia um aluno e um exemplar físico distintos pelo identificador (`alunoId`, `exemplarId`). Referência do exemplar para a obra usa apenas `obraId`. | Agregados `Aluno`, `Emprestimo` e `Exemplar` sem acoplamento de tabela com `acervo` |
| **RN-04** | A multa diária por atraso é lida de tabela de configuração (padrão **R$ 1,00 / dia**, 100 centavos); toda alteração na tabela é auditada (quem, quando, antes e depois). | Agregado `TabelaDeMulta` em `circulacao/dominio` + auditoria do mediador (ADR-0007, ADR-0035) |
| **RN-05** | O prazo padrão de empréstimo (e renovação) é de **14 dias letivos**, calculado considerando o calendário acadêmico oficial. | Serviço de domínio puro `calcularDataPrevista` + adaptador Conformista `Calendário` |
| **RN-06** | Apenas aluno com **matrícula ativa** na Secretaria acadêmica pode tomar empréstimo ou registrar reserva. | Porta `SecretariaPort` + ACL `tradutor-da-secretaria.ts` na borda da Circulação |
| **RN-07** | Máquina de estados do `Exemplar`: `disponivel`, `emprestado`, `reservado`, `baixado`. Na devolução de exemplar de obra com reserva ativa em fila, o estado passa para `reservado` (nunca `disponivel`) e inicia a janela de **3 dias** para retirada pelo primeiro aluno da fila. | Máquina de estados dentro do agregado `Exemplar` + coordenação transacional na fatia `inserirDevolucao` |
| **RN-08** | A devolução do exemplar, o cálculo e gravação de eventual multa e a atualização da situação e da reserva ficam na **mesma transação** da Circulação. O envio do aviso em `Avisos` ocorre em **outra transação** após o commit, protegido por **chave de idempotência** (`chaveDeIdempotencia`). | Unidade de trabalho do handler `inserirDevolucao` + callback pós-commit / evento `ExemplarDevolvido` v1 + módulo `avisos` |
| **RN-09** | Só a bibliotecária abre e opera pedidos de compra. O pedido é feito a um fornecedor e tem ao menos um item; cada item (`ItemDoPedido`) aponta uma obra já catalogada no Acervo (conferida pela `AcervoFacade`), uma quantidade inteira ≥ 1 e um preço unitário em centavos ≥ 1. Obra nova é catalogada antes, no Acervo. | Agregado `Pedido` e objeto de valor `Dinheiro` em `aquisicao/dominio`; `AcervoFacade.buscarObrasPorIds` no `prepare` de `inserirPedido`; `allowedRoles: ["bibliotecaria"]` em todas as rotas |
| **RN-10** | Estados do pedido: `aberto` -> `enviado` -> `recebido-em-parte` -> `recebido`, e `recebido-em-parte` -> `encerrado` (RN-14). O cancelamento (`cancelado`) só é aceito em `aberto` ou `enviado`, isto é, antes do primeiro recebimento. `recebido`, `cancelado` e `encerrado` são finais. | Máquina de estados dentro do agregado `Pedido` (`enviar`, `cancelar`, `encerrar`, `receber`); `409 /problems/situacao-do-pedido-invalida` |
| **RN-11** | No recebimento, cada exemplar é identificado pelo código de barras lido no balcão, único em todo o acervo físico (ADR-0006). Pedido aberto, cancelado ou encerrado não recebe exemplar, e a quantidade recebida de um item nunca passa da encomendada: o recebimento que passaria é recusado inteiro. | Invariante do agregado `Pedido.receber` (`409 /problems/recebimento-excede-pedido`) + `CHECK (quantidade_recebida BETWEEN 0 AND quantidade)` em `aquisicao.itens_do_pedido` e `UNIQUE (codigo_de_barras)` em `aquisicao.exemplares_recebidos` + `CirculacaoFacade.buscarCodigosDeBarrasCadastrados` no `prepare` |
| **RN-12** | Os exemplares recebidos são cadastrados na Circulação depois do `COMMIT` da Aquisição, pelo evento `ExemplaresRecebidos` v1, numa transação da Circulação; o cadastro é idempotente pelo código de barras. | `afterCommit` de `receberExemplares` -> `CirculacaoFacade.tratarExemplaresRecebidos` -> fatia `inserir-exemplares-recebidos` (`inserirExemplarSeAusente`); ADR-0031 |
| **RN-13** | Todo exemplar novo, recebido de um pedido ou cadastrado à mão, de obra com fila de reserva vai para a reserva `aguardando` mais antiga (FIFO): nasce `reservado`, a reserva passa a `pronta` com a janela de 3 dias para retirada, e o aluno é avisado por e-mail idempotente, como na devolução (RN-07, RN-08). | `inserirExemplarNovo` e `promoverReservaMaisAntiga` em `circulacao/fatias/compartilhado.ts`, usados por `inserirExemplar` e `inserirExemplaresRecebidos`; fábrica `Exemplar.cadastrarReservado`; evento `ExemplarNovoReservado` v1 (chave `res-<reservaId>`); ADR-0032 |
| **RN-14** | Pedido recebido em parte que o fornecedor não vai completar pode ser encerrado pela bibliotecária: passa a `encerrado`, os exemplares que já chegaram ficam como estão (na Aquisição e na Circulação) e o saldo de cada item passa a ser não entregue. Nada é estornado. | `Pedido.encerrar` e fatia `encerrar-pedido`; nenhum evento é publicado |

---

## 3. Espaço do Problema — Subdomínios

| Subdomínio | Responsabilidade | Classificação | Justificativa estratégica |
|---|---|---|---|
| **Circulação (`circulacao`)** | Emprestar, devolver, renovar, excluir o empréstimo registrado por engano, reservar, retirar e cancelar reserva, calcular e quitar multas, validar regras do balcão e cadastrar o exemplar novo atendendo a fila | **Principal (Core)** | Reúne o diferencial e as regras próprias da biblioteca (RN-01 a RN-08 e RN-13) |
| **Acervo (`acervo`)** | Catalogar obras (`Obra`), indexar e buscar no catálogo | **De Suporte** | Necessário para a Circulação, porém é cadastro/consulta sem regras concorrentes complexas |
| **Avisos (`avisos`)** | Receber notificações de retorno de reserva e de exemplar novo reservado e enviar e-mail sem duplicidade | **De Suporte** | Apoia RF-04 e encapsula idempotência sobre serviço externo de envio |
| **Aquisição (`aquisicao`)** | Pedido de compra a fornecedor (`Pedido`, `ItemDoPedido`), recebimento pelo código de barras (`Recebimento`) e entrega dos exemplares novos à Circulação | **De Suporte (implementada, spec 006)** | Mapeada no modelo estratégico (`ItemDoPedido` separado de `Obra` e `Exemplar`) e implementada como o sexto módulo (RN-09 a RN-14, RF-06); suporta a Circulação sem ter as regras do balcão |
| **Histórico (`auditoria`)** | Trilha imutável de quem fez o quê e quando | **Genérico feito em casa** | Transversal simples: `auditoria` aproveita o mediador transversal e `auditoria.eventos` |
| **Autenticação / E-mail SMTP** | Identidade universitária (ADR-0002) e transporte de e-mail | **Genérico de fora** | Envolvido atrás de portas/adaptadores (`Authenticator`, `EnvioDeEmailPort`) |

---

## 4. Espaço da Solução — Contextos Delimitados e Linguagem Ubíqua

A mesma palavra do cotidiano do balcão muda de sentido conforme o contexto:

- Na **Aquisição (`aquisicao`)**: "livro" é o **item do pedido** (`ItemDoPedido`): a obra pedida (por `obraId`), a quantidade e o preço unitário em centavos. O **pedido de compra** (`Pedido`) é feito a um **fornecedor**, que é só o nome (`nomeFornecedor`, sem cadastro de fornecedores), e tem ao menos um item. O **recebimento** (`Recebimento`) é a conferência de uma caixa que chegou: os códigos de barras lidos, um por exemplar. Aqui o "exemplar" ainda é só um código lido; ele vira `Exemplar` na Circulação.
- No **Acervo (`acervo`)**: "livro" é a **obra** catalogada com título, autores, assunto e ISBN (`Obra`). A palavra "exemplar" não pertence às tabelas do Acervo.
- Na **Circulação (`circulacao`)**: "livro" vira o **exemplar físico** com código de barras e ciclo de vida (`Exemplar { id, obraId, codigoDeBarras, situacao, versao }`), emprestado dentro da conta do **aluno** (`Aluno`). A Circulação consulta o título da obra apenas sob demanda via `AcervoFacade.buscarObra(obraId)` sem duplicar tabelas do Acervo.
- Na **Secretaria (sistema externo)**: aluno é o registro bruto `discente` (`ra`, `nome_civil`, `sit_matricula`, `cod_curso`), traduzido pela camada anticorrupção para `AlunoDaSecretaria { matricula, nome, situacaoMatricula, codigoCurso }`.

### A palavra do balcão e o nome no sistema

O balcão fala com os verbos dele. Os requisitos, os casos de uso e as fatias usam quatro nomes, *Inserir*, *Alterar*, *Excluir* e *Visualizar*, mais o conceito ([ADR-0038](adr/0038-nomes-dos-casos-de-uso.md)):

| No balcão se diz | No sistema é | No código |
|---|---|---|
| Catalogar uma obra | *Inserir Obra* | `inserirObra` |
| Cadastrar um exemplar | *Inserir Exemplar* | `inserirExemplar` |
| Dar baixa num exemplar | *Excluir Exemplar* | `excluirExemplar` |
| Emprestar | *Inserir Empréstimo* | `inserirEmprestimo` |
| Desfazer um empréstimo registrado por engano | *Excluir Empréstimo* | `excluirEmprestimo` |
| Devolver | *Inserir Devolução* | `inserirDevolucao` |
| Reservar | *Inserir Reserva* | `inserirReserva` |
| Desistir de uma reserva | *Cancelar Reserva* | `cancelarReserva` |
| Abrir um pedido de compra | *Inserir Pedido de Compra* | `inserirPedido` |

Renovar, retirar, expirar, quitar, enviar, receber e encerrar são passos que só o negócio faz, e ficam com o verbo dele.

---

## 5. Mapa de Contexto

```mermaid
flowchart LR
  SEC["Secretaria Acadêmica (fora)"] -->|"ACL: tradutor-da-secretaria"| CIRC["Circulação (Principal)"]
  CAL["Calendário Acadêmico (fora)"] -->|"Conformista: dias_letivos"| CIRC
  CAT["Acervo (Suporte)"] -->|"Open Host / AcervoFacade (buscarObra)"| CIRC
  CAT -->|"AcervoFacade (buscarObrasPorIds)"| ACQ["Aquisição (Suporte)"]
  ACQ -->|"Linguagem Publicada v1: ExemplaresRecebidos via CirculacaoFacade"| CIRC
  CIRC -->|"Linguagem Publicada v1: ExemplarDevolvido e ExemplarNovoReservado"| NOT["Avisos (Suporte)"]
  NOT -->|"Porta EnvioDeEmailPort"| SMTP["Serviço de E-mail (fora)"]
  CORE["Auditoria Transversal (core + auditoria)"] -.->|"INSERT na tx do módulo"| CIRC
```

Relacionamentos entre contextos:

1. **Acervo → Circulação**: **Fornecedor / Cliente via Fachada (`AcervoFacade`)**. A Circulação conhece apenas a interface pública e os DTOs de `packages/modules/acervo/publico/`.
2. **Secretaria → Circulação**: **Camada Anticorrupção (ACL)**. Mudanças no payload da Secretaria (`sit_matricula: "MATRICULADO" | "TRANCADO"`) não invadem o agregado `Aluno`.
3. **Calendário → Circulação**: **Conformista**. O domínio consome diretamente o vetor de datas letivas no formato do Calendário em `calcularDataPrevista`.
4. **Circulação → Avisos**: **Linguagem Publicada v1**, com dois eventos. `ExemplarDevolvido` v1 (devolução, exclusão de empréstimo, expiração ou cancelamento de reserva) e `ExemplarNovoReservado` v1 (exemplar novo que atendeu uma reserva, ADR-0031) carregam só identificadores e dados contratuais estáveis (`exemplarId`, `codigoDeBarras`, `obraId`, `tituloObra` e, em `reservaAtendida`, `reservaId`, `alunoId`, `matriculaAluno`, `emailDestinatario`, `expiraEm`), e `Avisos` deduplica os dois pela mesma chave `res-<reservaId>`: uma reserva gera no máximo um e-mail.
5. **Acervo → Aquisição**: **Cliente da Fachada (`AcervoFacade`)**. A Aquisição confere no `prepare` que cada obra do pedido existe (`buscarObrasPorIds`) e lê os títulos para a tela; guarda só o `obraId`, sem FK para o schema `acervo`.
6. **Aquisição → Circulação**: **Linguagem Publicada v1** (ADR-0031). Depois do `COMMIT` do recebimento, a Aquisição entrega `ExemplaresRecebidos` v1 (`pedidoId`, `recebimentoId` e `exemplares: [{ obraId, codigoDeBarras }]`) à `CirculacaoFacade.tratarExemplaresRecebidos`, que cadastra os exemplares numa transação própria, idempotente pelo código de barras. Antes de gravar, a Aquisição consulta `CirculacaoFacade.buscarCodigosDeBarrasCadastrados` (só leitura). A Circulação não conhece a Aquisição.

---

## 6. Máquina de Estados do Exemplar (`Exemplar`)

Os estados do exemplar e as transições entre eles:

```mermaid
stateDiagram-v2
  [*] --> disponivel : cadastrar exemplar [bibliotecária ou recebimento; obra sem fila de reserva]
  [*] --> reservado : cadastrar exemplar novo [obra com fila de reserva → emite ExemplarNovoReservado]
  disponivel --> emprestado : emprestar [matrícula ativa, sem multa, < 3 empréstimos]
  emprestado --> disponivel : devolver ou excluir o empréstimo [sem fila de reserva]
  emprestado --> reservado : devolver ou excluir o empréstimo [há fila de reserva → emite ExemplarDevolvido]
  reservado --> emprestado : retirar [aluno vencedor da reserva em até 3 dias]
  reservado --> disponivel : expirar ou cancelar a reserva [não há próximo]
  reservado --> reservado : expirar ou cancelar a reserva [passa para o próximo da fila]
  disponivel --> baixado : dar baixa do exemplar [bibliotecária, excluirExemplar]
```

> Nota: no código (ADR-0033), os estados do tipo `SituacaoDoExemplar` são `"disponivel" | "emprestado" | "reservado" | "baixado"`. Tentativas inválidas (ex.: emprestar um exemplar já `"emprestado"`, emprestar um `"reservado"` para outro aluno, devolver um `"disponivel"`) lançam erros de domínio específicos mapeados para `409 Conflict` em RFC 9457.
>
> Duas palavras do balcão, dois sentidos: **dar baixa** é *Excluir Exemplar*, `excluirExemplar` no código (o exemplar sai do acervo, `baixado`), e **retirar** é `retirarExemplarReservado` (o aluno leva o exemplar reservado). A entrada `[*] --> reservado` vale para todo exemplar novo de obra com fila, recebido ou cadastrado à mão, pela fábrica `Exemplar.cadastrarReservado` (RN-13, ADR-0032); `disponivel -> reservado` continua proibida.

---

## 7. Máquina de Estados do Pedido de Compra (`Pedido`)

Conforme a spec 006 (RN-10 e RN-14):

```mermaid
stateDiagram-v2
  [*] --> aberto : abrir pedido [bibliotecária, obras no Acervo]
  aberto --> enviado : enviar ao fornecedor
  aberto --> cancelado : cancelar
  enviado --> cancelado : cancelar [nenhum exemplar recebido]
  enviado --> recebido_em_parte : receber [ainda falta exemplar]
  enviado --> recebido : receber [nada falta]
  recebido_em_parte --> recebido_em_parte : receber [ainda falta exemplar]
  recebido_em_parte --> recebido : receber [nada falta]
  recebido_em_parte --> encerrado : encerrar [saldo não entregue]
  recebido --> [*]
  cancelado --> [*]
  encerrado --> [*]
```

> No código (ADR-0033), `SituacaoDoPedido` é `"aberto" | "enviado" | "recebido-em-parte" | "recebido" | "cancelado" | "encerrado"`; o Mermaid não aceita hífen no nome do estado. Receber só é aceito em `enviado` e `recebido-em-parte`; `recebido`, `cancelado` e `encerrado` são finais. Encerrar não estorna nada: o saldo de cada item fica como não entregue e os exemplares que já chegaram continuam na Aquisição e na Circulação.
