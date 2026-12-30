# Classes: Sistema da Biblioteca Universitária

<!-- Gerado pelo comando npm run specs, a partir de docs/case/BIB-Projeto.json.
     Não edite: mude no VargasCode CASE, salve o Backup JSON por cima do anterior e rode o comando de novo. -->

## Circulação

| Classe | Categoria | Agregado |
|---|---|---|
| `Reserva` | aggregate root | `Reserva` |
| `Aluno` | aggregate root | `Aluno` |
| `Emprestimo` | entity | `Aluno` |
| `Cancelamento` | value object | `Aluno` |
| `Multa` | entity | `Aluno` |
| `Matricula` | value object | `Aluno` |
| `Email` | value object | `Aluno` |
| `Exemplar` | aggregate root | `Exemplar` |
| `CodigoDeBarras` | value object | `Exemplar` |
| `TabelaDeMulta` | aggregate root | `TabelaDeMulta` |
| `Dinheiro` | value object | — |

Objeto de valor sem agregado, como `Dinheiro`, serve a mais de um.

```mermaid
classDiagram
  direction LR
  class Reserva {
    <<aggregate root>>
    -id: String
    -alunoId: String
    -obraId: String
    -exemplarAtribuidoId: String
    -situacao: String
    -expiraEm: Date
    +atribuirExemplar(exemplarId: String) void
    +concluir() void
    +expirar() void
    +cancelar() void
  }
  class Aluno {
    <<aggregate root>>
    -id: String
    -matricula: Matricula
    -nome: String
    -email: Email
    +tomarEmprestado(exemplarId: String) void
    +garantirQuePodeRenovar() void
    +garantirQuePodeReservar() void
    +totalDeMultasPendentes() Dinheiro
  }
  class Emprestimo {
    <<entity>>
    -id: String
    -exemplarId: String
    -dataEmprestimo: Date
    -dataPrevista: Date
    -dataDevolucao: Date
    -quantidadeRenovacoes: int
    -situacao: String
    +renovar(novaDataPrevista: Date) void
    +encerrar(dataDevolucao: Date) void
    +cancelar(motivo: String) Cancelamento
  }
  class Cancelamento {
    <<value object>>
    -motivo: String
    -canceladoPor: String
    -canceladoEm: Date
  }
  class Multa {
    <<entity>>
    -id: String
    -diasDeAtraso: int
    -valorDiario: Dinheiro
    -valor: Dinheiro
    -situacao: String
    +quitar() void
  }
  class Matricula {
    <<value object>>
    -valor: String
  }
  class Email {
    <<value object>>
    -valor: String
  }
  class Exemplar {
    <<aggregate root>>
    -id: String
    -obraId: String
    -codigoDeBarras: CodigoDeBarras
    -situacao: String
    +emprestar() void
    +devolver(haFila: boolean) void
    +retirarDaReserva() void
    +liberarReserva(haFila: boolean) void
    +darBaixa() void
  }
  class CodigoDeBarras {
    <<value object>>
    -valor: String
  }
  class TabelaDeMulta {
    <<aggregate root>>
    -id: String
    -valorDiario: Dinheiro
    -atualizadoEm: Date
    +atualizarValorDiario(novo: Dinheiro) void
  }
  class Dinheiro {
    <<value object>>
    -centavos: int
    +somar(outro: Dinheiro) Dinheiro
    +multiplicarPor(fator: int) Dinheiro
    +formatar() String
  }
  Aluno "1" --> "*" Emprestimo
  Aluno "1" --> "*" Multa
  Emprestimo "1" --> "0..1" Multa
  Emprestimo "1" --> "0..1" Cancelamento
  Emprestimo "*" ..> "1" Exemplar
  Reserva "*" ..> "1" Aluno
  Reserva "*" ..> "0..1" Exemplar
```

Identificadores de outro agregado deste contexto, com a seta tracejada no diagrama e chave estrangeira no banco:

- `Emprestimo.exemplarId` guarda o `id` de `Exemplar`
- `Reserva.alunoId` guarda o `id` de `Aluno`
- `Reserva.exemplarAtribuidoId` guarda o `id` de `Exemplar`

Identificadores de outro contexto, sem linha no diagrama e sem chave estrangeira no banco:

- `Reserva.obraId` guarda o `id` de `Obra` (Acervo)
- `Exemplar.obraId` guarda o `id` de `Obra` (Acervo)

## Acervo

| Classe | Categoria | Agregado |
|---|---|---|
| `Obra` | aggregate root | `Obra` |
| `TituloDaObra` | value object | `Obra` |
| `Isbn` | value object | `Obra` |

```mermaid
classDiagram
  direction LR
  class Obra {
    <<aggregate root>>
    -id: String
    -titulo: TituloDaObra
    -autores: String[]
    -assunto: String
    -isbn: Isbn
    +atualizar() void
  }
  class TituloDaObra {
    <<value object>>
    -valor: String
  }
  class Isbn {
    <<value object>>
    -valor: String
  }
```

## Aquisição

| Classe | Categoria | Agregado |
|---|---|---|
| `Pedido` | aggregate root | `Pedido` |
| `ItemDoPedido` | entity | `Pedido` |
| `Recebimento` | entity | `Pedido` |
| `Dinheiro` | value object | `Pedido` |
| `CodigoDeBarras` | value object | `Pedido` |

```mermaid
classDiagram
  direction LR
  class Pedido {
    <<aggregate root>>
    -id: String
    -nomeFornecedor: String
    -situacao: String
    -enviadoEm: Date
    -canceladoEm: Date
    -encerradoEm: Date
    +enviar() void
    +receber(codigos: CodigoDeBarras[]) void
    +cancelar() void
    +encerrar() void
    +total() Dinheiro
  }
  class ItemDoPedido {
    <<entity>>
    -id: String
    -obraId: String
    -quantidade: int
    -precoUnitario: Dinheiro
    -quantidadeRecebida: int
    +saldo() int
    +total() Dinheiro
  }
  class Recebimento {
    <<entity>>
    -id: String
    -recebidoEm: Date
    -codigosDeBarras: CodigoDeBarras[]
  }
  class Dinheiro {
    <<value object>>
    -centavos: int
    +somar(outro: Dinheiro) Dinheiro
    +multiplicarPor(fator: int) Dinheiro
  }
  class CodigoDeBarras {
    <<value object>>
    -valor: String
  }
  Pedido "1" --> "1..*" ItemDoPedido
  Pedido "1" --> "*" Recebimento
```

Identificadores de outro contexto, sem linha no diagrama e sem chave estrangeira no banco:

- `ItemDoPedido.obraId` guarda o `id` de `Obra` (Acervo)

## Avisos

| Classe | Categoria | Agregado |
|---|---|---|
| `Aviso` | aggregate root | `Aviso` |

```mermaid
classDiagram
  direction LR
  class Aviso {
    <<aggregate root>>
    -id: String
    -reservaId: String
    -alunoId: String
    -obraId: String
    -tituloObra: String
    -matriculaAluno: String
    -emailDestinatario: String
    -assunto: String
    -corpo: String
    -situacao: String
    +enviar() void
  }
```

Identificadores de outro contexto, sem linha no diagrama e sem chave estrangeira no banco:

- `Aviso.reservaId` guarda o `id` de `Reserva` (Circulação)
- `Aviso.alunoId` guarda o `id` de `Aluno` (Circulação)
- `Aviso.obraId` guarda o `id` de `Obra` (Acervo)

Sem classe no diagrama: Auditoria.
