# ADR-0036: Relatório é uma fatia de leitura, com período obrigatório e totais calculados no servidor

- **Status**: Aceita
- **Data**: 2026-12-29

## Contexto e problema

As telas mostram um aluno, uma obra ou um pedido por vez. Quem dirige a biblioteca faz outras perguntas: quem mais reservou no semestre, que obras saem mais, quanto foi pedido a cada fornecedor. Responder pede agrupar e somar muitos registros, com filtros. Era preciso decidir onde esse código mora, o que limita uma consulta grande e quem faz as somas.

## Opções consideradas

1. **Somar na tela**, com as rotas de lista que já existem. Não muda a API, mas a lista vem em páginas: a tela teria de buscar todas para chegar ao total.
2. **Um módulo de relatórios** que lê as tabelas de todos os contextos. Junta tudo num lugar, mas quebra a fronteira no banco ([ADR-0016](0016-fronteira-no-banco-schema-e-role-por-modulo.md)): a role dele teria de enxergar os schemas dos outros.
3. **Cada relatório é uma fatia de leitura** do módulo dono dos dados, com a consulta de agrupamento no repositório dele.

## Decisão

Adotar a opção **3**.

1. Cada relatório é um requisito, um caso de uso e uma fatia: `relatar-reservas-por-aluno` e `relatar-obras-mais-emprestadas` na Circulação, e `relatar-compras-por-fornecedor` na Aquisição. A fatia é `readOnly` e só a bibliotecária a usa.
2. O período é obrigatório, inclui os dois dias das pontas e tem no máximo 366 dias. É ele que limita a consulta, no lugar da paginação: um relatório em páginas não mostra o total.
3. O banco agrupa e conta; o caso de uso ordena e soma os totais com `sumColumn`, sobre as mesmas linhas que devolve. O total nunca diverge do que está na tela.
4. O que foi cancelado não conta como empréstimo nem como compra. No relatório de reservas, a cancelada aparece numa coluna, porque a desistência é parte da resposta.
5. O título da obra vem do Acervo pela `AcervoFacade`, no `prepare`, como nas outras fatias.
6. Nenhum índice novo. Com o volume desta biblioteca a leitura da tabela inteira é rápida, e índice sem medida é custo em toda gravação.

Os critérios estão nas Histórias 9 e 10 da [spec 003](../../specs/003-circulacao-emprestimos-reservas-multas/spec.md) e na História 10 da [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md).

## Consequências

- Positivas: as fronteiras entre os módulos continuam de pé, um relatório novo não mexe nos outros, e o mesmo teste roda no repositório em memória e no PostgreSQL.
- Negativas: um relatório que cruze dois contextos (o preço pago e as vezes que a obra saiu, por exemplo) pede uma leitura em cada um e a junção no caso de uso.
- Negativas: o dia é o dia em UTC, como nas outras datas do sistema. Uma reserva feita às 22h de Brasília conta no dia seguinte.
- Fora desta decisão: exportar para PDF ou planilha e guardar relatórios prontos.
