# ADR-0024: Eventos de domínio (`ExemplarDevolvido` v1) e avisos idempotentes

- **Status**: Aceita (RN-08)
- **Data**: 2026-11-10

## Contexto e problema

Ao devolver um exemplar de obra com reserva ativa (RF-04, RN-08):
- Devolver o exemplar e apurar eventual multa precisam ocorrer na mesma transação da Circulação.
- Enviar o e-mail em `Avisos` dentro da mesma transação acoplaria latência externa de SMTP ao balcão e violaria a fronteira de schema/role entre módulos.

## Decisão

1. O domínio de Circulação emite o evento contratual **`ExemplarDevolvido` (v1)** com o contrato publicado `{ versaoEvento: 1, exemplarId, obraId, tituloObra, dataDevolucao, reserva: { reservaId, alunoId, emailAluno, nomeAluno, expiraEm } | null }`.
2. A fatia `devolverExemplar` agenda via `ctx.afterCommit(...)` a entrega do evento para a porta pública de `avisos` (`AvisosFacade.tratarExemplarDevolvido(evento)`), rodando **após o COMMIT** e na transação própria da role `mod_avisos`.
3. `Avisos` deriva uma chave determinística **`chaveDeIdempotencia = "res-" + reservaId`** e grava primeiro em `avisos.envios (chave_de_idempotencia UNIQUE)`; se a chave já existir, ignora com segurança o reenvio e não dispara segundo e-mail.

## Consequências

- Positivas: falha momentânea no envio de aviso nunca cancela uma devolução no balcão; reenvios ou retentativas nunca duplicam e-mails para o aluno.
- Negativas: falhas no `afterCommit` ficam registradas no log e podem ser reprocessadas pela chave idempotente (com fila/outbox persistente se o sistema escalar além do exemplo).
