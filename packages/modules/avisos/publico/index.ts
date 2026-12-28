// Fachada pública do módulo Avisos: porta de saída chamada pós-commit pela Circulação (ADR-0018, ADR-0024, ADR-0031).
import type { AvisoDto, ExemplarDevolvidoEventV1, ExemplarNovoReservadoEventV1 } from "@biblioteca/contract";
import type { Mediator } from "@biblioteca/core";
import type { EnvioDeEmailPort, MensagemDeEmail } from "../dominio/aviso-ports.ts";
import { criarEnviarAvisoDeExemplarNovoHandler } from "../fatias/enviar-aviso-de-exemplar-novo/handler.ts";
import { criarEnviarAvisoHandler } from "../fatias/enviar-aviso/handler.ts";
import { type AvisoRepositoryFactory, kyselyAvisoRepository } from "../infraestrutura/aviso-adapters.ts";

export type { EnvioDeEmailPort, MensagemDeEmail };

export interface AvisosFacade {
  /** Exemplar devolvido (ou liberado por cancelamento de empréstimo ou expiração de reserva) que atendeu a reserva; `null` se não havia reserva. */
  tratarExemplarDevolvido(evento: ExemplarDevolvidoEventV1): Promise<AvisoDto | null>;
  /** Exemplar novo, recebido ou cadastrado, que atendeu a reserva; mesma chave `res-<reservaId>` da devolução. */
  tratarExemplarNovoReservado(evento: ExemplarNovoReservadoEventV1): Promise<AvisoDto>;
}

export function criarAvisosFacadeEmProcesso(
  mediator: Mediator,
  envioDeEmail: EnvioDeEmailPort,
  repositoryFor: AvisoRepositoryFactory = kyselyAvisoRepository,
): AvisosFacade {
  const enviarAviso = criarEnviarAvisoHandler(envioDeEmail, repositoryFor);
  const enviarAvisoDeExemplarNovo = criarEnviarAvisoDeExemplarNovoHandler(envioDeEmail, repositoryFor);
  return {
    tratarExemplarDevolvido: (evento) => mediator.send(enviarAviso, evento),
    tratarExemplarNovoReservado: (evento) => mediator.send(enviarAvisoDeExemplarNovo, evento),
  };
}
