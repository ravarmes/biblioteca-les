// Porta do repositório de obras (Clean Architecture: o domínio define a interface sem acoplamento a SQL).
import type { ModuleScope, PageResult } from "@biblioteca/core";
import type { ObraProps } from "./obra.ts";

export const ACERVO_SCOPE: ModuleScope = { role: "mod_acervo", searchPath: "acervo" };

export interface FiltroDeObras {
  readonly q?: string;
  readonly assunto?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ObraRepository {
  inserir(obra: ObraProps): Promise<ObraProps>;
  atualizarComVersao(obra: ObraProps, versaoEsperada: number): Promise<ObraProps>;
  buscarPorId(obraId: string): Promise<ObraProps | null>;
  buscarPorIds(obraIds: readonly string[]): Promise<ObraProps[]>;
  buscar(filter: FiltroDeObras): Promise<PageResult<ObraProps>>;
}
