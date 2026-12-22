import { type AnyDatabase, runInUnitOfWork } from "@biblioteca/core";
import { CONFIG_SCOPE } from "../dominio/tabela-de-multa-repository.ts";
import { createUpdateFineRateHandler } from "../fatias/atualizar-tabela-de-multa/handler.ts";
import { createGetFineRateHandler } from "../fatias/consultar-tabela-de-multa/handler.ts";
import { kyselyFineRateRepository } from "../infraestrutura/tabela-de-multa-repository.ts";

export interface FineRateFacade {
  currentDailyRateCents(): Promise<number>;
}

export function createInProcessFineRateFacade(db: AnyDatabase): FineRateFacade {
  return {
    async currentDailyRateCents(): Promise<number> {
      const current = await runInUnitOfWork(
        db,
        CONFIG_SCOPE,
        (trx) => kyselyFineRateRepository(trx).getCurrent(),
        { readOnly: true },
      );
      return current.dailyRateCents;
    },
  };
}

export function createInProcessConfigHandlers() {
  return {
    getFineRate: createGetFineRateHandler(),
    updateFineRate: createUpdateFineRateHandler(),
  };
}
