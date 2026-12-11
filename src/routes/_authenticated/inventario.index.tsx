import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, useEffect } from "react"; // 🔧 Adicionado useEffect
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

function InventarioHome() {
  useRealtime(["setores", "inventarios", "inventario_itens", "equipamentos"], [["inv-home"]]);
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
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

  const setoresFiltrados = useMemo(() => {
    const lista = q.data?.se ?? [];
    const t = norm(busca).trim();
    if (!t) return lista;
    return lista.filter((s) => norm(s.nome).includes(t) || norm(s.sigla).includes(t));
  }, [q.data, busca]);

  useEffect(() => { setPage(1); }, [busca]);

  const totalPages = Math.ceil(setoresFiltrados.length / ITEMS_PER_PAGE);
  const paginatedSetores = setoresFiltrados.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const temDados = (q.data?.se.length ?? 0) > 0;
  const filtrando = busca.trim().length > 0;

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
      <PageHeader title="Inventário" subtitle={temDados && filtrando ? `${setoresFiltrados.length} de ${q.data!.se.length} setores` : "Escolha um setor para conferir os bens"} />

      {(!q.data && !q.error) ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !temDados ? <Empty>Cadastre setores para iniciar um inventário.</Empty> : (
        <>
          <div className="mb-4 relative w-full max-w-md">
            <Search className="absolute left-3 top-3 text-muted-foreground" size={18} aria-hidden />
            <Input placeholder="Buscar por nome ou sigla do setor..." value={busca} onChange={(e) => setBusca(e.target.value)} className="h-11 w-full pl-10 pr-10" autoComplete="off" />
            {busca && (
              <button type="button" onClick={() => setBusca("")} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                <X size={16} />
              </button>
            )}
          </div>

          {setoresFiltrados.length === 0 ? (
            <Empty>Nenhum setor encontrado para “{busca}”.</Empty>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {/* 🔧 map em paginatedSetores */}
                {paginatedSetores.map((s) => {
                  const aberto = q.data!.inv.find((i) => i.setor_id === s.id && !i.finalizado_em);
                  const ultimo = q.data!.inv.find((i) => i.setor_id === s.id && i.finalizado_em);
                  const total = q.data!.eq.filter((e) => e.setor_id === s.id).length;
                  const feitos = aberto ? q.data!.itens.filter((i) => i.inventario_id === aberto.id).length : 0;
                  const pct = total ? Math.round((feitos / total) * 100) : 0;
                  return (
                    <div key={s.id} className="flex flex-col rounded-2xl border bg-card p-5">
                      <div className="font-semibold">{s.nome}</div>
                      <div className="text-sm text-muted-foreground">{total} equipamentos{ultimo && ` · último: ${fmtDate(ultimo.finalizado_em)}`}</div>
                      {aberto && (
                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-xs"><span className="font-medium text-warning-foreground">Em andamento</span><span>{feitos}/{total} · {pct}%</span></div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-success transition-all" style={{ width: `${pct}%` }} /></div>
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
              {/* 🔧 Controles */}
              <PaginationControls page={page} totalPages={totalPages} onPageChange={handlePageChange} />
            </>
          )}
        </>
      )}
    </div>
  );
}