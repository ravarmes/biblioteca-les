// Escopo de banco do módulo Aquisição (ADR-0016, ADR-0022): role e schema próprios, declarados na migration 0007.
import type { ModuleScope } from "@biblioteca/core";

export const ACQUISITIONS_SCOPE: ModuleScope = {
  role: "mod_acquisitions",
  searchPath: "acquisitions",
};
