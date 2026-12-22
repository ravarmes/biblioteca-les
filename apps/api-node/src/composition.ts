// Composition Root da API Node (ADR-0009, ADR-0015, ADR-0016, ADR-0022).
import { resolve } from "node:path";
import {
  type ApiRouter,
  createApiRouter,
  createAuthAndCsrfMiddleware,
  createManagedDatabase,
  DatabaseAuthenticator,
  installErrorHandlers,
  type ManagedDatabase,
  Mediator,
  ProblemError,
  requestIdMiddleware,
} from "@biblioteca/core";
import { migrateDatabase } from "@biblioteca/core/migrator";
import { registrarAquisicaoModule } from "@biblioteca/module-aquisicao/module";
import { registrarAuditoriaModule } from "@biblioteca/module-auditoria/module";
import { registrarAcervoModule } from "@biblioteca/module-acervo/module";
import { type AcervoFacade, AcervoHttpClient, criarAcervoFacadeEmProcesso } from "@biblioteca/module-acervo/publico";
import { registrarCirculacaoModule } from "@biblioteca/module-circulacao/module";
import {
  CalendarioConformistaClient,
  type CirculacaoDeps,
  type ClockPort,
  criarCirculacaoFacadeEmProcesso,
  gerarDiasLetivos,
  InMemorySecretaria,
} from "@biblioteca/module-circulacao/publico";
import { registrarConfiguracaoModule } from "@biblioteca/module-configuracao/module";
import { criarTabelaDeMultaFacadeEmProcesso } from "@biblioteca/module-configuracao/publico";
import { InMemoryEnvioDeEmail, registrarAvisosModule } from "@biblioteca/module-avisos/module";
import { criarAvisosFacadeEmProcesso } from "@biblioteca/module-avisos/publico";
import { cors } from "hono/cors";
import { logAfterCommitError } from "./after-commit-log.ts";
import { registerAuthRoutes } from "./routes/auth.ts";
import { registerHealthRoutes } from "./routes/health.ts";
import { ensureDemoSeed } from "./seed.ts";

export const AVAILABLE_MODULES = ["acervo", "configuracao", "avisos", "auditoria", "circulacao", "aquisicao"] as const;
export type ModuleName = (typeof AVAILABLE_MODULES)[number];

export interface CriarBibliotecaAppOptions {
  readonly databaseUrl?: string;
  readonly managedDb?: ManagedDatabase;
  readonly modules?: string | readonly string[];
  readonly acervoAdapter?: "in-process" | "http";
  readonly acervoUrl?: string;
  readonly internalServiceToken?: string;
  readonly enableDevAccounts?: boolean;
  readonly seedDemoData?: boolean;
  readonly clock?: ClockPort;
  readonly secretaria?: InMemorySecretaria;
  readonly calendario?: CalendarioConformistaClient;
  readonly fetchFn?: typeof fetch;
  readonly migrationsDir?: string;
}

export interface BibliotecaAppInstance {
  readonly app: ApiRouter;
  readonly managedDb: ManagedDatabase;
  readonly mediator: Mediator;
  readonly authenticator: DatabaseAuthenticator;
  readonly envioDeEmail: InMemoryEnvioDeEmail;
  readonly secretaria: InMemorySecretaria;
  readonly calendario: CalendarioConformistaClient;
  readonly activeModules: readonly ModuleName[];
  close(): Promise<void>;
}

export function resolveActiveModules(raw?: string | readonly string[]): ModuleName[] {
  if (!raw || raw === "*") return [...AVAILABLE_MODULES];
  const parts =
    typeof raw === "string"
      ? raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [...raw];
  if (parts.includes("*")) return [...AVAILABLE_MODULES];
  const valid = new Set<string>(AVAILABLE_MODULES);
  const selected: ModuleName[] = [];
  for (const part of parts) {
    if (!valid.has(part)) {
      throw new Error(`Módulo desconhecido em MODULES: '${part}'.`);
    }
    if (!selected.includes(part as ModuleName)) {
      selected.push(part as ModuleName);
    }
  }
  return selected;
}

/** A Aquisição usa as fachadas em processo do Acervo e da Circulação: sem os dois no mesmo processo, a partida falha. */
function garantirDependenciasDaAquisicao(activeSet: ReadonlySet<ModuleName>): void {
  if (!activeSet.has("aquisicao")) return;
  for (const required of ["acervo", "circulacao"] as const) {
    if (!activeSet.has(required)) {
      throw new Error(`O módulo 'aquisicao' exige o módulo '${required}' ativo no mesmo processo.`);
    }
  }
}

