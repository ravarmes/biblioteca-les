# ADR-0010: Papéis e permissões (Bibliotecária e Aluno)

- **Status**: Aceita
- **Data**: 2026-11-10

## Contexto e problema

As operações da biblioteca dividem responsabilidades claras entre quem opera o balcão/gestão do sistema e quem utiliza os serviços como usuário final.

## Decisão

Definir dois papéis explícitos no `Principal` da aplicação:

1. **`bibliotecaria` (Bibliotecária)**: cataloga obras (`Obra`), cadastra e dá baixa em exemplares (`Exemplar`), executa empréstimo (`emprestarExemplar`), devolução (`devolverExemplar`), cancelamento de empréstimo registrado por engano (`cancelarEmprestimo`), retirada de reserva (`retirarExemplarReservado`), expiração de reserva (`expirarReserva`), renovação no balcão (`renovarEmprestimo`), quitação de multa (`quitarMulta`), altera tabela de multa (`atualizarTabelaDeMulta`), consulta qualquer aluno e lê a trilha completa de auditoria (`auditoria.eventos`).
2. **`aluno` (Aluno)**: busca e consulta obras no catálogo, visualiza seus próprios empréstimos/multas/reservas/avisos (`ownership check: alunoId === principal.alunoId`), realiza auto-reserva (`reservarObra`) e auto-renovação de seu próprio empréstimo quando habilitado.

A verificação de políticas fica centralizada numa interface `Authorizer` no núcleo transversal, executada pelo `Mediator` antes de qualquer preparo ou escrita. Tentativas negadas geram registro `authz.denied` em `auditoria.eventos` e retornam `403 forbidden`.

## Consequências

- Positivas: política uniforme e auditável sem `if (role)` espalhados pelos repositórios.
- Negativas: cada novo caso de uso precisa declarar explicitamente seu requisito em `authorize`.
