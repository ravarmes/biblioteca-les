// Caso de uso avisos.enviar-aviso-de-exemplar-novo (spec 006 História 5, ADR-0031): um exemplar novo atendeu a reserva.
import { type AvisoDto, type ExemplarNovoReservadoEventV1, ExemplarNovoReservadoEventV1Schema } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { montarAvisoDeExemplarNovoReservado } from "../../dominio/aviso.ts";
import { AVISOS_SCOPE, type EnvioDeEmailPort } from "../../dominio/aviso-ports.ts";
import { type AvisoRepositoryFactory, kyselyAvisoRepository } from "../../infraestrutura/aviso-adapters.ts";
import { enviarAvisoUmaVez } from "../compartilhado.ts";

export function criarEnviarAvisoDeExemplarNovoHandler(
  envioDeEmail: EnvioDeEmailPort,
  repositoryFor: AvisoRepositoryFactory = kyselyAvisoRepository,
): UseCase<ExemplarNovoReservadoEventV1, AvisoDto> {
  return {
    name: "avisos.enviar-aviso-de-exemplar-novo",
    scope: AVISOS_SCOPE,
    handle: async ({ input, trx, emit }) => {
      const evento = parseInput(ExemplarNovoReservadoEventV1Schema, input);
      const candidato = montarAvisoDeExemplarNovoReservado(evento);
      return enviarAvisoUmaVez(candidato, { repository: repositoryFor(trx), envioDeEmail, emit });
    },
  };
}
