# Modelo de domínio: Sistema da Biblioteca Universitária

<!-- Gerado pelo comando npm run specs, a partir de docs/case/BIB-Projeto.json.
     Não edite: mude no VargasCode IACASE e rode o comando de novo. -->

## 1. Subdomínios

| Subdomínio | Responsabilidade | Classificação | Justificativa |
|---|---|---|---|
| Circulação | Emprestar, devolver, renovar, reservar e multar: o que acontece no balcão. | principal | Reúne as regras próprias desta biblioteca, da RN-01 à RN-08 e a RN-13. |
| Acervo | Catalogar as obras e encontrá-las. | de suporte | A Circulação precisa dele, mas é cadastro e consulta, sem regra que diferencie esta biblioteca. |
| Aquisição | Comprar exemplares novos, do pedido ao fornecedor até a caixa conferida. | de suporte | Abastece a Circulação. Tem regras, mas são as de qualquer compra. |
| Avisos | Avisar o aluno, por e-mail, de que o exemplar reservado o espera. | de suporte | Apoia a reserva. O cuidado é não mandar o mesmo aviso duas vezes. |
| Histórico | Guardar quem mudou o quê e quando. | genérico | É igual em qualquer sistema. É feito em casa porque o registro é gravado junto com a mudança. |
| Login da universidade | Dizer quem é a pessoa que entrou no sistema. | genérico | É igual em qualquer sistema e já existe na universidade: não se constrói de novo. |
| Envio de e-mail | Entregar a mensagem na caixa do aluno. | genérico | É igual em qualquer sistema: usa-se um serviço pronto. |

## 2. Contextos delimitados

| Contexto | Subdomínio | Possui | Não possui | Regras (RN) |
|---|---|---|---|---|
| Circulação | Circulação | O aluno, com os empréstimos e as multas dele, os exemplares, as reservas e o valor diário da multa. | O título, os autores e o ISBN da obra, que são do Acervo; o cadastro do aluno, que é da Secretaria. | RN-01, RN-02, RN-03, RN-04, RN-05, RN-06, RN-07, RN-08, RN-13 |
| Acervo | Acervo | As obras, com título, autores, assunto e ISBN, e a busca. | Os exemplares: quantos existem e onde estão é assunto da Circulação. | — |
| Aquisição | Aquisição | Os pedidos de compra, com os itens, os recebimentos e o nome do fornecedor. | A obra pedida, que é do Acervo; o exemplar depois de recebido, que é da Circulação. | RN-09, RN-10, RN-11, RN-12, RN-13, RN-14 |
| Avisos | Avisos | Os avisos enviados e a garantia de um aviso só por reserva. | A fila de reserva e o prazo de retirada, que são da Circulação. | RN-08, RN-13 |
| Histórico | Histórico | O histórico de alterações, que só cresce. | O valor atual das coisas: cada contexto guarda o seu. | RN-04 |

## 3. Mapa de contexto

```mermaid
flowchart LR
  Circulacao["Circulação"]
  Acervo["Acervo"]
  Aquisicao["Aquisição"]
  Avisos["Avisos"]
  Historico["Histórico"]
  Secretaria_Academica["Secretaria Acadêmica (sistema externo)"]:::externo
  Calendario_Academico["Calendário Acadêmico (sistema externo)"]:::externo
  Servico_de_e_mail["Serviço de e-mail (sistema externo)"]:::externo
  Secretaria_Academica -->|"Camada anticorrupção"| Circulacao
  Calendario_Academico -->|"Conformista"| Circulacao
  Acervo -->|"Cliente e fornecedor, Serviço de host aberto"| Circulacao
  Acervo -->|"Cliente e fornecedor, Serviço de host aberto"| Aquisicao
  Aquisicao -.->|"Cliente e fornecedor, Linguagem publicada"| Circulacao
  Circulacao -.->|"Cliente e fornecedor, Linguagem publicada"| Avisos
  Servico_de_e_mail -->|"Camada anticorrupção"| Avisos
  Historico -->|"Serviço de host aberto"| Circulacao
  classDef externo stroke-dasharray:4 4
```

A seta vai de quem fornece para quem usa. Cheia: quem usa pergunta. Tracejada: quem fornece avisa.