export async function criarBibliotecaApp(options: CriarBibliotecaAppOptions = {}): Promise<BibliotecaAppInstance> {
  const activeModules = resolveActiveModules(options.modules ?? process.env.MODULES);
  const activeSet = new Set<ModuleName>(activeModules);
  garantirDependenciasDaAquisicao(activeSet);

  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL ?? "pglite://memory";
  const ownsDb = !options.managedDb;
  const managedDb = options.managedDb ?? createManagedDatabase({ databaseUrl });
  const migrationsDir = options.migrationsDir ?? resolve(import.meta.dirname, "../../../contracts/db/migrations");

  await migrateDatabase(managedDb, migrationsDir);

  const authenticator = new DatabaseAuthenticator(managedDb);
  await ensureDemoSeed(managedDb, authenticator, activeSet, options.seedDemoData ?? true);

  const mediator = new Mediator({ db: managedDb.db, onAfterCommitError: logAfterCommitError });
  const envioDeEmail = new InMemoryEnvioDeEmail();
  const secretaria = options.secretaria ?? new InMemorySecretaria();
  const calendario = options.calendario ?? new CalendarioConformistaClient({ dias_letivos: gerarDiasLetivos() });
  const internalServiceToken = options.internalServiceToken ?? process.env.SERVICE_TOKEN;

  const app = createApiRouter();
  installErrorHandlers(app);
  app.use(
    "*",
    cors({
      origin: ["http://localhost:5173", "http://127.0.0.1:5173"],
      allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-Request-Id"],
      exposeHeaders: ["X-Request-Id", "Location"],
      credentials: true,
    }),
  );
  app.use("*", requestIdMiddleware());

  registerHealthRoutes(app, managedDb, activeModules);

  const authMiddleware = createAuthAndCsrfMiddleware(authenticator);
  app.use("/api/v1/*", async (c, next) => {
    if (
      (c.req.path === "/api/v1/auth/login" && c.req.method === "POST") ||
      (c.req.path === "/api/v1/auth/dev-accounts" && c.req.method === "GET")
    ) {
      return next();
    }
    return authMiddleware(c, next);
  });

  registerAuthRoutes(app, authenticator, {
    enableDevAccounts: options.enableDevAccounts ?? process.env.ENABLE_DEV_ACCOUNTS !== "false",
  });

  if (activeSet.has("acervo")) {
    registrarAcervoModule(app, mediator, managedDb.db, { internalServiceToken });
  }
  if (activeSet.has("configuracao")) {
    registrarConfiguracaoModule(app, mediator);
  }
  if (activeSet.has("avisos")) {
    registrarAvisosModule(app, mediator);
  }
  if (activeSet.has("auditoria")) {
    registrarAuditoriaModule(app, mediator);
  }

  if (activeSet.has("circulacao")) {
    const adapterMode = options.acervoAdapter ?? (process.env.ACERVO_ADAPTER as "in-process" | "http" | undefined) ?? "in-process";
    let acervoFacade: AcervoFacade;

    if (adapterMode === "http") {
      const acervoUrl = options.acervoUrl ?? process.env.ACERVO_URL;
      if (!acervoUrl || !internalServiceToken) {
        throw new ProblemError("internal-error", {
          detail: "Modo ACERVO_ADAPTER=http exige ACERVO_URL e internalServiceToken.",
        });
      }
      acervoFacade = new AcervoHttpClient({
        baseUrl: acervoUrl,
        serviceToken: internalServiceToken,
        fetchFn: options.fetchFn,
      });
    } else {
      if (!activeSet.has("acervo")) {
        throw new Error("Modo in-process exige o módulo 'acervo' ativo junto com 'circulacao'.");
      }
      acervoFacade = criarAcervoFacadeEmProcesso(managedDb.db);
    }

    const circulacaoDeps: CirculacaoDeps = {
      acervo: acervoFacade,
      tabelaDeMulta: criarTabelaDeMultaFacadeEmProcesso(managedDb.db),
      avisos: criarAvisosFacadeEmProcesso(mediator, envioDeEmail),
      secretaria,
      calendario,
      clock: options.clock,
    };
    registrarCirculacaoModule(app, mediator, circulacaoDeps);

    // A Aquisição exige a Circulação no mesmo processo (`garantirDependenciasDaAquisicao`), então vive neste ramo:
    // ela só fala com o Acervo e a Circulação pelas fachadas (ADR-0031). O mesmo `CirculacaoDeps` que serve as
    // rotas da Circulação serve a fachada em processo, para o recebimento e o cadastro manual seguirem a mesma regra.
    if (activeSet.has("aquisicao")) {
      registrarAquisicaoModule(app, mediator, {
        acervo: criarAcervoFacadeEmProcesso(managedDb.db),
        circulacao: criarCirculacaoFacadeEmProcesso(mediator, managedDb.db, circulacaoDeps),
        clock: options.clock,
      });
    }
  }

  return {
    app,
    managedDb,
    mediator,
    authenticator,
    envioDeEmail,
    secretaria,
    calendario,
    activeModules,
    close: async () => {
      if (ownsDb) {
        await managedDb.close();
      }
    },
  };
}
