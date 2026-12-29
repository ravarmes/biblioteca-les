# O projeto da biblioteca no VargasCode CASE

As atividades 01 a 05 do [processo de desenvolvimento](https://cursos.vargascode.com.br/cursos/curso-les/processo/) são feitas
no [VargasCode CASE](https://case.vargascode.com.br/). Aqui está o projeto da biblioteca como ele fica ao fim de cada uma, para
você abrir na ferramenta e comparar com o seu, e o que a ferramenta exporta dele.

| Atividade | O projeto até ali | O que a ferramenta exporta |
|---|---|---|
| 01 · Levantar Requisitos | [`BIB-Projeto-atividade-01.json`](BIB-Projeto-atividade-01.json) | [Documento de Requisitos em PDF](../requisitos/BIB-DocumentoDeRequisitos.pdf) e [em HTML](https://ravarmes.github.io/biblioteca-les/requisitos/BIB-DocumentoDeRequisitos.html) |
| 02 · Modelar o Domínio | [`BIB-Projeto-atividade-02.json`](BIB-Projeto-atividade-02.json) | [Modelo Conceitual](../requisitos/BIB-ModeloConceitual.png), [Mapa de Contexto](../requisitos/BIB-MapaDeContexto.png) e os estados do [Exemplar](../requisitos/BIB-Estados-Exemplar.png) e do [Pedido](../requisitos/BIB-Estados-Pedido.png) |
| 03 · Elaborar Cronograma do Projeto | [`BIB-Projeto-atividade-03.json`](BIB-Projeto-atividade-03.json) | [Cronograma](../analise/BIB-Cronograma.pdf) |
| 04 · Elaborar Casos de Uso | [`BIB-Projeto-atividade-04.json`](BIB-Projeto-atividade-04.json) | [Descrição dos Casos de Uso](../analise/BIB-DescricaoDosCasosDeUso.pdf) e [Diagrama de Casos de Uso](../analise/BIB-DiagramaDeCasosDeUso.png) |
| 05 · Elaborar Diagrama de Classes | [`BIB-Projeto.json`](BIB-Projeto.json), o projeto completo | [Diagrama de Classes](../analise/BIB-DiagramaDeClasses.png) |

Do projeto completo saem também três documentos em Markdown, que um agente de IA lê melhor do que um PDF ou uma imagem. No seu projeto,
quem os escreve é o comando `npm run specs` do [esqueleto](https://github.com/ravarmes/curso-les-esqueleto):

| O que você escreve no CASE | O documento gerado |
|---|---|
| Documento de Requisitos | [`docs/requisitos/requisitos.md`](../requisitos/requisitos.md) |
| Modelo de Domínio | [`docs/case/dominio.md`](dominio.md) |
| Diagrama de Classes | [`docs/analise/classes.md`](../analise/classes.md) |

No seu projeto o segundo fica em `docs/dominio.md`. Aqui esse nome já era de um documento mais antigo, escrito à mão, que também conta onde
cada regra mora no código.

## Como abrir um dos arquivos

1. Baixe o JSON: abra o arquivo no GitHub e clique em **Download raw file**.
2. Abra o [VargasCode CASE](https://case.vargascode.com.br/) e clique em **Importar**.
3. Escolha o arquivo. Ele entra como um projeto novo, sem mexer nos que você já tem.

## O que muda em relação aos vídeos

Os vídeos das atividades param numa versão reduzida: um caso de uso escrito por inteiro, um dicionário de campos, duas
regras de negócio, um requisito não funcional. Aqui o projeto está completo: 34 requisitos funcionais, 14 regras de negócio, 25
casos de uso com 111 critérios de aceite e 34 tarefas no cronograma. O que aparece nos vídeos continua com o mesmo nome e o mesmo
número: o `RF13` é Emprestar exemplar, e o `UC01` tem os quatro passos com que ele fica depois da atividade 08.

Um caso de uso é um objetivo de quem usa o sistema, uma fatia e uma tarefa no cronograma. Por isso cada operação de um cadastro é um
caso de uso: cadastrar um exemplar é o `UC17`, dar baixa nele é o `UC23`, e catalogar uma obra (`UC07`) e corrigi-la (`UC25`) também são
dois. No balcão é igual: devolver (`UC03`) encerra um empréstimo que aconteceu, e cancelar (`UC16`) desfaz um que foi registrado por
engano. Quando dois requisitos servem ao mesmo objetivo, ficam juntos: listar os exemplares e ver um deles, `RF10` e `RF12`, são o
`UC24`, Consultar exemplares.

Regra de negócio e requisito não funcional ficam em listas separadas. A regra valeria até com fichas de papel: "cada aluno pode
manter no máximo 3 empréstimos ativos" é a `RN-02`. Ela é escrita uma vez, na seção 4 do Documento de Requisitos, e os requisitos e os
critérios de aceite apontam para ela pelo número. O requisito não funcional diz como o sistema se comporta, traz a medida que o
confere e fica na seção 3: o tempo de resposta da busca é o `RNF01`.

Cada requisito não funcional diz para o que vale. O `RNF01`, da busca em 1 segundo, vale para um requisito, o `RF05`, Buscar obras. O
`RNF04`, do histórico de alterações, vale para os 20 requisitos que mudam alguma coisa ou mostram o histórico. O `RNF02`, da fronteira entre
as áreas, e o `RNF03`, dos testes, valem para o sistema todo: não há requisito que escape deles. A ligação serve na hora de
construir: a spec de cada caso de uso traz os requisitos não funcionais que ele precisa atender.

Os contextos nascem na atividade 02. Por isso o arquivo da atividade 01 tem os conceitos sem contexto, e do segundo em diante cada
conceito, termo, caso de uso e classe diz de qual ele é. São cinco: Circulação, Acervo, Aquisição, Avisos e Auditoria.

No diagrama de classes, a cor vem do contexto e o agregado é escolhido em cada classe. `Emprestimo` e `Multa` são do agregado `Aluno`, e
`Cancelamento` acompanha o empréstimo que foi cancelado; `ItemDoPedido` e `Recebimento` são do agregado `Pedido`. `Dinheiro` não tem
agregado na Circulação, porque serve à `Multa` e à `TabelaDeMulta`. `Dinheiro` e `CodigoDeBarras` aparecem duas vezes no diagrama, na
Circulação e na Aquisição: um contexto não importa o domínio do outro, então cada um tem a sua classe.

Toda raiz de agregado e toda entidade tem `id`; objeto de valor não tem. Quem aponta para outra classe guarda uma cópia do `id` dela: o
`obraId` do `Exemplar` é o `id` da `Obra`. Como a `Obra` é de outro contexto, o Acervo, não há linha no diagrama nem chave estrangeira no
banco ([ADR-0016](../adr/0016-fronteira-no-banco-schema-e-role-por-modulo.md)).

O cronograma é um exemplo: as pessoas, as horas e os valores são inventados, e a ferramenta conta os dias de segunda a sexta,
sem descontar os feriados.

A ordem das fatias é a do risco. O contexto principal começa pela fatia mais complexa, emprestar exemplar, e nenhuma fatia dele
espera um cadastro: até a tela de catalogar obra ficar pronta, bastam alguns registros de teste no banco. Só os contratos precisam
vir antes. Com eles prontos, a Carla cuida dos contextos de suporte enquanto o Bruno faz a Circulação. A divisão por contexto é desta
equipe inventada. O roteiro do processo divide de outro jeito, por classe do modelo conceitual
([atividade 03](https://cursos.vargascode.com.br/cursos/curso-les/processo/atividades/03-elaborar-cronograma-do-projeto.html)).

## De um número a outro

O [`docs/dominio.md`](../dominio.md) resume os requisitos em seis, de `RF-01` a `RF-06`. O Documento de Requisitos detalha os
mesmos em 34, de `RF01` a `RF34`. As regras, de `RN-01` a `RN-14`, têm o mesmo número nos dois.

| Em `dominio.md` | No Documento de Requisitos |
|---|---|
| `RF-01`, o balcão | `RF01`, `RF02`, `RF09` a `RF16`, `RF18` a `RF20` |
| `RF-02`, a situação do aluno | `RF03`, `RF04`, `RF15`, `RF21` |
| `RF-03`, a reserva | `RF08`, `RF17`, `RF18` |
| `RF-04`, o aviso | `RF30`, `RF31` |
| `RF-05`, o catálogo, a multa e o histórico | `RF05` a `RF07`, `RF22`, `RF23`, `RF32`, `RF34` |
| `RF-06`, a compra | `RF24` a `RF29`, `RF33` |

Os critérios de aceite também têm dois números. No documento de casos de uso, o primeiro número é o do caso de uso: `[3.2]` é o
segundo critério do `UC03`. As specs deste repositório foram escritas antes desse documento, e nelas a contagem recomeça em cada
pasta: o primeiro número é o da história dentro daquela spec. Os testes citam o número da spec. **No seu projeto não há dois
números**: a spec é copiada do documento de casos de uso, e o `[3.2]` da spec é o mesmo `[3.2]` do `UC03`.

| Spec deste repositório | Caso de uso no CASE |
|---|---|
| 002, história 1 | `UC07` Catalogar obra; o `[1.5]` é do `UC25` Alterar obra |
| 002, história 2 | `UC19` Buscar obras |
| 003, `[1.1]` a `[1.6]` | `UC01` Emprestar exemplar |
| 003, `[2.1]` a `[2.4]` | `UC03` Devolver exemplar |
| 003, `[3.1]` e `[3.2]` | `UC02` Reservar obra |
| 003, `[3.3]` | `UC10` Retirar exemplar reservado |
| 003, `[3.4]` | `UC11` Expirar reserva |
| 003, `[4.1]` a `[4.4]` | `UC09` Renovar empréstimo |
| 003, `[5.1]` | `UC17` Cadastrar exemplar |
| 003, `[5.2]` | `UC23` Dar baixa em exemplar |
| 003, `[5.3]` | `UC04` Quitar multa |
| 003, `[5.4]` | `UC18` Consultar situação do aluno |
| 003, `[6.1]` a `[6.10]` | `UC16` Cancelar empréstimo, na mesma ordem |
| 003, `[7.1]` a `[7.6]` | `UC15` Ajustar valor diário da multa |
| 004, história 1 | `UC06` Avisar o aluno |
| 004, história 2 | `UC21` Consultar avisos enviados |
| 006, histórias 1 e 2 | `UC05` Abrir pedido de compra e `UC12` Enviar pedido ao fornecedor |
| 006, histórias 3 e 4 | `UC08` Receber exemplares |
| 006, história 5 | `UC06` Avisar o aluno |
| 006, histórias 6, 7 e 8 | `UC13` Cancelar pedido, `UC20` Consultar pedidos e `UC14` Encerrar pedido recebido em parte |
| 006, história 9 | `UC17` Cadastrar exemplar |
| 007, história 1 | `UC22` Consultar histórico de alterações |

A spec 001, do login e da saúde do serviço, é da base do sistema e não tem caso de uso no CASE.
