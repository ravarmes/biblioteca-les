# Requisitos: Sistema da Biblioteca Universitária

<!-- Gerado pelo comando npm run specs, a partir de docs/case/BIB-Projeto.json.
     Não edite: mude no VargasCode CASE, salve o Backup JSON por cima do anterior e rode o comando de novo. -->

## 1. Visão geral

Apoiar o balcão da biblioteca universitária: emprestar, devolver e reservar exemplares, avisar os alunos e comprar livros novos.

**Cliente**: Biblioteca Universitária

**Quem usa**: Bibliotecária, Aluno

## 2. Requisitos funcionais

### Manutenção de Cadastros

O que se guarda sobre alunos, obras e exemplares.

#### Aluno

Quem pega livro emprestado e reserva. O cadastro é da Secretaria acadêmica; a biblioteca só o consulta. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF01` Identificar aluno pela matrícula | Bibliotecária | Ler a matrícula no balcão e trazer da Secretaria o nome, o e-mail e a situação da matrícula. | RN-06 | — |
| `RF02` Atualizar aluno com a Secretaria | Bibliotecária | Trocar o nome, o e-mail e a situação guardados pelos que a Secretaria informa a cada atendimento. Ninguém os digita. | — | — |
| `RF03` Consultar situação do aluno | Bibliotecária | Mostrar os empréstimos ativos, as reservas e as multas de um aluno. | — | — |
| `RF04` Consultar minha situação | Aluno | Mostrar ao aluno os próprios empréstimos, prazos, reservas e multas. Ele não vê os de outro aluno. | — | — |

**Campos de Aluno**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Matrícula | texto | obrigatório | — |
| Nome | texto | obrigatório, só leitura | — |
| E-mail | e-mail | obrigatório, só leitura | — |
| Situação da matrícula | lista, uma opção | obrigatório, só leitura | Opções: Ativa, Inativa. |

#### Obra

O livro como título: o que se busca no catálogo. Não é a cópia que está na estante. Contexto: Acervo.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF05` Buscar obras | Aluno, Bibliotecária | Encontrar obras por título, autor, assunto ou ISBN. | — | RNF01 |
| `RF06` Alterar Obra | Bibliotecária | Corrigir o título, os autores, o assunto ou o ISBN de uma obra catalogada. | — | RNF04 |
| `RF07` Consultar obra | Aluno, Bibliotecária | Mostrar os dados de uma obra do catálogo. | — | — |
| `RF08` Consultar disponibilidade da obra | Aluno, Bibliotecária | Mostrar quantos exemplares da obra existem e quantos estão disponíveis, para o aluno saber se vai ao balcão ou reserva. | — | — |

**Campos de Obra**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Título | texto | obrigatório | — |
| Autores | lista, várias opções | obrigatório | Opções: Robert C. Martin. |
| Assunto | texto | obrigatório | — |
| ISBN | texto | opcional | — |

#### Exemplar

A cópia física de uma obra, com um código de barras só dela. É o que sai da biblioteca. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF09` Cadastrar exemplar | Bibliotecária | Registrar uma cópia nova de uma obra já catalogada, como uma doação, pelo código de barras. | RN-13 | RNF04 |
| `RF10` Listar exemplares | Bibliotecária, Aluno | Mostrar os exemplares, com filtro por obra e por situação. | — | — |
| `RF11` Dar baixa em exemplar | Bibliotecária | Tirar do acervo um exemplar perdido ou estragado. Só exemplar disponível pode ser baixado. | RN-07 | RNF04 |
| `RF12` Visualizar Exemplar | Bibliotecária, Aluno | Mostrar a obra e a situação do exemplar que tem o código de barras lido. | — | — |

**Campos de Exemplar**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Código de barras | texto | obrigatório | — |
| Obra | lista com busca, uma opção | obrigatório | Opções: Engenharia de Software Moderna; Arquitetura Limpa; Refatoração. |
| Situação | lista, uma opção | obrigatório, só leitura | Opções: Disponível, Emprestado, Reservado, Baixado. |

### Processos de Negócio

O que acontece no balcão, na compra e nos avisos.

#### Empréstimo

O período em que um exemplar está com um aluno, da saída até a devolução. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF13` Emprestar exemplar | Bibliotecária | Registrar no balcão a saída de um exemplar para o aluno, com a data prevista de devolução. | RN-01, RN-02, RN-03, RN-05, RN-06, RN-07 | RNF04 |
| `RF14` Cancelar empréstimo | Bibliotecária | Desfazer um empréstimo registrado por engano. O exemplar volta, não há multa, e o registro continua no histórico, com quem cancelou, quando e por quê. | RN-07 | RNF04 |
| `RF15` Consultar empréstimo | Bibliotecária, Aluno | Mostrar o exemplar, a data prevista e a quantidade de renovações de um empréstimo. | — | — |
| `RF16` Renovar empréstimo | Bibliotecária, Aluno | Estender o prazo de um empréstimo ativo. | RN-01, RN-05, RN-07 | RNF04 |

