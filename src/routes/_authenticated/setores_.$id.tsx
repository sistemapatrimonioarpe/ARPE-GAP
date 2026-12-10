import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Play, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { db, ESTADOS, fetchAll, useRealtime, type Equipamento, type Inventario, type Setor } from "@/lib/patrimonio";
import { filterSectorEquipment } from "@/lib/setores";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/ui-kit";

type SetorSearch = { busca?: string; tipo?: string; estado?: string };
const setorQuery = (id: string) => queryOptions({
  queryKey: ["setor-detail", id],
  queryFn: async () => {
    const [s, equipamentos, inv] = await Promise.all([
      db.from("setores").select("*").eq("id", id).maybeSingle(),
      fetchAll<Equipamento>("equipamentos", "tombamento"),
      fetchAll<Inventario>("inventarios", "iniciado_em", false),
    ]);
    if (s.error) throw s.error;
    return { setor: s.data as Setor | null, equipamentos: equipamentos.filter((e) => e.setor_id === id), inv };
  },
});

export const Route = createFileRoute("/_authenticated/setores_/$id")({
  head: () => ({ meta: [
    { title: "Detalhes do setor — Patrimônio CTI · ARPE" },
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
  useRealtime(["setores", "equipamentos", "inventarios"], [["setor-detail", id]]);
  const q = useSuspenseQuery(setorQuery(id));

  async function iniciar() {
    if (busy) return;
    setBusy(true);
    try {
      // Re-read before creating so a recently started inventory is continued, not duplicated.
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

  const { setor, equipamentos, inv } = q.data;
  if (!setor) return <><Button asChild variant="outline"><Link to="/setores"><ArrowLeft />Voltar aos setores</Link></Button><div className="mt-6"><Empty>Setor não encontrado.</Empty></div></>;
  const lista = filterSectorEquipment(equipamentos, id, busca, tipo, estado);
  const tipos = [...new Set(equipamentos.map((e) => e.nome))].filter(Boolean).sort();
  const aberto = inv.some((i) => i.setor_id === id && !i.finalizado_em);

  return <div>
    <Button asChild variant="ghost" className="mb-4"><Link to="/setores"><ArrowLeft />Setores</Link></Button>
    <PageHeader title={setor.nome} subtitle={`${setor.sigla ? `${setor.sigla} · ` : ""}${equipamentos.length} equipamentos`} actions={
      <Button size="lg" onClick={iniciar} disabled={busy}><Play />{busy ? "Abrindo..." : aberto ? "Continuar inventário" : "Iniciar inventário"}</Button>
    } />
    <p className="mb-6 text-sm text-muted-foreground">Responsável pelo setor: <span className="font-medium text-foreground">{setor.responsavel || "Não informado"}</span></p>
    <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_200px_200px]">
      <div className="relative"><Search size={18} className="absolute left-3 top-3 text-muted-foreground" /><Input aria-label="Buscar equipamentos" placeholder="Buscar tombamento, descrição, responsável..." className="h-11 pl-10" value={busca} onChange={(e) => changeFilter("busca", e.target.value)} /></div>
      <Select value={tipo || "__all"} onValueChange={(v) => changeFilter("tipo", v === "__all" ? "" : v)}><SelectTrigger className="h-11 w-full" aria-label="Filtrar por tipo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__all">Todos os tipos</SelectItem>{tipos.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent></Select>
      <Select value={estado || "__all"} onValueChange={(v) => changeFilter("estado", v === "__all" ? "" : v)}><SelectTrigger className="h-11 w-full" aria-label="Filtrar por estado"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__all">Todos os estados</SelectItem>{ESTADOS.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}</SelectContent></Select>
    </div>
    <p className="mb-3 text-sm text-muted-foreground">{lista.length} de {equipamentos.length} equipamentos</p>
    {lista.length === 0 ? <Empty>Nenhum equipamento encontrado.</Empty> : <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="bg-muted text-xs uppercase text-muted-foreground"><tr>{["Tombamento", "Descrição", "Setor", "Responsável", "Estado"].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
        <tbody className="divide-y">{lista.map((e) => <tr key={e.id} className="hover:bg-muted/50"><td className="whitespace-nowrap p-3 font-mono font-semibold">{e.tombamento}</td><td className="min-w-48 p-3">{e.descricao || "—"}</td><td className="p-3">{setor.sigla || setor.nome}</td><td className="p-3">{e.usuario || "—"}</td><td className="p-3"><span className="whitespace-nowrap rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground">{e.estado}</span></td></tr>)}</tbody>
      </table>
    </div>}
  </div>;
}