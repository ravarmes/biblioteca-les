# ADR-0038: O caso de uso se chama inserir, alterar, excluir ou visualizar

- **Status**: Aceita. Muda os nomes da [ADR-0034](0034-cancelar-emprestimo-registrado-por-engano.md)
- **Data**: 2027-01-01

## Contexto e problema

Um requisito, um caso de uso, uma tarefa do cronograma e uma fatia são a mesma coisa vista de quatro lugares, e têm o mesmo nome. Até aqui o nome era o verbo do balcão: *emprestar exemplar*, *catalogar obra*, *dar baixa em exemplar*, *consultar obras*. A leitura é boa, mas cada conceito pede um verbo próprio, e quem levanta os requisitos precisa escolher um a cada vez. O [IACASE](https://iacase.vargascode.com.br/) gera os requisitos de um conceito com quatro nomes fixos, e o projeto de exemplo não os usava: quem comparava o seu projeto com este via dois padrões.

Havia também uma contradição. *Cancelar empréstimo* desfazia um registro feito por engano, e *cancelar reserva* marcava uma reserva que existiu e da qual o aluno desistiu. Era a mesma palavra para dois fatos diferentes.

## Opções consideradas

1. **Manter os verbos do balcão.** Nada muda no código, mas o exemplo continua diferente do que a ferramenta gera.
2. **Quatro nomes só nos cadastros**, com o verbo do negócio nos processos. Separa *inserir obra* de *emprestar exemplar*, mas obriga a decidir, a cada requisito, se aquilo é cadastro ou processo.
3. **Quatro nomes em tudo**, cadastro e processo: *Inserir*, *Alterar*, *Excluir* e *Visualizar* + conceito. São quase os do menu padrão do Protheus (TOTVS), que diz *Incluir* onde aqui se diz *Inserir*.

## Decisão

Adotar a opção **3**.

1. O caso de uso se chama *Inserir*, *Alterar*, *Excluir* ou *Visualizar* + o conceito: emprestar é *Inserir Empréstimo*, devolver é *Inserir Devolução*, dar baixa é *Excluir Exemplar*, consultar é *Visualizar Obra*.
2. *Excluir* tira de uso: o lançamento feito por engano ou, no exemplar, o livro perdido ou estragado que sai do acervo (a *baixa* do balcão). O registro não se apaga. *Cancelar* é um caso de uso a mais, para o registro que aconteceu e continua à vista como cancelado: *Cancelar Reserva*, *Cancelar Pedido de Compra*.
3. O passo que só o negócio faz fica com o verbo dele: renovar, retirar, expirar, quitar, enviar, receber, encerrar. Os relatórios, o *Avisar o aluno*, o *Ajustar valor diário da multa* e o *Histórico de alterações* também não mudam.
4. No código, o nome do caso de uso aparece na pasta da fatia, no handler, nos tipos `...Request` e `...Resultado`, no `operationId`, nos hooks do frontend e no nome do mediador (`circulacao.inserir-emprestimo`). Os números `RF` e `UC` continuam os mesmos.
5. **A língua do domínio não muda.** Os métodos dos agregados continuam `tomarEmprestado`, `emprestar`, `devolver` e `darBaixa`; as situações, `emprestado` e `baixado`; os eventos, `ExemplarDevolvido`. As fatias de lista (`listar-exemplares`, `buscar-obras`) também ficam: um requisito *Visualizar* tem a tela que lista, filtra e abre um registro.
6. **Exceção: o empréstimo registrado por engano.** Nele o *cancelar* estava no domínio e contradizia o item 2. `Emprestimo.cancelar` passa a `excluir`, a situação `cancelado` a `excluido`, `Cancelamento` a `Exclusao`, `cancelamentos_de_emprestimo` a `exclusoes_de_emprestimo`, e a rota `/cancelar` a `/excluir`. O resto da [ADR-0034](0034-cancelar-emprestimo-registrado-por-engano.md) continua valendo: o motivo é obrigatório, não há multa, e o registro não se apaga.
7. A tela fala a língua do balcão. Os botões *Registrar Empréstimo*, *Registrar Devolução* e *Abrir pedido* continuam, e só o texto de cancelar empréstimo mudou para *Excluir empréstimo*. O quadro que leva a palavra do balcão ao nome do sistema está no [`docs/dominio.md`](../dominio.md).

## Consequências

- Positivas: o projeto de exemplo tem os nomes que o IACASE gera, e quem levanta os requisitos só muda o que o negócio pedir.
- Positivas: *excluir* e *cancelar* têm um sentido cada: o empréstimo que nunca houve é excluído; a reserva de que o aluno desistiu é cancelada.
- Negativas: a migration `0011` muda o nome da tabela e da situação, e um processo com o código antigo ainda usa os de antes. No perfil padrão isso não pesa, porque a aplicação é um processo só. No perfil com o Acervo em outro processo ([ADR-0009](0009-monolito-modular-com-extracao-provada.md)), se os dois usarem o mesmo banco, atualize os dois juntos: o primeiro que subir aplica a `0011`, e um balcão antigo não consegue mais cancelar empréstimo e conta os excluídos no relatório de obras mais emprestadas.
- Negativas: quem lê *Inserir Empréstimo* precisa saber que é o *emprestar* do balcão. O glossário faz essa ponte.
- Negativas: *inserir* também é como o repositório chama o gravar de uma linha (`repo.inserirReserva`). O caso de uso `inserirReserva` é o que alguém pede ao sistema; o método da porta é um dos passos dele.
- Negativas: *excluir* sugere apagar, e aqui nada é apagado. O exemplar fica `baixado`, e o empréstimo, `excluido`, com o motivo.
- O banco muda pela migration `0011_excluir_emprestimo.sql`, que renomeia a tabela e as colunas e troca a situação dos empréstimos que já existiam. Os eventos antigos da trilha de auditoria continuam com a ação `emprestimo.cancelado`, porque a trilha não se reescreve.
- A rota muda de nome, e quem chamava `/emprestimos/{id}/cancelar` ou `/exemplares/{id}/dar-baixa` passa a chamar `/excluir`. O único cliente da API é o frontend deste repositório, que mudou junto.
- As ADRs anteriores ficam como foram escritas, com os nomes da época.
