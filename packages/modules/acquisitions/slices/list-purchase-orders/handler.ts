// Caso de uso acquisitions.list-purchase-orders (spec 006 [7.1], ADR-0020). Molde: circulation.list-copies.
import type { PurchaseOrderPageDto } from "@biblioteca/contract";
import type { PageResult, UseCase } from "@biblioteca/core";
import type { ListPurchaseOrdersFilter } from "../../domain/ports.ts";
import type { PurchaseOrder } from "../../domain/purchase-order.ts";
import { ACQUISITIONS_SCOPE } from "../../infrastructure/acquisitions-scope.ts";
import { type AcquisitionsDeps, loadWorkTitles, resolveRepoFactory, toPurchaseOrderDto, type WorkTitles } from "../shared.ts";

export interface PreparedListPurchaseOrders {
  readonly page: PageResult<PurchaseOrder>;
  readonly titles: WorkTitles;
}

export function createListPurchaseOrdersHandler(
  deps: AcquisitionsDeps,
): UseCase<ListPurchaseOrdersFilter, PurchaseOrderPageDto, PreparedListPurchaseOrders> {
  const repositoryFor = resolveRepoFactory(deps);

  return {
    name: "acquisitions.list-purchase-orders",
    scope: ACQUISITIONS_SCOPE,
    readOnly: true,
    allowedRoles: ["librarian"],
    // A página e os títulos são lidos no prepare, um depois do outro: a fachada do Acervo abre a própria transação.
    prepare: async ({ input, read }) => {
      const page = await read(ACQUISITIONS_SCOPE, (trx) => repositoryFor(trx).list(input));
      const titles = await loadWorkTitles(
        deps,
        page.items.flatMap((order) => order.props.items.map((item) => item.props.workId)),
      );
      return { page, titles };
    },
    handle: async ({ prepared }) => ({
      items: prepared.page.items.map((order) => toPurchaseOrderDto(order, prepared.titles)),
      nextCursor: prepared.page.nextCursor,
    }),
  };
}
