# ADR-0032: Todo exemplar novo atende a fila de reserva e já nasce `reserved`

- **Status**: Aceita (junto com a [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md), já implementada)
- **Data**: 2026-12-21

## Contexto e problema

O domínio aprovado para a Aquisição diz: se a obra tem fila de reserva, o exemplar novo vai para o primeiro da fila e o aluno é avisado, como na devolução. O autor estendeu a regra a **todo exemplar novo**: o que chega de um pedido de compra e também o que a bibliotecária cadastra à mão (uma doação, por exemplo).

Na Circulação de hoje, o exemplar entra por um só caminho: `Copy.register` (fatia `register-copy`, spec 003 `[5.1]`), sempre em `available`. A reserva só é atendida na devolução (`on-loan -> reserved`) e na expiração da reserva (`reserved -> reserved`). A transição `available -> reserved` é proibida de propósito (casos de borda da spec 003): sem ela, um exemplar disponível não pode ser tirado da estante por uma reserva, e a reserva só existe quando não há exemplar disponível (`/problems/copy-available-use-loan`).

Os dois caminhos de entrada, o registro do exemplar recebido (ADR-0031) e o cadastro manual, precisam então decidir em que estado o `Copy` começa quando há fila.

## Opções consideradas

1. Registrar `available` e, na mesma transação, passar para `reserved`. Exige liberar `available -> reserved` no agregado, e a transição passaria a valer para qualquer caso de uso.
2. Registrar `available` e deixar a bibliotecária emprestar ao primeiro da fila. Contraria o domínio aprovado (o aluno não é avisado) e deixa o exemplar livre para quem chegar primeiro ao balcão.
3. Criar uma entrada nova na máquina de estados, `[*] -> reserved`, por uma fábrica própria do agregado, usada sempre que o exemplar novo atende uma reserva.

## Decisão

Adotar a opção **3**, nos dois caminhos de entrada.

1. O agregado `Copy` ganha a fábrica `Copy.registerReserved({ workId, barcode }, nowIso)`, que cria o exemplar direto em `reserved`. `Copy.register` continua criando em `available`, e `available -> reserved` continua proibida.
2. As fatias `circulation.register-received-copies` (ADR-0031) e `circulation.register-copy` usam a mesma regra, num ajudante comum em `slices/shared.ts`, para cada exemplar novo e na mesma transação:
   - lê a reserva `waiting` mais antiga da obra (`findNextWaitingHoldFifo`), uma só vez: é ela que decide o estado inicial e é ela que será promovida;
   - havendo: registra com `Copy.registerReserved`, entrega o exemplar a essa reserva (FIFO) com `promoteWaitingHold`, da mesma família do `promoteOldestWaitingHold` da devolução e da expiração da reserva; a gravação usa a versão lida, então uma mudança paralela da reserva vira `version-conflict` (`409`) e a transação desfaz tudo (`Hold.assignCopy`: `ready`, `assignedCopyId`, `expiresAt` = agora + 3 dias) e agenda `NewCopyReserved` v1 no `afterCommit`;
   - não havendo: registra com `Copy.register` (`available`), como hoje.
3. Um exemplar atende no máximo uma reserva, e uma reserva recebe no máximo um exemplar. No recebimento com vários exemplares, a ordem é a do evento: os que sobram nascem `available`, e as reservas a mais continuam `waiting`.
4. Daí em diante o exemplar segue a máquina de sempre: retirada pelo aluno (`reserved -> on-loan`) ou expiração da reserva vencida, que passa o exemplar ao próximo da fila ou o libera (`reserved -> reserved` ou `reserved -> available`).

Diagrama do `Copy` com a entrada nova (já refletido no `docs/dominio.md` §6):

```mermaid
stateDiagram-v2
  [*] --> available : registrar exemplar novo [sem fila de reserva]
  [*] --> reserved : registrar exemplar novo [há fila de reserva]
  available --> on_loan : emprestar
  on_loan --> available : devolver [sem fila de reserva]
  on_loan --> reserved : devolver [há fila de reserva]
  reserved --> on_loan : retirar [aluno da reserva em até 3 dias]
  reserved --> available : expirar reserva [expirou e não há próximo]
  reserved --> reserved : expirar reserva [passa para o próximo da fila]
  available --> retired : dar baixa do exemplar
```

## Consequências

- Positivas: a regra "o exemplar novo vai para o primeiro da fila" mora no agregado e numa só regra da Circulação, onde já mora a fila, e vale igual para o exemplar comprado e para o doado; a proibição de `available -> reserved` continua inteira; a janela de 3 dias, a retirada e a expiração da reserva funcionam sem mudança.
- Negativas: a máquina de estados do `Copy` ganha uma segunda entrada, que precisa aparecer no `docs/dominio.md` e no quadro 07 da arquitetura.
- Negativas: muda um critério já implementado, o `[5.1]` da spec 003 (cadastro manual sempre `available`). A spec 006 é dona do comportamento novo (`[9.1]`, `[9.2]`), a spec 003 ganha só uma nota no critério, e os testes do `register-copy` que fixam `available` mudam junto.
