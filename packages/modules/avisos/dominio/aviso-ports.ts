import type { AvisoDto } from "@biblioteca/contract";
import type { ModuleScope, PageResult } from "@biblioteca/core";

export const AVISOS_SCOPE: ModuleScope = { role: "mod_avisos", searchPath: "avisos" };

export interface MensagemDeEmail {
  readonly para: string;
  readonly assunto: string;
  readonly corpo: string;
  readonly chaveDeIdempotencia: string;
}

export interface EnvioDeEmailPort {
  enviar(mensagem: MensagemDeEmail): Promise<void>;
}

export interface FiltroDeAvisos {
  readonly matriculaAluno?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AvisoRepository {
  inserirSeAusente(aviso: AvisoDto): Promise<{ readonly inserido: boolean; readonly registro: AvisoDto }>;
  listar(filter: FiltroDeAvisos): Promise<PageResult<AvisoDto>>;
}
