import type { ModuleScope } from "@biblioteca/core";
import type { TabelaDeMultaProps } from "./tabela-de-multa.ts";

export const CONFIGURACAO_SCOPE: ModuleScope = { role: "mod_configuracao", searchPath: "configuracao" };

export interface TabelaDeMultaRepository {
  obterAtual(): Promise<TabelaDeMultaProps>;
  atualizarComVersao(proximo: TabelaDeMultaProps, versaoEsperada: number): Promise<TabelaDeMultaProps>;
}
