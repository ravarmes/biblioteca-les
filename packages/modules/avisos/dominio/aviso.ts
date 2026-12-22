// Domínio de Avisos por E-mail (ADR-0008, ADR-0024, spec 004; aviso de exemplar novo: ADR-0031, spec 006).
import type { AvisoDto, ExemplarDevolvidoEventV1, ExemplarNovoReservadoEventV1 } from "@biblioteca/contract";
import { newUuidV7 } from "@biblioteca/core";

type ReservaAtendida = ExemplarNovoReservadoEventV1["reservaAtendida"];

/** Um aviso por reserva: a devolução e o exemplar novo usam a mesma chave, e a reserva recebe no máximo um e-mail. */
export function formatarChaveDeIdempotenciaDaReserva(reservaId: string): string {
  return `res-${reservaId}`;
}

export function montarAvisoDeReservaPronta(evento: ExemplarDevolvidoEventV1, nowIso: string = new Date().toISOString()): AvisoDto | null {
  if (!evento.reservaAtendida) return null;

  const reserva = evento.reservaAtendida;
  const assunto = `Exemplar reservado disponível: ${evento.tituloObra}`;
  const corpo =
    `Olá, estudante (${reserva.matriculaAluno}). Um exemplar da obra "${evento.tituloObra}" ` +
    `(código ${evento.codigoDeBarras}) foi devolvido e está reservado para retirada no balcão até ${reserva.expiraEm}.`;

  return montarAvisoDaReserva(evento, reserva, { assunto, corpo }, nowIso);
}

/** O exemplar acabou de chegar à biblioteca (compra ou cadastro): o texto diz que é novo, nunca que foi devolvido. */
export function montarAvisoDeExemplarNovoReservado(
  evento: ExemplarNovoReservadoEventV1,
  nowIso: string = new Date().toISOString(),
): AvisoDto {
  const reserva = evento.reservaAtendida;
  const assunto = `Exemplar novo reservado para você: ${evento.tituloObra}`;
  const corpo =
    `Olá, estudante (${reserva.matriculaAluno}). Chegou à biblioteca um exemplar novo da obra "${evento.tituloObra}" ` +
    `(código ${evento.codigoDeBarras}), e ele está reservado para retirada no balcão até ${reserva.expiraEm}.`;

  return montarAvisoDaReserva(evento, reserva, { assunto, corpo }, nowIso);
}

function montarAvisoDaReserva(
  evento: { readonly eventoId: string; readonly obraId: string; readonly tituloObra: string },
  reserva: ReservaAtendida,
  texto: { readonly assunto: string; readonly corpo: string },
  nowIso: string,
): AvisoDto {
  return {
    id: newUuidV7(),
    eventoId: evento.eventoId,
    reservaId: reserva.reservaId,
    obraId: evento.obraId,
    tituloObra: evento.tituloObra,
    alunoId: reserva.alunoId,
    matriculaAluno: reserva.matriculaAluno,
    emailDestinatario: reserva.emailDestinatario,
    chaveDeIdempotencia: formatarChaveDeIdempotenciaDaReserva(reserva.reservaId),
    assunto: texto.assunto,
    corpo: texto.corpo,
    situacao: "enviado",
    criadoEm: nowIso,
  };
}