**Campos de Empréstimo**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Matrícula do aluno | texto | obrigatório | — |
| Código de barras | texto | obrigatório | — |
| Data do empréstimo | data | obrigatório, só leitura | — |
| Data prevista | data | obrigatório, só leitura | — |
| Renovações | número | obrigatório, só leitura | — |

#### Reserva

O lugar de um aluno na fila de uma obra sem exemplar disponível. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF17` Reservar obra | Aluno, Bibliotecária | Pôr o aluno no fim da fila de uma obra que não tem exemplar disponível. Cada aluno tem no máximo uma reserva ativa por obra. | RN-06 | RNF04 |
| `RF18` Retirar exemplar reservado | Bibliotecária | Entregar ao aluno o exemplar separado para ele, dentro do prazo, e abrir o empréstimo. | RN-01, RN-02, RN-05, RN-07 | RNF04 |
| `RF19` Expirar reserva | Bibliotecária | Encerrar a reserva que ninguém retirou no prazo e passar o exemplar ao próximo da fila ou deixá-lo disponível. | RN-07 | RNF04 |

**Campos de Reserva**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Obra | lista com busca, uma opção | obrigatório | Opções: Engenharia de Software Moderna; Arquitetura Limpa; Refatoração. |
| Matrícula do aluno | texto | obrigatório | — |
| Situação | lista, uma opção | obrigatório, só leitura | Opções: Aguardando, Pronta, Concluída, Expirada. |
| Exemplar separado | texto | só leitura | — |
| Prazo para retirar | data | só leitura | — |

#### Devolução

A volta do exemplar ao balcão: encerra o empréstimo e pode gerar multa. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF20` Devolver exemplar | Bibliotecária | Registrar a volta do exemplar, encerrar o empréstimo, gerar a multa se houver atraso e atender a fila de reserva. | RN-04, RN-07, RN-08 | RNF04 |

**Campos de Devolução**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Código de barras | texto | obrigatório | — |
| Data da devolução | data | obrigatório, só leitura | — |
| Dias de atraso | número | obrigatório, só leitura | — |
| Multa gerada | texto | só leitura | — |

#### Multa

O valor que o aluno deve por devolver com atraso. Contexto: Circulação.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF21` Quitar multa | Bibliotecária | Registrar o pagamento de uma multa. Quitadas todas, o aluno volta a pegar emprestado e a renovar. | RN-01 | RNF04 |
| `RF22` Consultar valor diário da multa | Bibliotecária, Aluno | Mostrar o valor cobrado por dia de atraso. | — | — |
| `RF23` Ajustar valor diário da multa | Bibliotecária | Mudar o valor cobrado por dia de atraso. As multas já geradas não mudam. | RN-04 | RNF04 |

**Campos de Multa**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Matrícula do aluno | texto | obrigatório, só leitura | — |
| Dias de atraso | número | obrigatório, só leitura | — |
| Valor diário | texto | obrigatório, só leitura | — |
| Valor | texto | obrigatório, só leitura | — |
| Situação | lista, uma opção | obrigatório, só leitura | Opções: Pendente, Quitada. |

#### Aquisição de exemplares

A compra de exemplares novos, do pedido ao fornecedor até a chegada da caixa. Contexto: Aquisição.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF24` Abrir pedido de compra | Bibliotecária | Registrar o que comprar de um fornecedor, com a quantidade e o preço de cada obra e o total calculado. | RN-09 | RNF04 |
| `RF25` Enviar pedido ao fornecedor | Bibliotecária | Marcar que o pedido saiu para o fornecedor. A partir daí, ele pode receber exemplares. | RN-10 | RNF04 |
| `RF26` Receber exemplares | Bibliotecária | Conferir a caixa que chegou, lendo o código de barras de cada exemplar no item dele. | RN-10, RN-11, RN-12, RN-13 | RNF04 |
| `RF27` Cancelar pedido de compra | Bibliotecária | Desistir de um pedido do qual nada chegou. | RN-10 | RNF04 |
| `RF28` Encerrar pedido recebido em parte | Bibliotecária | Fechar o pedido que o fornecedor não vai completar. | RN-14 | RNF04 |
| `RF29` Consultar pedido de compra | Bibliotecária | Mostrar os itens de um pedido, o que já chegou e quanto falta de cada um. | — | — |

