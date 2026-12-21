// Exportações públicas do módulo Aquisição: só o que a composição da API precisa. Nenhum outro módulo importa a
// Aquisição (ela é consumidora de `catalog/public` e `circulation/public`, e a Circulação nunca a conhece).
export type { AcquisitionsDeps } from "../slices/shared.ts";
export type { ClockPort } from "../domain/ports.ts";
export { FixedClock, SystemClock } from "../infrastructure/system-clock.ts";
