import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Play, RotateCcw, RotateCw, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { db, fetchAll, fmtDate, useRealtime, type Equipamento, type Inventario, type InventarioItem, type Setor } from "@/lib/patrimonio";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";

export const Route = createFileRoute("/_authenticated/inventario/")({
  head: () => ({ meta: [{ title: "Inventário — Controle de Patrimônio" }, { name: "description", content: "Inicie ou continue o inventário de cada setor." }] }),
  component: InventarioHome,
});

const ITEMS_PER_PAGE = 12;
const norm = (s?: string | null) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// 🔧 Tipos de filtro de status
type FStatus = "todos" | "aberto" | "finalizado" | "nao_iniciado";
type StatusSetor = "aberto" | "finalizado" | "nao_iniciado";

function InventarioHome() {
  useRealtime(["setores", "inventarios", "inventario_itens", "equipamentos"], [["inv-home"]]);
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [fStatus, setFStatus] = useState<FStatus>("todos"); // 🔧 Estado do filtro
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ["inv-home"],
    queryFn: async () => ({
      se: await fetchAll<Setor>("setores", "nome"),
      inv: await fetchAll<Inventario>("inventarios", "iniciado_em", false),
      eq: await fetchAll<Equipamento>("equipamentos"),
      itens: await fetchAll<InventarioItem>("inventario_itens", "conferido_em"),
    }),
  });

  // 🔧 Computa o status de cada setor uma vez por carga
  const setoresComStatus = useMemo(() => {
    if (!q.data) return [];
    return q.data.se.map((setor) => {
      const aberto = q.data.inv.find((i) => i.setor_id === setor.id && !i.finalizado_em);
      const ultimo = q.data.inv.find((i) => i.setor_id === setor.id && i.finalizado_em);
      const status: StatusSetor = aberto ? "aberto" : ultimo ? "finalizado" : "nao_iniciado";
      return { setor, aberto, ultimo, status };
    });
  }, [q.data]);

  // 🔧 Aplica busca + filtro de status
  const setoresFiltrados = useMemo(() => {
    const t = norm(busca).trim();
    return setoresComStatus.filter(({ setor, status }) => {
      if (fStatus !== "todos" && status !== fStatus) return false;
      if (t && !norm(setor.nome).includes(t) && !norm(setor.sigla).includes(t)) return false;
      return true;
    });
  }, [setoresComStatus, busca, fStatus]);

  // 🔧 Reseta a página quando o filtro ou a busca mudam
  useEffect(() => { setPage(1); }, [busca, fStatus]);

  const totalPages = Math.ceil(setoresFiltrados.length / ITEMS_PER_PAGE);

  // 🔧 Segurança: se o total de páginas encolher (realtime), volta para a última válida
  useEffect(() => {
    const max = Math.max(1, totalPages);
    if (page > max) setPage(max);
  }, [page, totalPages]);

  const paginatedSetores = setoresFiltrados.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const temDados = (q.data?.se.length ?? 0) > 0;
  const filtrando = busca.trim().length > 0 || fStatus !== "todos";

  async function start(s: Setor, aberto?: Inventario) {
    if (aberto) return void navigate({ to: "/inventario/$id", params: { id: aberto.id } });
    setBusy(s.id);
    const { data: u } = await supabase.auth.getUser();
    const { data, error } = await db.from("inventarios").insert({ setor_id: s.id, criado_por: u.user?.id }).select().single();
    setBusy(null);
    if (error) return void toast.error(error.message);
    navigate({ to: "/inventario/$id", params: { id: data.id } });
  }

  async function reiniciar(s: Setor, aberto: Inventario) {
    if (!window.confirm(`Reiniciar o inventário de ${s.nome}? Todas as conferências feitas até agora serão apagadas e a contagem volta a zero.`)) return;
    setBusy(s.id);
    const { error } = await db.from("inventario_itens").delete().eq("inventario_id", aberto.id);
    if (!error) await db.from("inventarios").update({ iniciado_em: new Date().toISOString() }).eq("id", aberto.id);
    const { data: u } = await supabase.auth.getUser();
    if (!error) await db.from("historico").insert({ acao: "Inventário reiniciado", detalhes: s.nome, usuario_email: u.user?.email ?? null });
    setBusy(null);
    if (error) return void toast.error(error.message);
    toast.success("Inventário reiniciado");
    q.refetch();
  }

  return (
    <div>
      <PageHeader
        title="Inventário"
        subtitle={temDados && filtrando ? `${setoresFiltrados.length} de ${q.data!.se.length} setores` : "Escolha um setor para conferir os bens"}
      />

      {(!q.data && !q.error) ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !temDados ? <Empty>Cadastre setores para iniciar um inventário.</Empty> : (
        <>
          {/* 🔧 Barra de busca + filtro de status */}
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full max-w-md">
              <Search className="absolute left-3 top-3 text-muted-foreground" size={18} aria-hidden />
              <Input
                placeholder="Buscar por nome ou sigla do setor..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="h-11 w-full pl-10 pr-10"
                aria-label="Buscar setores para inventário"
                autoComplete="off"
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca("")}
                  aria-label="Limpar busca"
                  className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {/* 🔧 Select de filtro por status */}
            <select
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value as FStatus)}
              className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm sm:w-56"
              aria-label="Filtrar por status do inventário"
            >
              <option value="todos">Todos os status</option>
              <option value="aberto">Em andamento</option>
              <option value="finalizado">Finalizado</option>
              <option value="nao_iniciado">Não iniciado</option>
            </select>
          </div>

          {setoresFiltrados.length === 0 ? (
            <Empty>Nenhum setor encontrado com os filtros atuais.</Empty>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {paginatedSetores.map(({ setor: s, aberto, ultimo, status }) => {
                  const total = q.data!.eq.filter((e) => e.setor_id === s.id).length;
                  const feitos = aberto ? q.data!.itens.filter((i) => i.inventario_id === aberto.id).length : 0;
                  const pct = total ? Math.round((feitos / total) * 100) : 0;
                  return (
                    <div key={s.id} className="flex flex-col rounded-2xl border bg-card p-5">
                      {/* 🔧 Cabeçalho do card com badge de status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 font-semibold">{s.nome}</div>
                        {status === "aberto" && (
                          <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-warning-foreground">
                            Em andamento
                          </span>
                        )}
                        {status === "finalizado" && (
                          <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-success">
                            Finalizado
                          </span>
                        )}
                        {status === "nao_iniciado" && (
                          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                            Não iniciado
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {total} equipamentos{ultimo && ` · último: ${fmtDate(ultimo.finalizado_em)}`}
                      </div>
                      {aberto && (
                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-xs">
                            <span className="font-medium text-warning-foreground">Progresso</span>
                            <span>{feitos}/{total} · {pct}%</span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div className="h-full bg-success transition-all" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )}
                      <Button size="lg" className="mt-4 h-12" variant={aberto ? "secondary" : "default"} disabled={busy === s.id} onClick={() => start(s, aberto)}>
                        {aberto ? <><RotateCw />Continuar inventário</> : <><Play />Iniciar inventário</>}
                      </Button>
                      {aberto && (
                        <Button size="lg" variant="outline" className="mt-2 h-11 text-destructive hover:text-destructive" disabled={busy === s.id} onClick={() => reiniciar(s, aberto)}>
                          <RotateCcw />Reiniciar inventário
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
              <PaginationControls page={page} totalPages={totalPages} onPageChange={handlePageChange} />
            </>
          )}
        </>
      )}
    </div>
  );
}