| Quem fornece | Quem usa | O que passa | Pergunta ou aviso | Entre os times | Na fronteira | Por quê |
|---|---|---|---|---|---|---|
| Secretaria Acadêmica (sistema externo) | Circulação | matrícula, nome, e-mail e situação do aluno | pergunta | — | camada anticorrupção | Os nomes da Secretaria são outros (discente, sit_matricula). A tradução fica na borda, e uma mudança lá não entra no agregado Aluno. |
| Calendário Acadêmico (sistema externo) | Circulação | dias letivos | pergunta | conformista | — | A lista de datas já serve como vem para contar os 14 dias do prazo: traduzir não traria ganho. |
| Acervo | Circulação | título da obra | pergunta | cliente e fornecedor | serviço de host aberto | O balcão mostra o título do exemplar. A Circulação guarda só o obraId e pergunta o resto. |
| Acervo | Aquisição | se a obra pedida existe, e o título dela | pergunta | cliente e fornecedor | serviço de host aberto | Só se compra exemplar de obra catalogada (RN-09). |
| Aquisição | Circulação | ExemplaresRecebidos v1 | aviso | cliente e fornecedor | linguagem publicada | Quem cadastra o exemplar é a Circulação. A compra não espera por ela para terminar (RN-12). |
| Circulação | Avisos | ExemplarDevolvido v1 e ExemplarNovoReservado v1 | aviso | cliente e fornecedor | linguagem publicada | O e-mail só sai depois que a devolução está gravada, e uma falha nele não a desfaz (RN-08). |
| Serviço de e-mail (sistema externo) | Avisos | entrega da mensagem | pergunta | — | camada anticorrupção | O contexto fala com uma porta própria: trocar de serviço não muda a regra do aviso. |
| Histórico | Circulação | registro da mudança: quem, quando, antes e depois | pergunta | — | serviço de host aberto | O registro é gravado junto com a mudança. Acervo, Aquisição e Avisos usam o Histórico do mesmo jeito; o mapa mostra uma seta só para ficar legível. |

Sistemas externos:

- **Secretaria Acadêmica**: Sistema da universidade que tem o cadastro dos alunos e a situação da matrícula.
- **Calendário Acadêmico**: Sistema da universidade que publica os dias letivos.
- **Serviço de e-mail**: Entrega as mensagens que os Avisos mandam.

## 4. Linguagem ubíqua

| Termo | Contexto | Significado | Nome no código | Não use |
|---|---|---|---|---|
| Aluno | Circulação | Quem pega livro emprestado e reserva. O cadastro é da Secretaria acadêmica; a biblioteca só o consulta. | `Aluno` | usuário, leitor, discente |
| Obra | Acervo | O livro como título: o que se busca no catálogo. Não é a cópia que está na estante. | `Obra` | livro, título |
| Exemplar | Circulação | A cópia física de uma obra, com um código de barras só dela. É o que sai da biblioteca. | `Exemplar` | livro, cópia, volume |
| Empréstimo | Circulação | O período em que um exemplar está com um aluno, da saída até a devolução. | `Emprestimo` | locação, saída |
| Reserva | Circulação | O lugar de um aluno na fila de uma obra sem exemplar disponível. | `Reserva` | fila, espera |
| Devolução | Circulação | A volta do exemplar ao balcão: encerra o empréstimo e pode gerar multa. | `inserirDevolucao` | entrega, baixa |
| Multa | Circulação | O valor que o aluno deve por devolver com atraso. | `Multa` | taxa, débito |
| Aquisição de exemplares | Aquisição | A compra de exemplares novos, do pedido ao fornecedor até a chegada da caixa. | `Pedido` | compra, encomenda |
| Aviso | Avisos | O e-mail que diz ao aluno que o exemplar reservado o espera no balcão. | `Aviso` | notificação, alerta |
| Catalogação de obras | Acervo | O registro de um título novo no catálogo, antes de existir exemplar dele. No sistema, é inserir uma obra. | `inserirObra` | cadastro de livro |
| Código de barras | Circulação | O número da etiqueta, que identifica o exemplar no balcão. | `CodigoDeBarras` | tombo |
| Matrícula | Circulação | O número que identifica o aluno na universidade. | `Matricula` | RA |
| Emprestar | Circulação | Entregar um exemplar ao aluno, com prazo. No sistema, é inserir um empréstimo. | `inserirEmprestimo` | — |
| Retirar exemplar reservado | Circulação | O aluno leva o exemplar que estava separado para ele. | `retirarExemplarReservado` | — |
| Dar baixa | Circulação | Tirar do acervo um exemplar perdido ou estragado. No sistema, é excluir o exemplar. Não é devolver. | `excluirExemplar` | retirar |
| Excluir empréstimo | Circulação | Desfazer um empréstimo registrado por engano. Não é devolver. | `excluirEmprestimo` | cancelar, estornar |
| Cancelar reserva | Circulação | Desistir de uma reserva e perder o lugar na fila. Não é expirar, que é não vir buscar no prazo. | `cancelarReserva` | — |
| Tabela de multa | Circulação | O valor cobrado por dia de atraso. | `TabelaDeMulta` | configuração |
| ISBN | Acervo | O número que identifica a edição de uma obra. Obra antiga pode não ter. | `Isbn` | — |
| Item do pedido | Aquisição | A obra pedida, com a quantidade e o preço combinado. | `ItemDoPedido` | livro |
| Recebimento | Aquisição | A conferência de uma caixa que chegou, código por código. | `Recebimento` | entrega |

