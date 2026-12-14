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
const ALL = "__all";
const norm = (s?: string | null) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Setores() {
  useRealtime(["setores", "equipamentos"], [["setores-page"]]);
  const q = useQuery({
    queryKey: ["setores-page"],
    queryFn: async () => ({ se: await fetchAll<Setor>("setores", "nome"), eq: await fetchAll<Equipamento>("equipamentos") }),
  });
  const [edit, setEdit] = useState<Partial<Setor> | null>(null);
  const [busca, setBusca] = useState("");
  const [fDiretoria, setFDiretoria] = useState(ALL);
  const [page, setPage] = useState(1);

  const diretorias = useMemo(() => {
    const set = new Set((q.data?.se ?? []).map((s) => s.diretoria).filter((d): d is string => !!d && d.trim().length > 0));
    return Array.from(set).sort();
  }, [q.data]);

  const setoresFiltrados = useMemo(() => {
    const lista = q.data?.se ?? [];
    const t = norm(busca).trim();
    return lista.filter((s) => {
      if (fDiretoria !== ALL && s.diretoria !== fDiretoria) return false;
      if (t && !norm(s.nome).includes(t) && !norm(s.sigla).includes(t) && !norm(s.responsavel).includes(t) && !norm(s.diretoria).includes(t)) return false;
      return true;
    });
  }, [q.data, busca, fDiretoria]);

  useEffect(() => { setPage(1); }, [busca, fDiretoria]);

  const totalPages = Math.ceil(setoresFiltrados.length / ITEMS_PER_PAGE);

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
  const filtrando = busca.trim().length > 0 || fDiretoria !== ALL;

  async function remove(s: Setor) {
    if (!confirm(`Excluir o setor "${s.nome}"? Os equipamentos ficarão sem setor.`)) return;
    const { error } = await db.from("setores").delete().eq("id", s.id);
    error ? toast.error(error.message) : toast.success("Setor excluído");
  }

  return (
    <div className="w-full">
      <PageHeader
        title="Setores"
        subtitle={temDados && filtrando ? `${setoresFiltrados.length} de ${q.data!.se.length} setores` : "Unidades e responsáveis"}
        actions={
          <div className="flex w-full justify-end sm:w-auto">
            <Button size="lg" onClick={() => setEdit({})} className="w-full sm:w-auto"><Plus />Novo setor</Button>
          </div>
        }
      />

      {(!q.data && !q.error) ? <Loading /> : q.error ? <ErrorBox error={q.error} /> : !temDados ? <Empty>Nenhum setor cadastrado.</Empty> : (
        <>
          {/* 🔧 Busca */}
          <div className="relative mb-3 w-full max-w-md">
            <Search className="absolute left-3 top-3 text-muted-foreground" size={18} aria-hidden />
            <Input
              placeholder="Buscar por nome, sigla, responsável ou diretoria..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="h-11 w-full pl-10 pr-10"
              autoComplete="off"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca("")}
                className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Limpar busca"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* 🔧 Chips de diretoria (scroll horizontal no mobile) */}
          {diretorias.length > 0 && (
            <div
              role="tablist"
              aria-label="Filtrar por diretoria"
              className="mb-4 -mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={fDiretoria === ALL}
                onClick={() => setFDiretoria(ALL)}
                className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  fDiretoria === ALL
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                }`}
              >
                Todas
                <span className="ml-1 opacity-70">({q.data!.se.length})</span>
              </button>
              {diretorias.map((d) => {
                const count = q.data!.se.filter((s) => s.diretoria === d).length;
                const ativo = fDiretoria === d;
                return (
                  <button
                    key={d}
                    type="button"
                    role="tab"
                    aria-selected={ativo}
                    onClick={() => setFDiretoria(d)}
                    className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      ativo
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-input bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    }`}
                  >
                    {d}
                    <span className="ml-1 opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>
          )}

          {setoresFiltrados.length === 0 ? (
            <Empty>Nenhum setor encontrado com os filtros atuais.</Empty>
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
                          <div className="break-words text-sm text-muted-foreground mt-1">
                            {s.sigla || "—"} · {s.responsavel || "Sem responsável"}
                          </div>
                          {s.diretoria && (
                            <div className="mt-2">
                              <span className="inline-block rounded-md bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary-foreground">
                                {s.diretoria}
                              </span>
                            </div>
                          )}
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

      <SetorDialog value={edit} diretorias={diretorias} onClose={() => setEdit(null)} />
    </div>
  );
}

function SetorDialog({
  value,
  diretorias,
  onClose,
}: {
  value: Partial<Setor> | null;
  diretorias: string[];
  onClose: () => void;
}) {
  const [form, setForm] = useState<Partial<Setor>>({});
  const [saving, setSaving] = useState(false);
  const open = value !== null;
  const v = { ...value, ...form };

  async function save() {
    if (!v.nome?.trim()) return void toast.error("Informe o nome");
    setSaving(true);
    const payload = {
      nome: v.nome.trim(),
      sigla: v.sigla || null,
      responsavel: v.responsavel || null,
      diretoria: v.diretoria?.trim() || null,
    };
    const { error } = value?.id
      ? await db.from("setores").update(payload).eq("id", value.id)
      : await db.from("setores").insert(payload);
    setSaving(false);
    if (error) return void toast.error(error.code === "23505" ? "Já existe um setor com esse nome" : error.message);
    toast.success("Setor salvo");
    setForm({});
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setForm({}); onClose(); } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{value?.id ? "Editar setor" : "Novo setor"}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Nome</Label>
            <Input className="h-11" value={(v.nome as string) ?? ""} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Sigla</Label>
            <Input className="h-11" value={(v.sigla as string) ?? ""} onChange={(e) => setForm({ ...form, sigla: e.target.value })} />
          </div>

          <div className="space-y-1">
            <Label>Diretoria</Label>
            <Input
              className="h-11"
              list="lista-diretorias"
              placeholder="Ex.: DIT, DAF, DTO... (digite para autocompletar)"
              autoComplete="off"
              value={(v.diretoria as string) ?? ""}
              onChange={(e) => setForm({ ...form, diretoria: e.target.value })}
            />
            <datalist id="lista-diretorias">
              {diretorias.map((d) => <option key={d} value={d} />)}
            </datalist>
            <p className="text-[11px] text-muted-foreground">
              Comece a digitar para ver as diretorias já cadastradas.
            </p>
          </div>

          <div className="space-y-1">
            <Label>Responsável</Label>
            <Input className="h-11" value={(v.responsavel as string) ?? ""} onChange={(e) => setForm({ ...form, responsavel: e.target.value })} />
          </div>
        </div>
        <DialogFooter><Button size="lg" onClick={save} disabled={saving}>Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}