**Campos de Aquisição de exemplares**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Fornecedor | texto | obrigatório | — |
| Situação | lista, uma opção | obrigatório, só leitura | Opções: Aberto, Enviado, Recebido em parte, Recebido, Cancelado, Encerrado. |
| Itens | lista, várias opções com um texto em cada | obrigatório | Opções: Arquitetura Limpa, 1 x R$ 90; Refatoração, 3 x R$ 45. |

#### Aviso

O e-mail que diz ao aluno que o exemplar reservado o espera no balcão. Contexto: Avisos.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF30` Avisar o aluno | Aluno | Mandar um e-mail quando um exemplar fica separado para a reserva do aluno, com o título, o código do exemplar e o prazo. | RN-08, RN-13 | RNF04 |
| `RF31` Listar avisos enviados | Bibliotecária, Aluno | Mostrar os avisos enviados. O aluno vê só os dele. | — | — |

**Campos de Aviso**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Destinatário | e-mail | obrigatório, só leitura | — |
| Assunto | texto | obrigatório, só leitura | — |
| Data de envio | data | obrigatório, só leitura | — |
| Mensagem | texto longo | obrigatório, só leitura | — |

#### Catalogação de obras

O registro de um título novo no catálogo, antes de existir exemplar dele. Contexto: Acervo.

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF32` Catalogar obra | Bibliotecária | Registrar um título novo no catálogo, com o formulário da Obra. Dois títulos não repetem o mesmo ISBN. | — | RNF04 |

### Relatórios

O que a bibliotecária consulta para acompanhar a biblioteca.

