// Composição do módulo Acervo: rotas HTTP públicas e rotas internas opcionais para modo separado.
import { ObrasEmLoteRequestSchema } from "@biblioteca/contract";
import {
  type AnyDatabase,
  type ApiRouter,
  createServiceAuthMiddleware,
  type Mediator,
  parseInput,
  readJsonBody,
} from "@biblioteca/core";
import { registrarAlterarObraEndpoint } from "./fatias/alterar-obra/endpoint.ts";
import { registrarBuscarObrasEndpoint } from "./fatias/buscar-obras/endpoint.ts";
import { registrarIncluirObraEndpoint } from "./fatias/incluir-obra/endpoint.ts";
import { registrarVisualizarObraEndpoint } from "./fatias/visualizar-obra/endpoint.ts";
import { criarAcervoFacadeEmProcesso } from "./publico/index.ts";

export interface RegistrarAcervoOptions {
  readonly internalServiceToken?: string;
}

export function registrarAcervoModule(
  app: ApiRouter,
  mediator: Mediator,
  db: AnyDatabase,
  options: RegistrarAcervoOptions = {},
): void {
  registrarBuscarObrasEndpoint(app, mediator);
  registrarIncluirObraEndpoint(app, mediator);
  registrarVisualizarObraEndpoint(app, mediator);
  registrarAlterarObraEndpoint(app, mediator);

  if (options.internalServiceToken) {
    const facade = criarAcervoFacadeEmProcesso(db);
    app.use("/internal/v1/acervo/*", createServiceAuthMiddleware(options.internalServiceToken));

    app.get("/internal/v1/acervo/obras/:obraId", async (c) => {
      const obraId = c.req.param("obraId");
      const obra = await facade.buscarObra(obraId);
      c.header("Cache-Control", "no-store");
      return c.json({ obra });
    });

    app.post("/internal/v1/acervo/obras/lote", async (c) => {
      const body = parseInput(ObrasEmLoteRequestSchema, await readJsonBody(c));
      const map = await facade.buscarObrasPorIds(body.ids);
      c.header("Cache-Control", "no-store");
      return c.json({ items: [...map.values()] });
    });
  }
}
