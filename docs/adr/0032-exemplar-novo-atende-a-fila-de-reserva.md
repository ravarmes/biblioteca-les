# ADR-0032: Todo exemplar novo atende a fila de reserva e já nasce `reservado`

- **Status**: Aceita (junto com a [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md), já implementada)
- **Data**: 2026-12-21

## Contexto e problema

O domínio aprovado para a Aquisição diz: se a obra tem fila de reserva, o exemplar novo vai para o primeiro da fila e o aluno é avisado, como na devolução. O autor estendeu a regra a **todo exemplar novo**: o que chega de um pedido de compra e também o que a bibliotecária cadastra à mão (uma doação, por exemplo).

Na Circulação de hoje, o exemplar entra por um só caminho: `Exemplar.registrar` (fatia `cadastrar-exemplar`, spec 003 `[5.1]`), sempre em `disponivel`. A reserva só é atendida na devolução (`emprestado -> reservado`) e na expiração da reserva (`reservado -> reservado`). A transição `disponivel -> reservado` é proibida de propósito (casos de borda da spec 003): sem ela, um exemplar disponível não pode ser tirado da estante por uma reserva, e a reserva só existe quando não há exemplar disponível (`/problems/exemplar-disponivel-para-emprestimo`).

Os dois caminhos de entrada, o registro do exemplar recebido (ADR-0031) e o cadastro manual, precisam então decidir em que estado o `Exemplar` começa quando há fila.

## Opções consideradas

1. Registrar `disponivel` e, na mesma transação, passar para `reservado`. Exige liberar `disponivel -> reservado` no agregado, e a transição passaria a valer para qualquer caso de uso.
2. Registrar `disponivel` e deixar a bibliotecária emprestar ao primeiro da fila. Contraria o domínio aprovado (o aluno não é avisado) e deixa o exemplar livre para quem chegar primeiro ao balcão.
3. Criar uma entrada nova na máquina de estados, `[*] -> reservado`, por uma fábrica própria do agregado, usada sempre que o exemplar novo atende uma reserva.

## Decisão

Adotar a opção **3**, nos dois caminhos de entrada.

1. O agregado `Exemplar` ganha a fábrica `Exemplar.registrarReservado({ obraId, codigoDeBarras }, nowIso)`, que cria o exemplar direto em `reservado`. `Exemplar.registrar` continua criando em `disponivel`, e `disponivel -> reservado` continua proibida.
2. As fatias `circulacao.registrar-exemplares-recebidos` (ADR-0031) e `circulacao.cadastrar-exemplar` usam a mesma regra, num ajudante comum em `fatias/compartilhado.ts`, para cada exemplar novo e na mesma transação:
   - lê a reserva `aguardando` mais antiga da obra (`buscarProximaReservaDaFila`), uma só vez: é ela que decide o estado inicial e é ela que será promovida;
   - havendo: registra com `Exemplar.registrarReservado`, entrega o exemplar a essa reserva (FIFO) com `promoverReserva`, da mesma família do `promoverReservaMaisAntiga` da devolução e da expiração da reserva; a gravação usa a versão lida, então uma mudança paralela da reserva vira `version-conflict` (`409`) e a transação desfaz tudo (`Reserva.atribuirExemplar`: `pronta`, `exemplarAtribuidoId`, `expiraEm` = agora + 3 dias) e agenda `ExemplarNovoReservado` v1 no `afterCommit`;
   - não havendo: registra com `Exemplar.registrar` (`disponivel`), como hoje.
3. Um exemplar atende no máximo uma reserva, e uma reserva recebe no máximo um exemplar. No recebimento com vários exemplares, a ordem é a do evento: os que sobram nascem `disponivel`, e as reservas a mais continuam `aguardando`.
4. Daí em diante o exemplar segue a máquina de sempre: retirada pelo aluno (`reservado -> emprestado`) ou expiração da reserva vencida, que passa o exemplar ao próximo da fila ou o libera (`reservado -> reservado` ou `reservado -> disponivel`).

Diagrama do `Exemplar` com a entrada nova (já refletido no `docs/dominio.md` §6):

```mermaid
stateDiagram-v2
  [*] --> disponivel : registrar exemplar novo [sem fila de reserva]
  [*] --> reservado : registrar exemplar novo [há fila de reserva]
  disponivel --> emprestado : emprestar
  emprestado --> disponivel : devolver [sem fila de reserva]
  emprestado --> reservado : devolver [há fila de reserva]
  reservado --> emprestado : retirar [aluno da reserva em até 3 dias]
  reservado --> disponivel : expirar reserva [expirou e não há próximo]
  reservado --> reservado : expirar reserva [passa para o próximo da fila]
  disponivel --> baixado : dar baixa do exemplar
```

## Consequências

- Positivas: a regra "o exemplar novo vai para o primeiro da fila" mora no agregado e numa só regra da Circulação, onde já mora a fila, e vale igual para o exemplar comprado e para o doado; a proibição de `disponivel -> reservado` continua inteira; a janela de 3 dias, a retirada e a expiração da reserva funcionam sem mudança.
- Negativas: a máquina de estados do `Exemplar` ganha uma segunda entrada, que precisa aparecer no `docs/dominio.md` e no quadro 07 da arquitetura.
- Negativas: muda um critério já implementado, o `[5.1]` da spec 003 (cadastro manual sempre `disponivel`). A spec 006 é dona do comportamento novo (`[9.1]`, `[9.2]`), a spec 003 ganha só uma nota no critério, e os testes do `cadastrar-exemplar` que fixam `disponivel` mudam junto.
