import type { ModuleScope } from "@biblioteca/core";
import type { FineRateProps } from "./tabela-de-multa.ts";

export const CONFIG_SCOPE: ModuleScope = { role: "mod_config", searchPath: "config" };

export interface FineRateRepository {
  getCurrent(): Promise<FineRateProps>;
  updateWithVersion(next: FineRateProps, expectedVersion: number): Promise<FineRateProps>;
}
