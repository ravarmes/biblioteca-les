# ADR-0025: Objetos de valor, agregados e máquina de estados no domínio

- **Status**: Aceita
- **Data**: 2026-11-10

## Contexto e problema

Validar ISBN, código de barras, dinheiro ou limite de empréstimos em controllers/handlers repete regras e permite estados inválidos caso surja um novo ponto de entrada.

## Decisão

- Modelar conceitos com regras próprias como **Objetos de Valor (Value Objects)** imutáveis validados na construção (`Isbn`, `CodigoDeBarras`, `Dinheiro`, `Email`, `Matricula`, `TituloDaObra`).
- Concentrar invariantes em **Raízes de Agregado** com identidade própria e controle otimista (`Obra`, `Exemplar`, `Aluno` contendo `Emprestimo[]` e `Multa[]`, `Reserva`, `TabelaDeMulta`).
- Encapsular regras multi-fatos ou dependentes de portas puras em **Serviços de Domínio** sem I/O (`calcularDataPrevista`, `calcularMultaPorAtraso`). O terceiro serviço previsto aqui, `podeTomarEmprestado`, virou método da raiz: `Aluno.tomarEmprestado`.
- Implementar a máquina de estados do `Exemplar` (`disponivel`, `emprestado`, `reservado`, `baixado`) diretamente em métodos do agregado (`emprestar`, `devolver`, `retirarDaReserva`, `liberarReserva`, `darBaixa`), recusando transições proibidas com erros tipados.

## Consequências

- Positivas: testes de domínio rodam em milissegundos sem banco nem HTTP e atingem cobertura e taxa de mutação altíssimas.
- Negativas: exige mapeamento explícito entre registros de banco (`*Record`) e agregados na infraestrutura/handlers.
