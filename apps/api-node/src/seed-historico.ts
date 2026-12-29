// Movimento do último mês na demonstração: sem ele, os relatórios (ADR-0036) abririam vazios. As datas são contadas
// para trás a partir de hoje, e nada fica em aberto: os exemplares continuam disponíveis para a demonstração. Só entra
// num banco que tem os exemplares de demonstração: um banco com acervo próprio não recebe movimento inventado.
import { type ManagedDatabase, newUuidV7, runInUnitOfWork } from "@biblioteca/core";
import { sql } from "kysely";
import { OBRAS_DE_DEMONSTRACAO } from "./seed.ts";

const MS_POR_DIA = 86_400_000;
const PRAZO_EM_DIAS = 20;
const VALOR_DIARIO_CENTAVOS = 100;

const ANA = { matricula: "2026-0001", nome: "Ana Beatriz Silva", email: "ana@alu.edu.br" };
const BRUNO = { matricula: "2026-0002", nome: "Bruno Costa Oliveira", email: "bruno@alu.edu.br" };
const DANIELA = { matricula: "2025-0107", nome: "Daniela Rocha Lima", email: "daniela@alu.edu.br" };

const EMPRESTIMOS = [
  { aluno: ANA, codigoDeBarras: "DDD-001", diasAtras: 28, ficouDias: 22, renovacoes: 0 },
  { aluno: BRUNO, codigoDeBarras: "DDD-002", diasAtras: 27, ficouDias: 9, renovacoes: 0 },
  { aluno: DANIELA, codigoDeBarras: "DDD-002", diasAtras: 17, ficouDias: 14, renovacoes: 0 },
  { aluno: BRUNO, codigoDeBarras: "CA-001", diasAtras: 28, ficouDias: 25, renovacoes: 0 },
  { aluno: ANA, codigoDeBarras: "CA-002", diasAtras: 12, ficouDias: 6, renovacoes: 1 },
  { aluno: BRUNO, codigoDeBarras: "ESM-001", diasAtras: 10, ficouDias: 7, renovacoes: 0 },
] as const;

/** Cada reserva cai num dia em que todos os exemplares da obra estavam emprestados. */
const RESERVAS = [
  { aluno: DANIELA, codigoDeBarras: "DDD-001", diasAtras: 20, situacao: "concluida" },
  { aluno: BRUNO, codigoDeBarras: "DDD-001", diasAtras: 15, situacao: "cancelada" },
  { aluno: DANIELA, codigoDeBarras: "CA-001", diasAtras: 10, situacao: "expirada" },
  { aluno: DANIELA, codigoDeBarras: "ESM-001", diasAtras: 9, situacao: "cancelada" },
] as const;

const PEDIDOS = [
  { nomeFornecedor: "Livraria Central", diasAtras: 28, situacao: "recebido", itens: [["DDD-002", 1, 18_990], ["CA-002", 1, 9_990]] },
  { nomeFornecedor: "Distribuidora Acadêmica", diasAtras: 8, situacao: "enviado", itens: [["REF-001", 3, 12_990]] },
  { nomeFornecedor: "Livraria Central", diasAtras: 2, situacao: "aberto", itens: [["ESM-001", 2, 7_990]] },
] as const;

const CIRCULACAO = { role: "mod_circulacao", searchPath: "circulacao" } as const;

function obraDoExemplar(codigoDeBarras: string): string {
  return OBRAS_DE_DEMONSTRACAO.find((obra) => (obra.codigosDeBarras as readonly string[]).includes(codigoDeBarras))!.id;
}

