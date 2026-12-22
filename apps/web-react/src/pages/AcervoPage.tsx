import type { ObraDto, Principal } from "@biblioteca/contract";
import { useState } from "react";
import { ApiProblemError } from "../api/http.ts";
import {
  useAtualizarObraMutation,
  useBuscarObras,
  useCadastrarExemplarMutation,
  useCatalogarObraMutation,
  useDisponibilidadeDaObra,
  useReservarObraMutation,
} from "../api/queries.ts";
import { Card, ProblemAlert, SituacaoBadge } from "../components/ui.tsx";
import { VersionConflictBanner } from "../components/version-conflict.tsx";

function DisponibilidadeDaObraRow({
  obra,
  principal,
  aoIniciarEdicao,
}: {
  obra: ObraDto;
  principal: Principal;
  aoIniciarEdicao: (obra: ObraDto) => void;
}) {
  const disponibilidade = useDisponibilidadeDaObra(obra.id);
  const cadastrarExemplar = useCadastrarExemplarMutation();
  const reservarObra = useReservarObraMutation();
  const [codigoDeBarras, setCodigoDeBarras] = useState("");
  const [sucessoDaReserva, setSucessoDaReserva] = useState<string | null>(null);
  const [sucessoDoExemplar, setSucessoDoExemplar] = useState<string | null>(null);

  function aoCadastrarExemplar(e: React.FormEvent) {
    e.preventDefault();
    setSucessoDoExemplar(null);
    cadastrarExemplar.mutate(
      { obraId: obra.id, codigoDeBarras },
      {
        onSuccess: (criado) => {
          setCodigoDeBarras("");
          setSucessoDoExemplar(`Exemplar ${criado.codigoDeBarras} cadastrado.`);
        },
      },
    );
  }

  function aoReservar() {
    setSucessoDaReserva(null);
    reservarObra.mutate(
      { obraId: obra.id },
      {
        onSuccess: () => {
          setSucessoDaReserva("Reserva registrada na fila FIFO da obra.");
        },
      },
    );
  }

  const disp = disponibilidade.data;

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{obra.titulo}</h3>
          <p className="mt-0.5 text-sm text-slate-700">{obra.autores.join(", ")}</p>
          <p className="mt-1 text-xs text-slate-500">
            Assunto: <span className="font-medium text-slate-700">{obra.assunto}</span>
            {obra.isbn ? ` • ISBN ${obra.isbn}` : ""}
            {` • v${obra.versao}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {disp ? (
            <>
              <SituacaoBadge
                situacao={disp.exemplaresDisponiveis > 0 ? "disponivel" : "emprestado"}
                label={`${disp.exemplaresDisponiveis} disponíveis / ${disp.totalExemplares - disp.exemplaresBaixados} ativos`}
              />
              {disp.reservasAguardando > 0 ? (
                <SituacaoBadge situacao="aguardando" label={`${disp.reservasAguardando} na fila`} />
              ) : null}
            </>
          ) : null}
          {principal.role === "bibliotecaria" ? (
            <button
              type="button"
              onClick={() => aoIniciarEdicao(obra)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Editar obra
            </button>
          ) : null}
        </div>
      </div>

      {principal.role === "aluno" && disp?.podeReservar ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={reservarObra.isPending}
            onClick={aoReservar}
            className="rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-60"
          >
            {reservarObra.isPending ? "Reservando..." : "Entrar na fila de reserva"}
          </button>
          {sucessoDaReserva ? <span className="text-xs font-medium text-emerald-700">{sucessoDaReserva}</span> : null}
          <ProblemAlert error={reservarObra.error} onDismiss={() => reservarObra.reset()} />
        </div>
      ) : null}

      {principal.role === "bibliotecaria" ? (
        <form onSubmit={aoCadastrarExemplar} className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <label htmlFor={`codigo-de-barras-${obra.id}`} className="sr-only">
            Código de barras para novo exemplar
          </label>
          <input
            id={`codigo-de-barras-${obra.id}`}
            type="text"
            value={codigoDeBarras}
            onChange={(e) => setCodigoDeBarras(e.target.value)}
            placeholder="Novo código de barras (ex.: EX-105)"
            className="w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-teal-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={cadastrarExemplar.isPending}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-60"
          >
            {cadastrarExemplar.isPending ? "Cadastrando..." : "Adicionar exemplar"}
          </button>
          {sucessoDoExemplar ? <span className="text-xs font-medium text-emerald-700">{sucessoDoExemplar}</span> : null}
          <div className="w-full">
            <ProblemAlert error={cadastrarExemplar.error} onDismiss={() => cadastrarExemplar.reset()} />
          </div>
        </form>
      ) : null}
    </article>
  );
}

export function AcervoPage({ principal }: { principal: Principal }) {
  const [textoDaBusca, setTextoDaBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [cursor, setCursor] = useState<string | undefined>(undefined);

  const [titulo, setTitulo] = useState("");
  const [textoDosAutores, setTextoDosAutores] = useState("");
  const [assunto, setAssunto] = useState("");
  const [isbn, setIsbn] = useState("");
  const [obraEmEdicao, setObraEmEdicao] = useState<ObraDto | null>(null);

  const obrasQuery = useBuscarObras({ q: buscaAplicada || undefined, cursor, limit: 20 });
  const catalogarObra = useCatalogarObraMutation();
  const atualizarObra = useAtualizarObraMutation();

  function aoBuscar(e: React.FormEvent) {
    e.preventDefault();
    setCursor(undefined);
    setBuscaAplicada(textoDaBusca.trim());
  }

  function aoCatalogar(e: React.FormEvent) {
    e.preventDefault();
    const autores = textoDosAutores
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (obraEmEdicao) {
      atualizarObra.mutate(
        {
          obraId: obraEmEdicao.id,
          versao: obraEmEdicao.versao,
          titulo: titulo.trim(),
          autores,
          assunto: assunto.trim(),
          isbn: isbn.trim() ? isbn.trim() : null,
        },
        {
          onSuccess: () => {
            setObraEmEdicao(null);
            setTitulo("");
            setTextoDosAutores("");
            setAssunto("");
            setIsbn("");
          },
        },
      );
      return;
    }

    catalogarObra.mutate(
      {
        titulo: titulo.trim(),
        autores,
        assunto: assunto.trim(),
        isbn: isbn.trim() ? isbn.trim() : null,
      },
      {
        onSuccess: () => {
          setTitulo("");
          setTextoDosAutores("");
          setAssunto("");
          setIsbn("");
        },
      },
    );
  }

  function iniciarEdicao(obra: ObraDto) {
    setObraEmEdicao(obra);
    setTitulo(obra.titulo);
    setTextoDosAutores(obra.autores.join(", "));
    setAssunto(obra.assunto);
    setIsbn(obra.isbn ?? "");
    catalogarObra.reset();
    atualizarObra.reset();
  }

  return (
    <div className="space-y-6">
      <Card
        title="Consulta ao Acervo"
        subtitle="Pesquise obras por título, autor, assunto ou ISBN e acompanhe a disponibilidade em tempo real."
      >
        <form onSubmit={aoBuscar} className="flex flex-wrap gap-3">
          <label htmlFor="busca-no-acervo" className="sr-only">
            Buscar no acervo
          </label>
          <input
            id="busca-no-acervo"
            type="search"
            value={textoDaBusca}
            onChange={(e) => setTextoDaBusca(e.target.value)}
            placeholder="Buscar por título, autor, assunto ou ISBN..."
            className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-teal-700 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
          >
            Buscar
          </button>
          {buscaAplicada || cursor ? (
            <button
              type="button"
              onClick={() => {
                setTextoDaBusca("");
                setBuscaAplicada("");
                setCursor(undefined);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Limpar
            </button>
          ) : null}
        </form>
      </Card>

      {principal.role === "bibliotecaria" ? (
        <Card
          title={obraEmEdicao ? `Editar obra (v${obraEmEdicao.versao})` : "Nova Obra no Catálogo"}
          subtitle="Somente bibliotecárias cadastram ou atualizam obras (com ISBN-10/13 validado)."
          actions={
            obraEmEdicao ? (
              <button
                type="button"
                onClick={() => {
                  setObraEmEdicao(null);
                  setTitulo("");
                  setTextoDosAutores("");
                  setAssunto("");
                  setIsbn("");
                }}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700"
              >
                Cancelar edição
              </button>
            ) : null
          }
        >
          <div className="space-y-3">
            <VersionConflictBanner
              error={atualizarObra.error}
              isReloading={obrasQuery.isFetching}
              onReloadCurrent={() => {
                void obrasQuery.refetch();
                setObraEmEdicao(null);
                atualizarObra.reset();
              }}
            />
            {!(atualizarObra.error instanceof ApiProblemError && atualizarObra.error.isVersionConflict) ? (
              <ProblemAlert
                error={obraEmEdicao ? atualizarObra.error : catalogarObra.error}
                onDismiss={() => {
                  catalogarObra.reset();
                  atualizarObra.reset();
                }}
              />
            ) : null}

            <form onSubmit={aoCatalogar} className="grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <label htmlFor="titulo-da-obra" className="block text-xs font-semibold text-slate-700">
                  Título da obra
                </label>
                <input
                  id="titulo-da-obra"
                  type="text"
                  required
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="autores-da-obra" className="block text-xs font-semibold text-slate-700">
                  Autores (separados por vírgula)
                </label>
                <input
                  id="autores-da-obra"
                  type="text"
                  required
                  value={textoDosAutores}
                  onChange={(e) => setTextoDosAutores(e.target.value)}
                  placeholder="Eric Evans, Vaughn Vernon"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="assunto-da-obra" className="block text-xs font-semibold text-slate-700">
                  Assunto / Área
                </label>
                <input
                  id="assunto-da-obra"
                  type="text"
                  required
                  value={assunto}
                  onChange={(e) => setAssunto(e.target.value)}
                  placeholder="Engenharia de Software"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="isbn-da-obra" className="block text-xs font-semibold text-slate-700">
                  ISBN (opcional, 10 ou 13 dígitos)
                </label>
                <input
                  id="isbn-da-obra"
                  type="text"
                  value={isbn}
                  onChange={(e) => setIsbn(e.target.value)}
                  placeholder="9780321125217"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={catalogarObra.isPending || atualizarObra.isPending}
                  className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
                >
                  {obraEmEdicao ? "Salvar alterações" : "Cadastrar Obra"}
                </button>
              </div>
            </form>
          </div>
        </Card>
      ) : null}

      <div className="space-y-3">
        <ProblemAlert error={obrasQuery.error} />
        {obrasQuery.isLoading ? <p className="text-sm text-slate-600">Carregando acervo...</p> : null}
        {obrasQuery.data && obrasQuery.data.items.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-600">
            Nenhuma obra encontrada para o filtro informado.
          </p>
        ) : null}
        {obrasQuery.data?.items.map((obra) => (
          <DisponibilidadeDaObraRow key={obra.id} obra={obra} principal={principal} aoIniciarEdicao={iniciarEdicao} />
        ))}
        {obrasQuery.data?.nextCursor ? (
          <button
            type="button"
            onClick={() => setCursor(obrasQuery.data!.nextCursor!)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Próxima página
          </button>
        ) : null}
      </div>
    </div>
  );
}
