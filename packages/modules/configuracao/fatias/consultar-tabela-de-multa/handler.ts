import type { UseCase } from "@biblioteca/core";
import type { FineRateProps } from "../../dominio/tabela-de-multa.ts";
import { CONFIG_SCOPE } from "../../dominio/tabela-de-multa-repository.ts";
import { type FineRateRepositoryFactory, kyselyFineRateRepository } from "../../infraestrutura/tabela-de-multa-repository.ts";

export function createGetFineRateHandler(
  repositoryFor: FineRateRepositoryFactory = kyselyFineRateRepository,
): UseCase<Record<string, never>, FineRateProps> {
  return {
    name: "config.get-fine-rate",
    scope: CONFIG_SCOPE,
    readOnly: true,
    allowedRoles: ["librarian", "student"],
    handle: async ({ trx }) => repositoryFor(trx).getCurrent(),
  };
}
