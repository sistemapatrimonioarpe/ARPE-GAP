import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowLeft, Pencil, Play, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { db, ESTADOS, fetchAll, logHistorico, useRealtime, type Equipamento, type Inventario, type Setor } from "@/lib/patrimonio";
import { filterSectorEquipment } from "@/lib/setores";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/ui-kit";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { EquipamentoDialog, Ficha } from "./equipamentos";

type SetorSearch = { busca?: string; tipo?: string; estado?: string };

const ITEMS_PER_PAGE = 20;

const setorQuery = (id: string) => queryOptions({
  queryKey: ["setor-detail", id],
  queryFn: async () => {
    const [s, equipamentos, inv, todosSetores] = await Promise.all([
      db.from("setores").select("*").eq("id", id).maybeSingle(),
      fetchAll<Equipamento>("equipamentos", "tombamento"),
      fetchAll<Inventario>("inventarios", "iniciado_em", false),
      fetchAll<Setor>("setores", "nome"),
    ]);
    if (s.error) throw s.error;
    return { setor: s.data as Setor | null, equipamentos: equipamentos.filter((e) => e.setor_id === id), inv, todosSetores };
  },
});

export const Route = createFileRoute("/_authenticated/setores_/$id")({
  head: () => ({ meta: [
    { title: "Detalhes do setor" },
    { name: "description", content: "Dados do setor, equipamentos vinculados e conferência de inventário." },
    { property: "og:title", content: "Detalhes do setor — Patrimônio CTI · ARPE" },
    { property: "og:description", content: "Dados do setor, equipamentos vinculados e conferência de inventário." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>): SetorSearch => {
    const out: SetorSearch = {};
    if (typeof s['busca'] === "string") out.busca = s['busca'];
    if (typeof s['tipo'] === "string") out.tipo = s['tipo'];
    if (typeof s['estado'] === "string") out.estado = s['estado'];
    return out;
  },
  loader: ({ params, context }) => context.queryClient.ensureQueryData(setorQuery(params.id)),
  pendingComponent: Loading,
  errorComponent: ({ error }) => <ErrorBox error={error} />,
  notFoundComponent: () => <Empty>Setor não encontrado.</Empty>,
  component: SetorDetail,
});

function SetorDetail() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { busca = "", tipo = "", estado = "" } = search;
  const changeFilter = (key: keyof SetorSearch, value: string) => void navigate({ from: Route.fullPath, to: ".", search: (prev) => ({ ...prev, [key]: value }), replace: true });
  
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Partial<Equipamento> | null>(null);
  const [ficha, setFicha] = useState<Equipamento | null>(null);
  const [page, setPage] = useState(1); // 🔧 Estado da página

  useRealtime(["setores", "equipamentos", "inventarios"], [["setor-detail", id]]);
  const q = useSuspenseQuery(setorQuery(id));

  // 🔧 Reseta a página quando qualquer filtro muda (busca, tipo ou estado)
  useEffect(() => { setPage(1); }, [busca, tipo, estado]);

  async function iniciar() {
    if (busy) return;
    setBusy(true);
    try {
      const { data: aberto, error: lookupError } = await db.from("inventarios").select("id").eq("setor_id", id).is("finalizado_em", null).order("iniciado_em", { ascending: false }).limit(1).maybeSingle();
      if (lookupError) throw lookupError;
      if (aberto) { await navigate({ to: "/inventario/$id", params: { id: aberto.id } }); return; }
      const { data: u, error: authError } = await supabase.auth.getUser();
      if (authError || !u.user) throw new Error("Entre novamente para iniciar o inventário.");
      const { data, error } = await db.from("inventarios").insert({ setor_id: id, criado_por: u.user.id }).select("id").single();
      if (error) throw error;
      await navigate({ to: "/inventario/$id", params: { id: data.id } });
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível iniciar o inventário."); }
    finally { setBusy(false); }
  }

  async function remove(e: Equipamento) {
    if (!confirm(`Excluir o tombamento ${e.tombamento}?`)) return;
    const { error } = await db.from("equipamentos").delete().eq("id", e.id);
    if (error) toast.error(error.message); 
    else { toast.success("Excluído"); await logHistorico(null, "Exclusão", `${e.tombamento} · ${e.nome}`); }
  }

  const { setor, equipamentos, inv, todosSetores } = q.data;
  if (!setor) return <><Button asChild variant="outline"><Link to="/setores"><ArrowLeft />Voltar aos setores</Link></Button><div className="mt-6"><Empty>Setor não encontrado.</Empty></div></>;
  
  const lista = filterSectorEquipment(equipamentos, id, busca, tipo, estado);
  const tipos = [...new Set(equipamentos.map((e) => e.nome))].filter(Boolean).sort();
  const aberto = inv.some((i) => i.setor_id === id && !i.finalizado_em);

  // 🔧 Paginação
  const totalPages = Math.ceil(lista.length / ITEMS_PER_PAGE);
  const paginatedLista = lista.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div>
      <Button asChild variant="ghost" className="mb-4"><Link to="/setores"><ArrowLeft />Setores</Link></Button>
      
      <PageHeader title={setor.nome} subtitle={`${setor.sigla ? `${setor.sigla} · ` : ""}${equipamentos.length} equipamentos`} actions={
        <Button size="lg" onClick={iniciar} disabled={busy}><Play />{busy ? "Abrindo..." : aberto ? "Continuar inventário" : "Iniciar inventário"}</Button>
      } />
      
      <p className="mb-6 text-sm text-muted-foreground">Responsável pelo setor: <span className="font-medium text-foreground">{setor.responsavel || "Não informado"}</span></p>
      
      <div className="mb-4 grid min-w-0 gap-3 sm:grid-cols-[1fr_200px_200px]">
        <div className="relative min-w-0">
          <Search size={18} className="absolute left-3 top-3 text-muted-foreground" />
          <Input aria-label="Buscar equipamentos" placeholder="Buscar tombamento, descrição, responsável..." className="h-11 w-full pl-10" value={busca} onChange={(e) => changeFilter("busca", e.target.value)} />
        </div>
        <Select value={tipo || "__all"} onValueChange={(v) => changeFilter("tipo", v === "__all" ? "" : v)}>
          <SelectTrigger className="h-11 w-full" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="__all">Todos os tipos</SelectItem>{tipos.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={estado || "__all"} onValueChange={(v) => changeFilter("estado", v === "__all" ? "" : v)}>
          <SelectTrigger className="h-11 w-full" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="__all">Todos os estados</SelectItem>{ESTADOS.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      
      <p className="mb-3 text-sm text-muted-foreground">{lista.length} de {equipamentos.length} equipamentos</p>
      
      {lista.length === 0 ? <Empty>Nenhum equipamento encontrado.</Empty> : (
        <>
          <div className="overflow-x-auto rounded-2xl border bg-card">
            <table className="w-full text-sm md:min-w-[720px]">
              <thead className="hidden bg-muted text-left text-xs uppercase text-muted-foreground md:table-header-group">
                <tr>
                  <th className="p-3">Tombamento</th>
                  <th className="p-3">Descrição</th>
                  <th className="p-3">Setor</th>
                  <th className="p-3">Responsável</th>
                  <th className="p-3">Estado</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {/* 🔧 Trocado lista.map por paginatedLista.map */}
                {paginatedLista.map((e) => (
                  <tr key={e.id} onClick={() => setFicha(e)} className="flex cursor-pointer flex-wrap items-center gap-x-3 p-3 hover:bg-muted/50 md:table-row md:p-0">
                    <td className="font-mono font-semibold md:p-3">{e.tombamento}</td>
                    <td className="w-full md:w-auto md:min-w-0 md:p-3"><span className="block truncate md:max-w-xs lg:max-w-sm">{e.descricao || "—"}</span></td>
                    <td className="text-muted-foreground md:p-3">{setor.sigla || setor.nome}</td>
                    <td className="text-muted-foreground md:p-3"><span className="block truncate md:max-w-[14ch]">{e.usuario || "—"}</span></td>
                    <td className="md:p-3"><span className="rounded-md bg-accent px-2 py-0.5 text-xs">{e.estado}</span></td>
                    <td className="ml-auto md:p-3" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex shrink-0 justify-end gap-1">
                        <Button size="icon" variant="ghost" onClick={() => setEdit(e)} aria-label="Editar"><Pencil /></Button>
                        <Button size="icon" variant="ghost" className="text-destructive" onClick={() => remove(e)} aria-label="Excluir"><Trash2 /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* 🔧 Controles de Paginação */}
          <PaginationControls page={page} totalPages={totalPages} onPageChange={handlePageChange} />
        </>
      )}

      <EquipamentoDialog 
        value={edit} 
        setores={todosSetores} 
        onClose={() => setEdit(null)} 
      />
      
      <Ficha 
        equip={ficha} 
        setor={ficha?.setor_id ? todosSetores.find(s => s.id === ficha.setor_id) : undefined} 
        onClose={() => setFicha(null)} 
      />
    </div>
  );
}