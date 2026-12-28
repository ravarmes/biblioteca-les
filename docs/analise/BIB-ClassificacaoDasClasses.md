# Classificação das classes

| Classe         | Categoria      | Contexto     |
|----------------|----------------|--------------|
| Aluno          | aggregate root | Circulação   |
| Exemplar       | aggregate root | Circulação   |
| Reserva        | aggregate root | Circulação   |
| Obra           | aggregate root | Acervo       |
| Pedido         | aggregate root | Aquisição    |
| Aviso          | aggregate root | Avisos       |
| TabelaDeMulta  | aggregate root | Configuração |
| Emprestimo     | entity         | Circulação   |
| Multa          | entity         | Circulação   |
| ItemDoPedido   | entity         | Aquisição    |
| Recebimento    | entity         | Aquisição    |
| CodigoDeBarras | value object   | Circulação   |
| Matricula      | value object   | Circulação   |
| Email          | value object   | Circulação   |
| Dinheiro       | value object   | Circulação   |
| TituloDaObra   | value object   | Acervo       |
| Isbn           | value object   | Acervo       |

`Emprestimo` e `Multa` fazem parte do agregado `Aluno`; `ItemDoPedido` e `Recebimento`, do agregado `Pedido`. A Aquisição também
usa `Dinheiro` e `CodigoDeBarras`, mas com classes próprias: um contexto não importa o domínio do outro. O diagrama mostra só as
da Circulação.
