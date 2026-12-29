import type { Principal } from "@biblioteca/contract";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createBrowserHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  type RouterHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useCurrentUser } from "./api/queries.ts";
import { AppShell } from "./components/app-shell.tsx";
import { AcervoPage } from "./pages/AcervoPage.tsx";
import { AquisicaoPage } from "./pages/AquisicaoPage.tsx";
import { BalcaoPage } from "./pages/BalcaoPage.tsx";
import { MultaEAuditoriaPage } from "./pages/MultaEAuditoriaPage.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { MeusEmprestimosPage } from "./pages/MeusEmprestimosPage.tsx";
import { RelatoriosPage } from "./pages/RelatoriosPage.tsx";

interface RouterContext {
  getPrincipal: () => Principal | undefined;
}

function AuthenticatedLayout() {
  const me = useCurrentUser();

  if (me.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Verificando sessão...
      </div>
    );
  }

  if (!me.data) {
    return <LoginPage />;
  }

  return (
    <AppShell principal={me.data}>
      <Outlet />
    </AppShell>
  );
}

function ExigirBibliotecaria({ children }: { children: (principal: Principal) => React.ReactNode }) {
  const me = useCurrentUser();
  if (!me.data) return null;
  if (me.data.role !== "bibliotecaria") {
    return (
      <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        Esta área é exclusiva da bibliotecária.
      </div>
    );
  }
  return <>{children(me.data)}</>;
}

export function criarBibliotecaRouter(history: RouterHistory = createBrowserHistory()) {
  const rootRoute = createRootRouteWithContext<RouterContext>()({
    component: AuthenticatedLayout,
  });

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => {
      const me = useCurrentUser();
      return me.data ? <AcervoPage principal={me.data} /> : null;
    },
  });

  const acervoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/catalogo",
    component: () => {
      const me = useCurrentUser();
      return me.data ? <AcervoPage principal={me.data} /> : null;
    },
  });

  const meusEmprestimosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/meus-emprestimos",
    component: () => {
      const me = useCurrentUser();
      return me.data ? <MeusEmprestimosPage principal={me.data} /> : null;
    },
  });

  const balcaoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/balcao",
    component: () => <ExigirBibliotecaria>{() => <BalcaoPage />}</ExigirBibliotecaria>,
  });

  const aquisicaoRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/aquisicoes",
    component: () => <ExigirBibliotecaria>{() => <AquisicaoPage />}</ExigirBibliotecaria>,
  });

  const relatoriosRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/relatorios",
    component: () => <ExigirBibliotecaria>{() => <RelatoriosPage />}</ExigirBibliotecaria>,
  });

  const multaEAuditoriaRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/multa-e-auditoria",
    component: () => <ExigirBibliotecaria>{() => <MultaEAuditoriaPage />}</ExigirBibliotecaria>,
  });

  const routeTree = rootRoute.addChildren([
    indexRoute,
    acervoRoute,
    meusEmprestimosRoute,
    balcaoRoute,
    aquisicaoRoute,
    relatoriosRoute,
    multaEAuditoriaRoute,
  ]);

  return createRouter({
    routeTree,
    history,
    context: {
      getPrincipal: () => undefined,
    },
  });
}

export function BibliotecaApp({
  queryClient: providedQueryClient,
  history: providedHistory,
}: {
  queryClient?: QueryClient;
  history?: RouterHistory;
}) {
  const [fallbackQueryClient] = useState(() =>
    providedQueryClient
      ? null
      : new QueryClient({
          defaultOptions: {
            queries: { staleTime: 5_000, retry: false },
          },
        }),
  );
  const [fallbackHistory] = useState(() => (providedHistory ? null : createBrowserHistory()));
  const queryClient = providedQueryClient ?? fallbackQueryClient!;
  const history = providedHistory ?? fallbackHistory!;
  const router = useMemo(() => criarBibliotecaRouter(history), [history]);

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
