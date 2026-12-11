import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, useEffect } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { db, fetchAll, useRealtime, type Equipamento, type Setor } from "@/lib/patrimonio";
import { Empty, ErrorBox, Loading, PageHeader } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PaginationControls } from "@/components/ui/pagination-controls";

export const Route = createFileRoute("/_authenticated/setores")({
  head: () => ({ meta: [{ title: "Setores" }, { name: "description", content: "Cadastro de setores e quantidade de equipamentos." }] }),
  component: Setores,
});

const ITEMS_PER_PAGE = 12;
const norm = (s?: string | null) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Setores() {
  useRealtime(["setores", "equipamentos"], [["setores-page"]]);
  const q = useQuery({
    queryKey: ["setores-page"],
    queryFn: async () => ({ se: await fetchAll<Setor>("setores", "nome"), eq: await fetchAll<Equipamento>("equipamentos") }),
  });
  const [edit, setEdit] = useState<Partial<Setor> | null>(null);
  const [busca, setBusca] = useState("");
  const [page, setPage] = useState(1);

  const setoresFiltrados = useMemo(() => {
    const lista = q.data?.se ?? [];
    const t = norm(busca).trim();
    if (!t) return lista;
    return lista.filter((s) => norm(s.nome).includes(t) || norm(s.sigla).includes(t) || norm(s.responsavel).includes(t));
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

  async function remove(s: Setor) {
    if (!confirm(`Excluir o setor "${s.nome}"? Os equipamentos ficarão sem setor.`)) return;
    const { error } = await db.from("setores").delete().eq("id", s.id);
    error ? toast.error(error.message) : toast.success("Setor excluído");
  }

  return (
    <div className="w-full">
      <PageHeader title="Setores" subtitle={temDados && filtrando ? `${setoresFiltrados.length} de ${q.data!.se.length} setores` : "Unidades e responsáveis"} actions={
        <div className="flex w-full justify-end sm:w-auto">
          <Button size="lg" onClick={() => setEdit({})} className="w-full sm:w-auto"><Plus />Novo setor</Button>
        </div>
      } />

      {(!q.data && !q.error) ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !temDados ? <Empty>Nenhum setor cadastrado.</Empty> : (
        <>
          <div className="relative mb-4 w-full max-w-md">
            <Search className="absolute left-3 top-3 text-muted-foreground" size={18} aria-hidden />
            <Input placeholder="Buscar por nome, sigla ou responsável..." value={busca} onChange={(e) => setBusca(e.target.value)} className="h-11 w-full pl-10 pr-10" autoComplete="off" />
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
              <div className="grid grid-cols-1 min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {paginatedSetores.map((s) => {
                  const n = q.data!.eq.filter((e) => e.setor_id === s.id).length;
                  return (
                    <div key={s.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="break-words font-semibold leading-tight">{s.nome}</div>
                          <div className="break-words text-sm text-muted-foreground mt-1">{s.sigla || "—"} · {s.responsavel || "Sem responsável"}</div>
                        </div>
                        <div className="shrink-0 rounded-lg bg-accent px-3 py-1 text-sm font-semibold tabular-nums text-accent-foreground">{n}</div>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => setEdit(s)}><Pencil />Editar</Button>
                        <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove(s)}><Trash2 />Excluir</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <PaginationControls page={page} totalPages={totalPages} onPageChange={handlePageChange} />
            </>
          )}
        </>
      )}

      <SetorDialog value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function SetorDialog({ value, onClose }: { value: Partial<Setor> | null; onClose: () => void }) {
  const [form, setForm] = useState<Partial<Setor>>({});
  const [saving, setSaving] = useState(false);
  const open = value !== null;
  const v = { ...value, ...form };
  
  async function save() {
    if (!v.nome?.trim()) return void toast.error("Informe o nome");
    setSaving(true);
    const payload = { nome: v.nome.trim(), sigla: v.sigla || null, responsavel: v.responsavel || null };
    
    const { error } = value?.id ? await db.from("setores").update(payload).eq("id", value.id) : await db.from("setores").insert(payload);
    
    // 🔧 Se o setor foi editado e o responsável mudou, atualiza todos os equipamentos dele.
    if (!error && value?.id && value.responsavel !== payload.responsavel) {
      await db.from("equipamentos").update({ usuario: payload.responsavel, updated_at: new Date().toISOString() }).eq("setor_id", value.id);
    }

    setSaving(false);
    if (error) return void toast.error(error.code === "23505" ? "Já existe um setor com esse nome" : error.message);
    toast.success("Setor salvo"); setForm({}); onClose();
  }
  
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setForm({}); onClose(); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{value?.id ? "Editar setor" : "Novo setor"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {(["nome", "sigla", "responsavel"] as const).map((k) => (
            <div key={k} className="space-y-1"><Label className="capitalize">{k === "responsavel" ? "Responsável" : k}</Label>
              <Input className="h-11" value={(v[k] as string) ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></div>
          ))}
        </div>
        <DialogFooter><Button size="lg" onClick={save} disabled={saving}>Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}