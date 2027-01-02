# ADR-0034: Empréstimo registrado por engano é cancelado, não devolvido nem apagado

- **Status**: Aceita. Os nomes mudaram na [ADR-0038](0038-nomes-dos-casos-de-uso.md): o que aqui se chama *cancelar* hoje é *excluir*
- **Data**: 2026-12-28

## Contexto e problema

A bibliotecária lê o código do livro errado ou digita a matrícula de outra pessoa, e o sistema registra um empréstimo que não aconteceu. Até aqui a única saída era devolver o exemplar. Só que devolver diz outra coisa: que o aluno levou o livro e trouxe de volta. O histórico dele ganha um empréstimo que não existiu e, se o engano só aparece depois do vencimento, a devolução gera uma multa que ninguém deve.

## Opções consideradas

1. **Devolver**, como hoje. Não muda nada no código, mas grava um fato falso e pode cobrar multa indevida.
2. **Apagar o empréstimo** (`DELETE`). O histórico fica limpo, mas some a prova do engano, e a auditoria passa a citar um empréstimo que não existe.
3. **Cancelar**: o empréstimo continua gravado, com uma situação própria (`cancelado`), e o cancelamento guarda quem, quando e por quê.

## Decisão

Adotar a opção **3**.

1. `Emprestimo` ganha a situação `cancelado` e o método `cancelar`. Só um empréstimo `ativo` pode ser cancelado, o motivo é obrigatório e `dataDevolucao` continua vazia.
2. O motivo, quem cancelou e quando ficam em `circulacao.cancelamentos_de_emprestimo`, uma linha por empréstimo. A role do módulo só lê e insere nessa tabela. A mesma transação audita `emprestimo.cancelado`.
3. Cancelar **não gera multa**, nem com o empréstimo vencido.
4. O exemplar liberado segue a `RN-07`: vai para a reserva mais antiga da obra, se houver fila; senão, volta a `disponivel`. O aviso sai pelo `ExemplarDevolvido` v1, como já acontece quando uma reserva expira.
5. Só a bibliotecária cancela. O aluno que levou o livro e desistiu dele devolve.

Nenhuma regra `RN` nova foi criada: o que está acima vale só para este caso de uso e está nos critérios `[6.1]` a `[6.10]` da [spec 003](../../specs/003-circulacao-emprestimos-reservas-multas/spec.md).

## Consequências

- Positivas: o histórico do aluno não conta um empréstimo que não houve, ninguém paga multa por erro do balcão, e o engano continua visível para quem confere.
- Negativas: `SituacaoDoEmprestimo` tem um terceiro valor, e todo `switch` ou rótulo de tela que o usa precisa tratá-lo.
- Negativas: o e-mail do `ExemplarDevolvido` diz que o exemplar "foi devolvido", o que não é exato num cancelamento. Para quem está na fila a informação útil é a mesma: o exemplar está no balcão, reservado por 3 dias.
- Fora desta decisão: se o empréstimo veio da retirada de uma reserva, a reserva continua `concluida`; o aluno que ainda quer a obra reserva de novo.
