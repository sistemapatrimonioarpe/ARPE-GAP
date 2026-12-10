import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Download, Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { db, ESTADOS, exportRows, fetchAll, fmtDate, logHistorico, useRealtime, type Equipamento, type Historico, type Setor } from "@/lib/patrimonio";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export const Route = createFileRoute("/_authenticated/equipamentos")({
  head: () => ({ meta: [{ title: "Equipamentos" }, { name: "description", content: "Tombamentos: busca, cadastro, importação e exportação." }] }),
  validateSearch: (s: Record<string, unknown>) => ({ setor: typeof s['setor'] === "string" ? (s['setor'] as string) : undefined }),
  component: Equipamentos,
});

const ALL = "__all";

function Sel({ value, onChange, options, className = "" }: { value: string; onChange: (v: string) => void; options: [string, string][]; className?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`h-11 min-w-0 rounded-md border border-input bg-card px-3 text-sm ${className}`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

function Equipamentos() {
  useRealtime(["equipamentos", "setores"], [["equip-page"]]);
  const q = useQuery({
    queryKey: ["equip-page"],
    queryFn: async () => ({ eq: await fetchAll<Equipamento>("equipamentos", "tombamento"), se: await fetchAll<Setor>("setores", "nome") }),
  });
  const [busca, setBusca] = useState("");
  const search = Route.useSearch();
  const [fSetor, setFSetor] = useState(search.setor ?? ALL);
  useEffect(() => { if (search.setor) setFSetor(search.setor); }, [search.setor]);
  const [fTipo, setFTipo] = useState(ALL);
  const [fEstado, setFEstado] = useState(ALL);
  const [edit, setEdit] = useState<Partial<Equipamento> | null>(null);
  const [ficha, setFicha] = useState<Equipamento | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const setorMap = useMemo(() => new Map((q.data?.se ?? []).map((s) => [s.id, s])), [q.data]);
  const tipos = useMemo(() => [...new Set((q.data?.eq ?? []).map((e) => e.nome))].sort(), [q.data]);
  const lista = useMemo(() => {
    const t = busca.toLowerCase();
    return (q.data?.eq ?? []).filter((e) =>
      (fSetor === ALL || e.setor_id === fSetor) && (fTipo === ALL || e.nome === fTipo) && (fEstado === ALL || e.estado === fEstado) &&
      (!t || [e.tombamento, e.nome, e.descricao, e.usuario].some((x) => x?.toLowerCase().includes(t))));
  }, [q.data, busca, fSetor, fTipo, fEstado]);

  function doExport(kind: "csv" | "xlsx") {
    exportRows(lista.map((e) => ({
      Tombamento: e.tombamento, Nome: e.nome, Descrição: e.descricao ?? "", Usuário: e.usuario ?? "",
      Estado: e.estado, Setor: e.setor_id ? setorMap.get(e.setor_id)?.nome ?? "" : "",
    })), "equipamentos", kind);
  }

  async function remove(e: Equipamento) {
    if (!confirm(`Excluir o tombamento ${e.tombamento}?`)) return;
    const { error } = await db.from("equipamentos").delete().eq("id", e.id);
    if (error) toast.error(error.message); else { toast.success("Excluído"); await logHistorico(null, "Exclusão", `${e.tombamento} · ${e.nome}`); }
  }

  return (
    <div>
      <PageHeader title="Equipamentos" subtitle={q.data ? `${lista.length} de ${q.data.eq.length} tombamentos` : undefined} actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setImportOpen(true)}><Upload />Importar</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="lg"><Download />Exportar</Button></DropdownMenuTrigger>
            <DropdownMenuContent><DropdownMenuItem onClick={() => doExport("csv")}>CSV</DropdownMenuItem><DropdownMenuItem onClick={() => doExport("xlsx")}>Excel (.xlsx)</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
          <Button size="lg" onClick={() => setEdit({ estado: "Bom" })}><Plus />Novo</Button>
        </div>
      } />

      <div className="mb-4 grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-3 text-muted-foreground" size={18} />
          <Input placeholder="Buscar tombamento, descrição, responsável..." value={busca} onChange={(e) => setBusca(e.target.value)} className="h-11 w-full pl-10" />
        </div>
        <Sel value={fSetor} onChange={setFSetor} className="w-full" options={[[ALL, "Todos os setores"], ...(q.data?.se ?? []).map((s) => [s.id, s.nome] as [string, string])]} />
        <Sel value={fTipo} onChange={setFTipo} className="w-full" options={[[ALL, "Todos os tipos"], ...tipos.map((t) => [t, t] as [string, string])]} />
        <Sel value={fEstado} onChange={setFEstado} className="w-full" options={[[ALL, "Todos os estados"], ...ESTADOS.map((t) => [t, t] as [string, string])]} />
      </div>

      {(!q.data && !q.error) ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : lista.length === 0 ? <Empty>Nenhum equipamento encontrado.</Empty> : (
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm md:min-w-[720px]">
            <thead className="hidden bg-muted text-left text-xs uppercase text-muted-foreground md:table-header-group">
              <tr><th className="p-3">Tombamento</th><th className="p-3">Descrição</th><th className="p-3">Setor</th><th className="p-3">Responsável</th><th className="p-3">Estado</th><th className="p-3" /></tr>
            </thead>
            <tbody className="divide-y">
              {lista.slice(0, 500).map((e) => (
                <tr key={e.id} onClick={() => setFicha(e)} className="flex cursor-pointer flex-wrap items-center gap-x-3 p-3 hover:bg-muted/50 md:table-row md:p-0">
                  <td className="font-mono font-semibold md:p-3">{e.tombamento}</td>
                  <td className="w-full md:w-auto md:min-w-0 md:p-3"><span className="block truncate md:max-w-xs lg:max-w-sm">{e.descricao || "—"}</span></td>
                  <td className="text-muted-foreground md:p-3">{e.setor_id ? setorMap.get(e.setor_id)?.sigla || setorMap.get(e.setor_id)?.nome : "Sem setor"}</td>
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
          {lista.length > 500 && <p className="p-3 text-center text-xs text-muted-foreground">Mostrando 500 de {lista.length}. Use a busca para refinar.</p>}
        </div>
      )}

      <EquipamentoDialog value={edit} setores={q.data?.se ?? []} onClose={() => setEdit(null)} />
      <Ficha equip={ficha} setor={ficha?.setor_id ? setorMap.get(ficha.setor_id) : undefined} onClose={() => setFicha(null)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

export function EquipamentoDialog({ value, setores, onClose }: { value: Partial<Equipamento> | null; setores: Setor[]; onClose: () => void }) {
  const [form, setForm] = useState<Partial<Equipamento>>({});
  const [saving, setSaving] = useState(false);
  const v = { ...value, ...form };
  const close = () => { setForm({}); onClose(); };
  async function save() {
    if (!v.tombamento?.trim() || !v.nome?.trim()) return void toast.error("Tombamento e nome são obrigatórios");
    setSaving(true);
    const payload = { tombamento: v.tombamento.trim(), nome: v.nome.trim(), descricao: v.descricao || null, usuario: v.usuario || null, estado: v.estado || "Bom", setor_id: v.setor_id || null, updated_at: new Date().toISOString() };
    const res = value?.id ? await db.from("equipamentos").update(payload).eq("id", value.id).select().single() : await db.from("equipamentos").insert(payload).select().single();
    setSaving(false);
    if (res.error) return void toast.error(res.error.code === "23505" ? "Este tombamento já existe" : res.error.message);
    const nomeSetor = setores.find((s) => s.id === payload.setor_id)?.nome ?? "sem setor";
    if (!value?.id) await logHistorico(res.data.id, "Cadastro", `Setor: ${nomeSetor}`);
    else if (value.setor_id !== payload.setor_id) await logHistorico(res.data.id, "Transferência", `Para ${nomeSetor}`);
    else await logHistorico(res.data.id, "Edição");
    toast.success("Equipamento salvo"); close();
  }
  return (
    <Dialog open={value !== null} onOpenChange={(o) => !o && close()}>
      {/* 🔧 w-[calc(100vw-2rem)] impede que o modal estoure a tela no mobile */}
      <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto sm:w-full">
        <DialogHeader><DialogTitle>{value?.id ? "Editar equipamento" : "Novo equipamento"}</DialogTitle></DialogHeader>
        <div className="min-w-0 space-y-3">
          <div className="space-y-1"><Label>Tombamento</Label><Input className="h-11 w-full font-mono" value={v.tombamento ?? ""} onChange={(e) => setForm({ ...form, tombamento: e.target.value })} /></div>
          <div className="space-y-1"><Label>Nome</Label><Input className="h-11 w-full" value={v.nome ?? ""} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Computador, Cadeira" /></div>
          <div className="space-y-1"><Label>Descrição</Label><Textarea className="w-full min-w-0" value={v.descricao ?? ""} onChange={(e) => setForm({ ...form, descricao: e.target.value })} /></div>
          <div className="space-y-1"><Label>Responsável</Label><Input className="h-11 w-full" value={v.usuario ?? ""} onChange={(e) => setForm({ ...form, usuario: e.target.value })} /></div>
          
          {/* 🔧 grid-cols-1 no mobile para não espremer os selects */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Estado</Label><Sel className="w-full" value={v.estado ?? "Bom"} onChange={(x) => setForm({ ...form, estado: x })} options={ESTADOS.map((t) => [t, t])} /></div>
            <div className="space-y-1"><Label>Setor</Label><Sel className="w-full" value={v.setor_id ?? ""} onChange={(x) => setForm({ ...form, setor_id: x || null })} options={[["", "Sem setor"], ...setores.map((s) => [s.id, s.nome] as [string, string])]} /></div>
          </div>
        </div>
        <DialogFooter className="mt-4 sm:mt-0">
          <Button size="lg" className="w-full sm:w-auto" onClick={save} disabled={saving}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HistoricoList({ equipamentoId }: { equipamentoId: string }) {
  useRealtime(["historico"], [["hist", equipamentoId]]);
  const q = useQuery({
    queryKey: ["hist", equipamentoId],
    queryFn: async () => {
      const { data, error } = await db.from("historico").select("*").eq("equipamento_id", equipamentoId).order("created_at", { ascending: false });
      if (error) throw error; return data as Historico[];
    },
  });
  if ((!q.data && !q.error)) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data!.length) return <p className="text-sm text-muted-foreground">Sem histórico.</p>;
  return (
    <ol className="space-y-3 border-l-2 pl-4">
      {q.data!.map((h) => (
        <li key={h.id} className="text-sm"><div className="font-medium">{h.acao} <span className="text-xs font-normal text-muted-foreground">· {fmtDate(h.created_at)}</span></div>
          <div className="break-words text-muted-foreground">{h.detalhes}{h.usuario_email && ` — ${h.usuario_email}`}</div></li>
      ))}
    </ol>
  );
}

export function Ficha({ equip, setor, onClose }: { equip: Equipamento | null; setor?: Setor | undefined; onClose: () => void }) {
  return (
    <Dialog open={!!equip} onOpenChange={(o) => !o && onClose()}>
      {/* 🔧 Mesma correção de largura aqui */}
      <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto sm:w-full">
        {equip && <>
          <DialogHeader><DialogTitle className="break-words"><span className="font-mono">{equip.tombamento}</span> · {equip.nome}</DialogTitle></DialogHeader>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[["Setor", setor?.nome ?? "Sem setor"], ["Responsável", equip.usuario || "—"], ["Estado", equip.estado], ["Cadastrado em", fmtDate(equip.created_at)]].map(([k, val]) => (
              <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="break-words font-medium">{val}</dd></div>
            ))}
            <div className="col-span-2"><dt className="text-xs text-muted-foreground">Descrição</dt><dd className="break-words">{equip.descricao || "—"}</dd></div>
          </dl>
          <h3 className="mt-2 font-semibold">Histórico</h3>
          <HistoricoList equipamentoId={equip.id} />
        </>}
      </DialogContent>
    </Dialog>
  );
}