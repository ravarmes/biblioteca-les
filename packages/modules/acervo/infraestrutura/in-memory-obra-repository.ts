import { decodeCursor, type PageResult, ProblemError, toPage } from "@biblioteca/core";
import type { ObraProps } from "../dominio/obra.ts";
import type { FiltroDeObras, ObraRepository } from "../dominio/obra-repository.ts";

export class InMemoryObraRepository implements ObraRepository {
  readonly items = new Map<string, ObraProps>();

  async inserir(obra: ObraProps): Promise<ObraProps> {
    if (obra.isbn) {
      for (const existente of this.items.values()) {
        if (existente.isbn?.ehIgualA(obra.isbn)) {
          throw new ProblemError("isbn-ja-cadastrado", { detail: `Já existe obra com ISBN ${obra.isbn.valor}.` });
        }
      }
    }
    this.items.set(obra.id, obra);
    return obra;
  }

  async atualizarComVersao(obra: ObraProps, versaoEsperada: number): Promise<ObraProps> {
    const atual = this.items.get(obra.id);
    if (!atual) {
      throw new ProblemError("not-found", { detail: "Obra não encontrada." });
    }
    if (atual.versao !== versaoEsperada) {
      throw new ProblemError("version-conflict", {
        detail: "Esta obra foi alterada por outra pessoa; recarregue para continuar.",
        currentVersion: atual.versao,
      });
    }
    if (obra.isbn) {
      for (const existente of this.items.values()) {
        if (existente.id !== obra.id && existente.isbn?.ehIgualA(obra.isbn)) {
          throw new ProblemError("isbn-ja-cadastrado", { detail: `Já existe obra com ISBN ${obra.isbn.valor}.` });
        }
      }
    }
    this.items.set(obra.id, obra);
    return obra;
  }

  async buscarPorId(obraId: string): Promise<ObraProps | null> {
    return this.items.get(obraId) ?? null;
  }

  async buscarPorIds(obraIds: readonly string[]): Promise<ObraProps[]> {
    const procurados = new Set(obraIds);
    return Array.from(this.items.values())
      .filter((obra) => procurados.has(obra.id))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async buscar(filter: FiltroDeObras): Promise<PageResult<ObraProps>> {
    const q = filter.q?.toLowerCase();
    const assunto = filter.assunto?.toLowerCase();
    const cursorId = filter.cursor ? decodeCursor(filter.cursor).id : undefined;

    const sorted = Array.from(this.items.values())
      .filter((obra) => {
        if (q) {
          const matches =
            obra.titulo.valor.toLowerCase().includes(q) ||
            obra.assunto.toLowerCase().includes(q) ||
            (obra.isbn?.valor.toLowerCase().includes(q) ?? false) ||
            obra.autores.some((a) => a.toLowerCase().includes(q));
          if (!matches) return false;
        }
        if (assunto && !obra.assunto.toLowerCase().includes(assunto)) return false;
        if (cursorId && obra.id >= cursorId) return false;
        return true;
      })
      .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));

    return toPage(sorted, filter.limit + 1 - 1);
  }
}