export async function semearHistoricoDeDemonstracao(
  managed: ManagedDatabase,
  activeModules: ReadonlySet<string>,
  hoje: Date = new Date(),
): Promise<void> {
  const instante = (diasAtras: number) => new Date(hoje.getTime() - diasAtras * MS_POR_DIA).toISOString();
  const dia = (diasAtras: number) => instante(diasAtras).slice(0, 10);

  if (!activeModules.has("circulacao")) return;
  const temOsExemplares = await runInUnitOfWork(managed.db, CIRCULACAO, async (trx) => {
    const codigos = OBRAS_DE_DEMONSTRACAO.flatMap((obra) => [...obra.codigosDeBarras]);
    const cadastrados = await sql<{ total: number }>`
      SELECT COUNT(*)::int AS total FROM circulacao.exemplares WHERE codigo_de_barras IN (${sql.join(codigos)})
    `.execute(trx);
    return cadastrados.rows[0]?.total === codigos.length;
  });
  if (!temOsExemplares) return;

  await runInUnitOfWork(managed.db, CIRCULACAO, async (trx) => {
    const existente = await sql`SELECT 1 FROM circulacao.emprestimos LIMIT 1`.execute(trx);
    if (existente.rows.length > 0) return;

    const idsDosAlunos = new Map<string, string>();
    for (const aluno of [ANA, BRUNO, DANIELA]) {
      const res = await sql<{ id: string }>`
        INSERT INTO circulacao.alunos (id, matricula, nome, email, versao, criado_em, atualizado_em)
        VALUES (${newUuidV7()}::uuid, ${aluno.matricula}, ${aluno.nome}, ${aluno.email}, 1, ${instante(30)}::timestamptz, ${instante(30)}::timestamptz)
        ON CONFLICT (matricula) DO UPDATE SET nome = EXCLUDED.nome
        RETURNING id
      `.execute(trx);
      idsDosAlunos.set(aluno.matricula, res.rows[0]!.id);
    }

    for (const { aluno, codigoDeBarras, diasAtras, ficouDias, renovacoes } of EMPRESTIMOS) {
      const id = newUuidV7();
      const alunoId = idsDosAlunos.get(aluno.matricula)!;
      await sql`
        INSERT INTO circulacao.emprestimos
          (id, exemplar_id, aluno_id, obra_id, data_emprestimo, data_prevista, data_devolucao, quantidade_renovacoes, situacao, versao, criado_em, atualizado_em)
        SELECT
          ${id}::uuid, e.id, ${alunoId}::uuid, e.obra_id, ${dia(diasAtras)}, ${dia(diasAtras - PRAZO_EM_DIAS)},
          ${dia(diasAtras - ficouDias)}, ${renovacoes}, 'devolvido', 2, ${instante(diasAtras)}::timestamptz, ${instante(diasAtras - ficouDias)}::timestamptz
        FROM circulacao.exemplares e WHERE e.codigo_de_barras = ${codigoDeBarras}
      `.execute(trx);
      const diasDeAtraso = ficouDias - PRAZO_EM_DIAS;
      if (diasDeAtraso <= 0) continue;
      await sql`
        INSERT INTO circulacao.multas
          (id, aluno_id, emprestimo_id, dias_de_atraso, valor_diario_centavos, valor_centavos, situacao, criado_em, quitada_em, versao)
        VALUES (
          ${newUuidV7()}::uuid, ${alunoId}::uuid, ${id}::uuid, ${diasDeAtraso}, ${VALOR_DIARIO_CENTAVOS}, ${diasDeAtraso * VALOR_DIARIO_CENTAVOS},
          'quitada', ${instante(diasAtras - ficouDias)}::timestamptz, ${instante(diasAtras - ficouDias)}::timestamptz, 2
        )
      `.execute(trx);
    }

    for (const { aluno, codigoDeBarras, diasAtras, situacao } of RESERVAS) {
      await sql`
        INSERT INTO circulacao.reservas (id, obra_id, aluno_id, exemplar_atribuido_id, situacao, criado_em, expira_em, versao)
        VALUES (
          ${newUuidV7()}::uuid, ${obraDoExemplar(codigoDeBarras)}::uuid, ${idsDosAlunos.get(aluno.matricula)!}::uuid, NULL,
          ${situacao}, ${instante(diasAtras)}::timestamptz, NULL, 2
        )
      `.execute(trx);
    }
  });

  if (activeModules.has("aquisicao")) {
    await runInUnitOfWork(managed.db, { role: "mod_aquisicao", searchPath: "aquisicao" }, async (trx) => {
      const existente = await sql`SELECT 1 FROM aquisicao.pedidos LIMIT 1`.execute(trx);
      if (existente.rows.length > 0) return;

      for (const { nomeFornecedor, diasAtras, situacao, itens } of PEDIDOS) {
        const pedidoId = newUuidV7();
        const recebimentoId = newUuidV7();
        const recebido = situacao === "recebido";
        const enviadoEm = situacao === "aberto" ? null : instante(diasAtras);
        await sql`
          INSERT INTO aquisicao.pedidos (id, nome_fornecedor, situacao, versao, criado_em, enviado_em, atualizado_em)
          VALUES (
            ${pedidoId}::uuid, ${nomeFornecedor}, ${situacao}, ${recebido ? 3 : enviadoEm ? 2 : 1},
            ${instante(diasAtras)}::timestamptz, ${enviadoEm}::timestamptz, ${instante(diasAtras)}::timestamptz
          )
        `.execute(trx);
        if (recebido) {
          await sql`
            INSERT INTO aquisicao.recebimentos (id, pedido_id, recebido_em)
            VALUES (${recebimentoId}::uuid, ${pedidoId}::uuid, ${instante(diasAtras)}::timestamptz)
          `.execute(trx);
        }
        for (const [codigoDeBarras, quantidade, precoUnitarioCentavos] of itens) {
          const itemId = newUuidV7();
          await sql`
            INSERT INTO aquisicao.itens_do_pedido (id, pedido_id, obra_id, quantidade, preco_unitario_centavos, quantidade_recebida)
            VALUES (
              ${itemId}::uuid, ${pedidoId}::uuid, ${obraDoExemplar(codigoDeBarras)}::uuid, ${quantidade}, ${precoUnitarioCentavos}, ${recebido ? quantidade : 0}
            )
          `.execute(trx);
          if (!recebido) continue;
          await sql`
            INSERT INTO aquisicao.exemplares_recebidos (id, recebimento_id, item_do_pedido_id, codigo_de_barras)
            VALUES (${newUuidV7()}::uuid, ${recebimentoId}::uuid, ${itemId}::uuid, ${codigoDeBarras})
          `.execute(trx);
        }
      }
    });
  }
}
