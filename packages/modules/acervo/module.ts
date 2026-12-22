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
import { registrarAtualizarObraEndpoint } from "./fatias/atualizar-obra/endpoint.ts";
import { registrarBuscarObrasEndpoint } from "./fatias/buscar-obras/endpoint.ts";
import { registrarCatalogarObraEndpoint } from "./fatias/catalogar-obra/endpoint.ts";
import { registrarConsultarObraEndpoint } from "./fatias/consultar-obra/endpoint.ts";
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
  registrarCatalogarObraEndpoint(app, mediator);
  registrarConsultarObraEndpoint(app, mediator);
  registrarAtualizarObraEndpoint(app, mediator);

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
