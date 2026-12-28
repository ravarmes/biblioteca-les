# O projeto da biblioteca no VargasCode CASE

As atividades 01 a 05 do [processo de desenvolvimento](https://cursos.vargascode.com.br/cursos/curso-les/processo/) são feitas
no [VargasCode CASE](https://case.vargascode.com.br/). Aqui está o projeto da biblioteca como ele fica ao fim de cada uma, para
você abrir na ferramenta e comparar com o seu, e o que a ferramenta exporta dele.

| Atividade | O projeto até ali | O que a ferramenta exporta |
|---|---|---|
| 01 · Levantar Requisitos | [`BIB-Projeto-atividade-01.json`](BIB-Projeto-atividade-01.json) | [Documento de Requisitos em PDF](../requisitos/BIB-DocumentoDeRequisitos.pdf) e [em HTML](https://ravarmes.github.io/biblioteca-les/requisitos/BIB-DocumentoDeRequisitos.html) |
| 02 · Modelar o Domínio | [`BIB-Projeto-atividade-02.json`](BIB-Projeto-atividade-02.json) | [Modelo Conceitual](../requisitos/BIB-ModeloConceitual.png) |
| 03 · Elaborar Cronograma do Projeto | [`BIB-Projeto-atividade-03.json`](BIB-Projeto-atividade-03.json) | [Cronograma](../analise/BIB-Cronograma.pdf) |
| 04 · Elaborar Casos de Uso | [`BIB-Projeto-atividade-04.json`](BIB-Projeto-atividade-04.json) | [Descrição dos Casos de Uso](../analise/BIB-DescricaoDosCasosDeUso.pdf) e [Diagrama de Casos de Uso](../analise/BIB-DiagramaDeCasosDeUso.png) |
| 05 · Elaborar Diagrama de Classes | [`BIB-Projeto.json`](BIB-Projeto.json), o projeto completo | [Diagrama de Classes](../analise/BIB-DiagramaDeClasses.png), que vai com a [classificação das classes](../analise/BIB-ClassificacaoDasClasses.md), escrita à parte |

## Como abrir um dos arquivos

1. Baixe o JSON: abra o arquivo no GitHub e clique em **Download raw file**.
2. Abra o [VargasCode CASE](https://case.vargascode.com.br/) e clique em **Importar**.
3. Escolha o arquivo. Ele entra como um projeto novo, sem mexer nos que você já tem.

## O que muda em relação aos vídeos

Os vídeos das atividades param numa versão reduzida: um caso de uso escrito por inteiro, um dicionário de campos, um
requisito não funcional. Aqui o projeto está completo. O que aparece nos vídeos continua com o mesmo nome e o mesmo número:
o `RF13` é Emprestar exemplar, e o `UC01` tem os mesmos cinco passos.

O cronograma é um exemplo: as pessoas, as horas e os valores são inventados, e a ferramenta conta os dias de segunda a sexta,
sem descontar os feriados.

A ordem das fatias é a do risco. O contexto principal começa pela fatia mais complexa, emprestar exemplar, e nenhuma fatia dele
espera um cadastro: até a tela de catalogar obra ficar pronta, bastam alguns registros de teste no banco. Só os contratos precisam
vir antes. Com eles prontos, a Carla cuida dos contextos de suporte enquanto o Bruno faz a Circulação.

## De um número a outro

O [`docs/dominio.md`](../dominio.md) resume os requisitos em seis, de `RF-01` a `RF-06`. O Documento de Requisitos detalha os
mesmos em 33, de `RF01` a `RF33`. As regras, de `RN-01` a `RN-14`, têm o mesmo número nos dois.

| Em `dominio.md` | No Documento de Requisitos |
|---|---|
| `RF-01`, o balcão | `RF01`, `RF02`, `RF09` a `RF15`, `RF17` a `RF19` |
| `RF-02`, a situação do aluno | `RF03`, `RF04`, `RF20` |
| `RF-03`, a reserva | `RF08`, `RF16`, `RF17` |
| `RF-04`, o aviso | `RF29`, `RF30` |
| `RF-05`, o catálogo, a multa e o histórico | `RF05` a `RF07`, `RF21`, `RF22`, `RF31`, `RF33` |
| `RF-06`, a compra | `RF23` a `RF28`, `RF32` |

Os critérios de aceite também mudam de número no caminho. No documento de casos de uso, o primeiro número é o do caso de uso:
`[3.2]` é o segundo critério do `UC03`. Em cada `specs/*/spec.md`, a contagem recomeça, e o primeiro número é o da história
dentro daquela spec.
