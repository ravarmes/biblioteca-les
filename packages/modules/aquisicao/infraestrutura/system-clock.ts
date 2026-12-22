// Relógio de produção do módulo Aquisição, atrás da porta `ClockPort` (o relógio fixo dos testes vive em `testing/`).
import type { ClockPort } from "../dominio/ports.ts";

export class SystemClock implements ClockPort {
  nowIso(): string {
    return new Date().toISOString();
  }
}
