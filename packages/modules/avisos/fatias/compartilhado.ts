// Passo comum às fatias de despacho de aviso (devolução e exemplar novo): grava uma vez por chave, envia e audita.
import type { AvisoDto } from "@biblioteca/contract";
import type { AuditEventInput } from "@biblioteca/core";
import type { AvisoRepository, EnvioDeEmailPort } from "../dominio/aviso-ports.ts";

/**
 * Grava o despacho com `ON CONFLICT (chave_de_idempotencia) DO NOTHING` (ADR-0024). Só quem grava envia o e-mail e
 * audita `aviso.enviado`; a repetição, venha do mesmo evento ou de outro com a mesma chave, volta `"ignorado"`.
 */
export async function enviarAvisoUmaVez(
  candidato: AvisoDto,
  deps: {
    readonly repository: AvisoRepository;
    readonly envioDeEmail: EnvioDeEmailPort;
    readonly emit: (event: AuditEventInput) => void;
  },
): Promise<AvisoDto> {
  const { inserido, registro } = await deps.repository.inserirSeAusente(candidato);
  if (!inserido) {
    return registro;
  }

  await deps.envioDeEmail.enviar({
    para: registro.emailDestinatario,
    assunto: registro.assunto,
    corpo: registro.corpo,
    chaveDeIdempotencia: registro.chaveDeIdempotencia,
  });

  deps.emit({
    action: "aviso.enviado",
    resourceType: "aviso",
    resourceId: registro.id,
    changes: {
      reservaId: registro.reservaId,
      chaveDeIdempotencia: registro.chaveDeIdempotencia,
      emailDestinatario: registro.emailDestinatario,
    },
  });

  return registro;
}
