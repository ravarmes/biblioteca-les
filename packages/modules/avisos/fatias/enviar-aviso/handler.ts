import { type AvisoDto, type ExemplarDevolvidoEventV1, ExemplarDevolvidoEventV1Schema } from "@biblioteca/contract";
import { parseInput, type UseCase } from "@biblioteca/core";
import { montarAvisoDeReservaPronta } from "../../dominio/aviso.ts";
import { AVISOS_SCOPE, type EnvioDeEmailPort } from "../../dominio/aviso-ports.ts";
import { type AvisoRepositoryFactory, kyselyAvisoRepository } from "../../infraestrutura/aviso-adapters.ts";
import { enviarAvisoUmaVez } from "../compartilhado.ts";

export function criarEnviarAvisoHandler(
  envioDeEmail: EnvioDeEmailPort,
  repositoryFor: AvisoRepositoryFactory = kyselyAvisoRepository,
): UseCase<ExemplarDevolvidoEventV1, AvisoDto | null> {
  return {
    name: "avisos.enviar-aviso",
    scope: AVISOS_SCOPE,
    handle: async ({ input, trx, emit }) => {
      const evento = parseInput(ExemplarDevolvidoEventV1Schema, input);
      const candidato = montarAvisoDeReservaPronta(evento);
      if (!candidato) return null;

      return enviarAvisoUmaVez(candidato, { repository: repositoryFor(trx), envioDeEmail, emit });
    },
  };
}
