// Exportações públicas do módulo Aquisição: só o que a composição da API precisa. Nenhum outro módulo importa a
// Aquisição (ela é consumidora de `catalog/public` e `circulation/public`, e a Circulação nunca a conhece).
export type { AcquisitionsDeps } from "../fatias/compartilhado.ts";
export type { ClockPort } from "../dominio/ports.ts";
export { SystemClock } from "../infraestrutura/system-clock.ts";
