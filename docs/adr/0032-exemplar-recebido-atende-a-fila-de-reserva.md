# ADR-0032: Exemplar recebido atende a fila de reserva e já nasce `reserved`

- **Status**: Proposta (aguarda aprovação do autor junto com a [spec 006](../../specs/006-aquisicao-de-exemplares/spec.md))
- **Data**: 2026-12-21

## Contexto e problema

O domínio aprovado para a Aquisição diz: se a obra tem fila de reserva, o exemplar novo vai para o primeiro da fila e o aluno é avisado, como na devolução.

Na Circulação de hoje, o exemplar entra por um só caminho: `Copy.register` (fatia `register-copy`, spec 003 `[5.1]`), sempre em `available`. A reserva só é atendida na devolução (`on-loan -> reserved`) e na baixa de reserva vencida (`reserved -> reserved`). A transição `available -> reserved` é proibida de propósito (casos de borda da spec 003): sem ela, um exemplar disponível não pode ser tirado da estante por uma reserva, e a reserva só existe quando não há exemplar disponível (`/problems/copy-available-use-loan`).

O registro do exemplar recebido (ADR-0031) precisa então decidir em que estado o `Copy` começa quando há fila.

## Opções consideradas

1. Registrar `available` e, na mesma transação, passar para `reserved`. Exige liberar `available -> reserved` no agregado, e a transição passaria a valer para qualquer caso de uso, não só para o recebimento.
2. Registrar `available` e deixar a bibliotecária emprestar ao primeiro da fila. Contraria o domínio aprovado (o aluno não é avisado) e deixa o exemplar livre para quem chegar primeiro ao balcão.
3. Criar uma entrada nova na máquina de estados, `[*] -> reserved`, por uma fábrica própria do agregado, usada só quando o exemplar registrado atende uma reserva.

## Decisão

Adotar a opção **3**.

1. O agregado `Copy` ganha a fábrica `Copy.registerReserved({ workId, barcode }, nowIso)`, que cria o exemplar direto em `reserved`. `Copy.register` continua criando em `available`, e `available -> reserved` continua proibida.
2. O caso de uso `circulation.register-received-copies` (ADR-0031), para cada exemplar novo, na ordem do evento e na mesma transação:
   - procura a reserva `waiting` mais antiga da obra (`findNextWaitingHoldFifo`, a mesma consulta da devolução);
   - havendo: registra com `Copy.registerReserved`, promove o `Hold` com `Hold.assignCopy` (`ready`, `assignedCopyId`, `expiresAt` = agora + 3 dias) e agenda `NewCopyReserved` v1 no `afterCommit`;
   - não havendo: registra com `Copy.register` (`available`).
3. Um exemplar atende no máximo uma reserva, e uma reserva recebe no máximo um exemplar. Com mais exemplares que reservas, os que sobram nascem `available`; com mais reservas que exemplares, as mais novas continuam `waiting`.
4. Daí em diante o exemplar segue a máquina de sempre: retirada pelo aluno (`reserved -> on-loan`) ou baixa da reserva vencida, que passa o exemplar ao próximo da fila ou o libera (`reserved -> reserved` ou `reserved -> available`).

Diagrama do `Copy` com a entrada nova (a atualização do `docs/dominio.md` §6 fica para a implementação):

```mermaid
stateDiagram-v2
  [*] --> available : registrar exemplar [sem fila de reserva]
  [*] --> reserved : registrar exemplar recebido [há fila de reserva]
  available --> on_loan : emprestar
  on_loan --> available : devolver [sem fila de reserva]
  on_loan --> reserved : devolver [há fila de reserva]
  reserved --> on_loan : retirar [aluno da reserva em até 3 dias]
  reserved --> available : dar baixa na reserva [expirou e não há próximo]
  reserved --> reserved : expirar reserva [passa para o próximo da fila]
  available --> retired : dar baixa física
```

## Consequências

- Positivas: a regra "o exemplar novo vai para o primeiro da fila" mora no agregado e no caso de uso da Circulação, onde já mora a fila; a proibição de `available -> reserved` continua inteira; a janela de 3 dias, a retirada e a baixa de reserva funcionam sem mudança para o exemplar comprado.
- Negativas: a máquina de estados do `Copy` ganha uma segunda entrada, que precisa aparecer no `docs/dominio.md` e no quadro 07 da arquitetura.
- Negativas: o `register-copy` manual continua criando `available` mesmo com fila esperando, então os dois caminhos de entrada tratam a fila de jeitos diferentes. Alinhar os dois ficou como questão em aberto da spec 006, para não mudar sem pedido um critério já implementado da spec 003.