#### Pedidos de compra por situação

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF33` Pedidos de compra por situação | Bibliotecária | Listar os pedidos de compra, do mais recente ao mais antigo. | — | — |

**Campos de Pedidos de compra por situação**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Situação | lista, uma opção | filtro | — |
| Fornecedor | texto | coluna | Exemplos: Livraria Central, Livraria Central, Editora do Porto. |
| Aberto em | data | coluna | Exemplos: 02/03/2027, 09/03/2027, 15/03/2027. |
| Situação do pedido | texto | coluna | Exemplos: Recebido, Recebido em parte, Enviado. |
| Total | número | coluna | Exemplos: R$ 225, R$ 180, R$ 90. |

#### Histórico de alterações

| Requisito | Ator | Para quê | Regras | Não funcionais |
|---|---|---|---|---|
| `RF34` Histórico de alterações | Bibliotecária | Mostrar quem mudou o quê e quando, com o valor antigo e o novo. O histórico é só para consulta. | — | RNF04 |

**Campos de Histórico de alterações**

| Campo | Tipo | Uso | Observação |
|---|---|---|---|
| Data de início | data | filtro | — |
| Data de término | data | filtro | — |
| Ação | texto | filtro | — |
| Quando | data | coluna | Exemplos: 10/03/2027 09:12, 10/03/2027 10:40, 11/03/2027 08:05. |
| Quem | texto | coluna | Exemplos: Bibliotecária, Bibliotecária, Bibliotecária. |
| O que fez | texto | coluna | Exemplos: Empréstimo criado, Exemplar devolvido, Valor da multa alterado. |
| Antes e depois | texto | coluna | Exemplos: sem valor anterior, emprestado → disponível, R$ 1 → R$ 2. |

## 3. Regras de negócio

| Regra | O que diz | Tipo | Requisitos |
|---|---|---|---|
| `RN-01` | Aluno com multa pendente não pode retirar novo exemplar nem renovar empréstimo; a recusa informa o valor devido em reais. | restrição | RF13, RF16, RF18, RF21 |
| `RN-02` | Cada aluno pode manter no máximo 3 empréstimos ativos ao mesmo tempo. | restrição | RF13, RF18 |
| `RN-03` | Todo empréstimo aponta um aluno e um exemplar físico, cada um pelo seu identificador. | fato | RF13 |
| `RN-04` | A multa por dia de atraso é lida de uma tabela (R$ 1,00 no início); toda mudança na tabela registra quem mudou, quando, o valor antigo e o novo. | cálculo | RF20, RF23 |
| `RN-05` | O prazo do empréstimo e da renovação é de 14 dias letivos, contados pelo calendário acadêmico. | cálculo | RF13, RF16, RF18 |
| `RN-06` | Só aluno com matrícula ativa na Secretaria pode tomar empréstimo ou registrar reserva. | restrição | RF01, RF13, RF17 |
| `RN-07` | O exemplar está disponível, emprestado, reservado ou baixado. Devolvido com fila de reserva na obra, ele passa a reservado, nunca a disponível, e o primeiro da fila tem 3 dias para retirá-lo. | ativador de ação | RF11, RF13, RF14, RF16, RF18, RF19, RF20 |
| `RN-08` | A devolução, a multa e a reserva atendida são gravadas juntas ou nenhuma é. O aviso ao aluno só sai depois disso, e uma vez só por reserva. | restrição | RF20, RF30 |
| `RN-09` | Só a bibliotecária abre e opera pedidos de compra. O pedido tem um fornecedor e ao menos um item; cada item aponta uma obra já catalogada, uma quantidade inteira a partir de 1 e um preço maior que zero. | restrição | RF24 |
| `RN-10` | O pedido vai de aberto a enviado, a recebido em parte e a recebido. Só pode ser cancelado antes do primeiro recebimento. | restrição | RF25, RF26, RF27 |
| `RN-11` | No recebimento, cada exemplar é identificado pelo código de barras, único em toda a biblioteca. Só pedido enviado recebe exemplar, e nunca mais do que o encomendado: o recebimento que passaria é recusado inteiro. | restrição | RF26 |
| `RN-12` | Os exemplares recebidos são cadastrados depois que o recebimento é gravado; o mesmo código de barras nunca cadastra dois exemplares. | ativador de ação | RF26 |
| `RN-13` | Exemplar novo de obra com fila, comprado ou cadastrado à mão, vai para a reserva mais antiga: nasce reservado, com 3 dias para a retirada, e o aluno é avisado. | ativador de ação | RF09, RF26, RF30 |
| `RN-14` | Pedido recebido em parte que o fornecedor não vai completar pode ser encerrado; os exemplares que chegaram ficam, e o que falta passa a não entregue. | restrição | RF28 |

## 4. Requisitos não funcionais

| Requisito | O que garante | Como se confere | Vale para |
|---|---|---|---|
| `RNF01` Tempo de resposta da busca (desempenho) | A busca por título, autor, assunto ou ISBN responde em no máximo 1 segundo. | Com 1.000 obras no acervo, 95% das buscas respondem nesse tempo. | RF05 |
| `RNF02` Fronteira entre as áreas (implementação) | Cada área do sistema só acessa os dados de outra pela interface que ela oferece. | Uma verificação automática, que roda junto com os testes, acusa a quebra. | o sistema todo |
| `RNF03` Testes das regras (confiabilidade) | Os testes automatizados acusam a regra de negócio que alguém quebrar. | Todo critério de aceite tem teste, e os testes das regras alcançam nota de mutação de pelo menos 80%. | o sistema todo |
| `RNF04` Histórico de alterações (segurança) | Toda mudança no valor da multa, toda operação de balcão, de acervo, de compra e de avisos e toda tentativa de acesso negada ficam registradas com autor, data e o que mudou. O registro não é alterado nem apagado. | O teste de cada operação confere o registro, e o banco só deixa incluir. | RF06, RF09, RF11, RF13, RF14, RF16, RF17, RF18, RF19, RF20, RF21, RF23, RF24, RF25, RF26, RF27, RF28, RF30, RF32, RF34 |
