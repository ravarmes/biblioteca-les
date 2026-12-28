# ADR-0035: O valor diário da multa é da Circulação, e o módulo Configuração deixa de existir

- **Status**: Aceita — altera a [ADR-0007](0007-multa-em-tabela.md) e a [ADR-0017](0017-distribuicao-de-dados-entre-schemas.md) quanto ao lugar da tabela
- **Data**: 2026-12-28

## Contexto e problema

A ADR-0007 pôs o valor diário da multa numa tabela e deu a ela um módulo próprio, `configuracao`. O módulo nasceu do jeito de guardar o dado, uma tabela que alguém edita, e não de um contexto do negócio. As quatro pistas que o projeto usa para achar uma fronteira dizem que ela não existe:

- **palavras**: "multa" e "dia de atraso" são palavras do balcão, e querem dizer a mesma coisa nos dois lados;
- **pessoas**: quem ajusta o valor é a bibliotecária, a mesma que recebe a devolução;
- **regras**: a RN-03 calcula a multa e a RN-04 diz de onde vem o valor; uma não faz sentido sem a outra;
- **registros**: só a devolução lê a tabela.

O custo aparecia no código: para calcular a própria multa, a Circulação perguntava o valor a outro módulo, por uma fachada, antes de abrir a transação.

## Opções consideradas

1. **Manter o módulo**, como um lugar para parâmetros que surgirem depois. Nenhum outro parâmetro surgiu, e o próximo teria o mesmo problema: um parâmetro pertence ao contexto que o usa.
2. **Juntar com a Auditoria**, num módulo de apoio só. São dois assuntos que não se tocam: um é regra da Circulação, e o outro é um registro que serve a todos.
3. **Levar o valor para a Circulação**, com a tabela, as duas fatias e a história da spec.

## Decisão

Adotar a opção **3**.

1. `TabelaDeMulta` continua sendo um agregado próprio, agora em `packages/modules/circulacao/dominio`, com as fatias `consultar-tabela-de-multa` e `atualizar-tabela-de-multa`.
2. A migration `0009` leva `tabelas_de_multa` do schema `configuracao` para `circulacao`, com o valor e a versão que ela tiver, e remove o schema vazio.
3. `devolverExemplar` lê o valor na mesma transação em que grava a multa. A `TabelaDeMultaFacade` deixa de existir.
4. A rota passa de `/api/v1/configuracao/tabela-de-multa` para `/api/v1/circulacao/tabela-de-multa`.
5. A história vira a 7 da [spec 003](../../specs/003-circulacao-emprestimos-reservas-multas/spec.md), com os critérios `[7.1]` a `[7.6]`, e a pasta `005` sai.

O resto da ADR-0007 continua valendo: o valor fica em tabela, com `versao`, cada mudança é auditada, e a multa guarda o valor do dia em que nasceu. A Auditoria continua um módulo à parte, genérico: ela registra o que todos os contextos fazem e não decide nada por eles.

## Consequências

- Positivas: quem trabalha na multa lê um módulo só, e a devolução tem uma leitura a menos fora da transação.
- Positivas: são cinco módulos, e cada um corresponde a um contexto do mapa.
- Negativas: quem chamava a rota antiga recebe `404` e precisa trocar o caminho.
- Negativas: a mudança de schema e a do código precisam subir juntas; enquanto a versão antiga ainda estiver no ar, ela não acha a tabela. No perfil padrão isso não pesa, porque a aplicação é um processo só e aplica as migrations ao subir. No perfil com o Acervo em outro processo ([ADR-0009](0009-monolito-modular-com-extracao-provada.md)), se os dois usarem o mesmo banco, atualize os dois juntos: o primeiro que subir aplica a `0009`, e um balcão antigo não consegue mais devolver com atraso.
- Negativas: quem escreve `configuracao` na variável `MODULES` precisa tirar o nome, ou a aplicação não sobe.
