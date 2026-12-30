# ADR-0037: A referência entre classes segue o agregado e o contexto, e o empréstimo não guarda a obra

- **Status**: Aceita
- **Data**: 2026-12-29

## Contexto e problema

O diagrama de classes mostrava a mesma ligação de dois jeitos: `Emprestimo` tinha uma linha até `Aluno` e também o atributo `alunoId`. `Exemplar` guardava o `obraId` sem linha nenhuma, e quem lia não sabia dizer se faltava a linha ou sobrava o atributo.

Havia ainda uma repetição. `Emprestimo` guardava `exemplarId` e `obraId`, mas o `Exemplar` já sabe de que obra é, e isso nunca muda depois do cadastro. A tabela `circulacao.emprestimos` repetia a coluna.

E o desenho e o banco discordavam em três pontos: o diagrama dizia que um empréstimo tem no máximo uma multa, e a tabela aceitava duas; `Aluno` mostrava a `situacaoMatricula`, que a biblioteca pergunta à Secretaria a cada empréstimo e não guarda; e `Aviso` mostrava só um dos três `id` que a tabela tem.

## Opções consideradas

1. **Só linhas**, sem atributo de `id`. É o que Larman recomenda para o modelo de domínio, mas o diagrama deixa de mostrar o que cruza a fronteira.
2. **Só atributos** entre agregados, sem linha, como nos diagramas de Vernon (*Effective Aggregate Design*, parte II). O leitor precisa deduzir pelo nome qual `id` é de uma classe do mesmo contexto e qual vem de fora.
3. **O padrão da Microsoft** (*.NET Microservices: Architecture for Containerized .NET Applications*, [Figura 7-9](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/microservice-domain-model)): linha cheia dentro do agregado, atributo e seta tracejada até a raiz de outro agregado, e só o atributo quando a outra classe é de outro contexto.

## Decisão

Adotar a opção **3**.

| A outra classe está | No diagrama de classes | No banco |
|---|---|---|
| no mesmo agregado | seta cheia, da raiz para a parte ou de uma parte para outra, sem o `id` da outra classe | chave estrangeira |
| em outro agregado do mesmo contexto | atributo `<outra>Id` e seta tracejada até a raiz dele | chave estrangeira |
| em outro contexto | só o atributo `<outra>Id`, sem linha | coluna comum, sem chave estrangeira ([ADR-0016](0016-fronteira-no-banco-schema-e-role-por-modulo.md)) |

1. O modelo conceitual não muda: só nomes, linhas e multiplicidades, sem `id` e sem seta.
2. `Emprestimo` deixa de guardar o `obraId`. A migration `0010` remove a coluna `circulacao.emprestimos.obra_id` e o índice dela. Quem precisa da obra a lê do exemplar, no mesmo schema.
3. A API não muda: o `EmprestimoDto` continua com `obraId` e `tituloObra`, montados a partir do exemplar.
4. A multiplicidade também vale no banco: `multas.emprestimo_id` ganha `UNIQUE`, na mesma migration.
5. O diagrama mostra o que o sistema guarda: sai a `situacaoMatricula` do `Aluno`, e o `Aviso` ganha os `id` e os nomes que estão no código e na tabela.
6. No código, `Emprestimo` e `Multa` continuam com `alunoId`, e `Multa`, com `emprestimoId`: é o que o repositório grava na chave estrangeira. O diagrama os omite porque a seta cheia já diz a mesma coisa.

O modelo do banco, com as chaves primárias e as estrangeiras de cada schema, está em [`docs/analise/banco.md`](../analise/banco.md), gerado das migrations.

## Consequências

- Positivas: olhando o diagrama, dá para dizer qual `id` é chave estrangeira no banco e qual é só uma coluna.
- Positivas: a segunda multa do mesmo empréstimo é recusada pelo banco, mesmo que um erro no código a tente gravar.
- Positivas: a obra de um empréstimo está num lugar só, e as duas tabelas não têm como discordar.
- Negativas: o relatório das obras mais emprestadas passa a juntar `emprestimos` e `exemplares`, e as fatias que devolvem um empréstimo buscam também o exemplar.
- Negativas: a seta tracejada com multiplicidade é notação da Microsoft. Na UML, a linha tracejada com seta é uma dependência, que não leva multiplicidade, e Vernon não desenha essa seta.
- Negativas: a migration `0010` apaga a coluna, e um processo com o código antigo ainda a lê. No perfil padrão isso não pesa, porque a aplicação é um processo só. No perfil com o Acervo em outro processo ([ADR-0009](0009-monolito-modular-com-extracao-provada.md)), se os dois usarem o mesmo banco, atualize os dois juntos: o primeiro que subir aplica a `0010`, e um balcão antigo não consegue mais ler nem gravar empréstimo.