## 5. Estados

### Exemplar (Circulação)

```mermaid
stateDiagram-v2
  direction LR
  state "disponivel" as disponivel
  state "emprestado" as emprestado
  state "reservado" as reservado
  state "baixado" as baixado
  [*] --> disponivel : cadastrar exemplar [obra sem fila de reserva]
  [*] --> reservado : cadastrar exemplar [obra com fila de reserva] (RN-13)
  disponivel --> emprestado : emprestar [matrícula ativa, sem multa, menos de 3 empréstimos] (RN-01, RN-02, RN-06)
  emprestado --> disponivel : devolver ou excluir o empréstimo [sem fila de reserva] (RN-07)
  emprestado --> reservado : devolver ou excluir o empréstimo [com fila de reserva] (RN-07)
  reservado --> emprestado : retirar [aluno da vez, em até 3 dias] (RN-07)
  reservado --> disponivel : expirar ou cancelar a reserva [ninguém mais na fila] (RN-07)
  reservado --> reservado : expirar ou cancelar a reserva [passa ao próximo da fila] (RN-07)
  disponivel --> baixado : dar baixa (RN-07)
  baixado --> [*]
```

### Pedido (Aquisição)

```mermaid
stateDiagram-v2
  direction LR
  state "aberto" as aberto
  state "enviado" as enviado
  state "recebido em parte" as recebido_em_parte
  state "recebido" as recebido
  state "cancelado" as cancelado
  state "encerrado" as encerrado
  [*] --> aberto : abrir pedido [ao menos um item, de obra catalogada] (RN-09)
  aberto --> enviado : enviar ao fornecedor (RN-10)
  aberto --> cancelado : cancelar (RN-10)
  enviado --> cancelado : cancelar [nada recebido] (RN-10)
  enviado --> recebido_em_parte : receber [ainda falta exemplar] (RN-10, RN-11)
  enviado --> recebido : receber [não falta nada] (RN-10, RN-11)
  recebido_em_parte --> recebido_em_parte : receber [ainda falta exemplar] (RN-11)
  recebido_em_parte --> recebido : receber [não falta nada] (RN-10, RN-11)
  recebido_em_parte --> encerrado : encerrar [o fornecedor não vai completar] (RN-14)
  recebido --> [*]
  cancelado --> [*]
  encerrado --> [*]
```

## 6. Modelo conceitual

O primeiro desenho do domínio, só com o nome das classes e as multiplicidades. O que vale para o código é o `docs/analise/classes.md`, que partiu dele.

```mermaid
classDiagram
  direction LR
  class Aluno
  class Obra
  class Exemplar
  class Emprestimo
  class Reserva
  class Multa
  class Pedido
  class Aviso
  Obra "1" -- "*" Exemplar
  Aluno "1" -- "*" Emprestimo
  Exemplar "1" -- "*" Emprestimo
  Aluno "1" -- "*" Multa
  Aluno "1" -- "*" Reserva
  Obra "1" -- "*" Reserva
  Pedido "*" -- "1..*" Obra
  Reserva "1" -- "*" Aviso
```
