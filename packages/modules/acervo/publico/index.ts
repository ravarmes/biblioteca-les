// Fachada pública do módulo Acervo (ADR-0009, ADR-0015): em processo ou via HTTP no modo separado.
import type { ResumoInternoDaObra } from "@biblioteca/contract";
import { type AnyDatabase, ProblemError, runInUnitOfWork } from "@biblioteca/core";
import type { ObraProps } from "../dominio/obra.ts";
import { ACERVO_SCOPE } from "../dominio/obra-repository.ts";
import { kyselyObraRepository } from "../infraestrutura/kysely-obra-repository.ts";

export interface AcervoFacade {
  buscarObra(obraId: string): Promise<ResumoInternoDaObra | null>;
  buscarObrasPorIds(obraIds: readonly string[]): Promise<ReadonlyMap<string, ResumoInternoDaObra>>;
}

function paraResumo(obra: ObraProps): ResumoInternoDaObra {
  return {
    id: obra.id,
    titulo: obra.titulo.valor,
    autores: [...obra.autores],
    assunto: obra.assunto,
    isbn: obra.isbn?.valor ?? null,
  };
}

export function criarAcervoFacadeEmProcesso(db: AnyDatabase): AcervoFacade {
  return {
    async buscarObra(obraId: string): Promise<ResumoInternoDaObra | null> {
      if (!/^[0-9a-f-]{36}$/i.test(obraId)) return null;
      return runInUnitOfWork(
        db,
        ACERVO_SCOPE,
        async (trx) => {
          const encontrado = await kyselyObraRepository(trx).buscarPorId(obraId);
          return encontrado ? paraResumo(encontrado) : null;
        },
        { readOnly: true },
      );
    },
    async buscarObrasPorIds(obraIds: readonly string[]): Promise<ReadonlyMap<string, ResumoInternoDaObra>> {
      const unique = [...new Set(obraIds)];
      if (unique.length === 0) return new Map();
      const obras = await runInUnitOfWork(
        db,
        ACERVO_SCOPE,
        async (trx) => kyselyObraRepository(trx).buscarPorIds(unique),
        { readOnly: true },
      );
      return new Map(obras.map((obra) => [obra.id, paraResumo(obra)]));
    },
  };
}

export interface AcervoHttpClientOptions {
  readonly baseUrl: string;
  readonly serviceToken: string;
  readonly fetchFn?: typeof fetch;
}

export class AcervoHttpClient implements AcervoFacade {
  readonly #baseUrl: string;
  readonly #token: string;
  readonly #fetchFn: typeof fetch;

  constructor(options: AcervoHttpClientOptions) {
    this.#baseUrl = options.baseUrl.replace(/\/$/, "");
    this.#token = options.serviceToken;
    this.#fetchFn = options.fetchFn ?? fetch;
  }

  async buscarObra(obraId: string): Promise<ResumoInternoDaObra | null> {
    let response: Response;
    try {
      response = await this.#fetchFn(`${this.#baseUrl}/internal/v1/acervo/obras/${encodeURIComponent(obraId)}`, {
        headers: { Authorization: `Bearer ${this.#token}` },
      });
    } catch {
      throw new ProblemError("service-unavailable", { detail: "Módulo de Acervo indisponível." });
    }
    if (!response.ok) {
      if (response.status >= 500) {
        throw new ProblemError("service-unavailable", { detail: "Módulo de Acervo indisponível." });
      }
      throw new ProblemError("internal-error", { detail: "Falha ao consultar fachada do Acervo." });
    }
    const data = (await response.json()) as { obra: ResumoInternoDaObra | null };
    return data.obra;
  }

  async buscarObrasPorIds(obraIds: readonly string[]): Promise<ReadonlyMap<string, ResumoInternoDaObra>> {
    const unique = [...new Set(obraIds)];
    if (unique.length === 0) return new Map();
    const map = new Map<string, ResumoInternoDaObra>();
    for (let i = 0; i < unique.length; i += 100) {
      const batch = unique.slice(i, i + 100);
      let response: Response;
      try {
        response = await this.#fetchFn(`${this.#baseUrl}/internal/v1/acervo/obras/lote`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.#token}`,
          },
          body: JSON.stringify({ ids: batch }),
        });
      } catch {
        throw new ProblemError("service-unavailable", { detail: "Módulo de Acervo indisponível." });
      }
      if (!response.ok) {
        throw new ProblemError(response.status >= 500 ? "service-unavailable" : "internal-error", {
          detail: "Falha ao consultar obras em lote no Acervo.",
        });
      }
      const data = (await response.json()) as { items: ResumoInternoDaObra[] };
      for (const item of data.items) {
        map.set(item.id, item);
      }
    }
    return map;
  }
}
