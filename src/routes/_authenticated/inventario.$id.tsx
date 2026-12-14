import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Camera, Check, ChevronDown, ImageIcon, Keyboard, CheckCircle2, Download, Flag, PackagePlus, RotateCcw, ScanLine, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { db, exportRows, fetchAll, fmtDate, feedback, logHistorico, useRealtime, type Equipamento, type Inventario, type InventarioItem, type Setor } from "@/lib/patrimonio";
import { decodeFile, normalizarCodigo } from "@/lib/barcode";
import { CameraScanner } from "@/components/CameraScanner";
import { ErrorBox, Loading } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EquipamentoDialog, Ficha, HistoricoList } from "./equipamentos";

export const Route = createFileRoute("/_authenticated/inventario/$id")({
  head: () => ({ meta: [{ title: "Conferência de inventário" }, { name: "description", content: "Leitura de tombamentos e progresso do inventário do setor." }, { property: "og:title", content: "Conferência de inventário — Controle de Patrimônio" }, { property: "og:description", content: "Leitura de tombamentos e progresso do inventário do setor." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: InventarioSetor,
});

type Metodo = "Pistola" | "Digitado" | "Câmera" | "Foto" | "OCR" | "Lista";

type Scan = { lido: string } & (
  | { kind: "ok"; equip: Equipamento; repetido: boolean; transferido?: boolean }
  | { kind: "outro"; equip: Equipamento; setorAtual?: Setor | undefined }
  | { kind: "nao"; codigo: string }
  | { kind: "escolha"; opcoes: Equipamento[] });

type ConfirmKind = "finalizar" | "reiniciar" | null;

function InventarioSetor() {
  const { id } = Route.useParams();
  const key = ["inv", id];
  useRealtime(["inventario_itens", "equipamentos", "inventarios", "setores"], [key]);
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data: inv, error } = await db.from("inventarios").select("*").eq("id", id).single();
      if (error) throw error;
      const [setores, equipamentos, itens] = await Promise.all([
        fetchAll<Setor>("setores", "nome"),
        (async () => { const r = await db.from("equipamentos").select("*").eq("setor_id", inv.setor_id).order("tombamento").limit(10000); if (r.error) throw r.error; return r.data as Equipamento[]; })(),
        (async () => { const r = await db.from("inventario_itens").select("*").eq("inventario_id", id).limit(10000); if (r.error) throw r.error; return r.data as InventarioItem[]; })(),
      ]);
      return { inv: inv as Inventario, setores, equipamentos, itens };
    },
  });

  const [codigo, setCodigo] = useState("");
  const [filtro, setFiltro] = useState<"todos" | "ok" | "falta">("todos");
  const [scan, setScan] = useState<Scan | null>(null);
  const [camera, setCamera] = useState(false);
  const [novo, setNovo] = useState<Partial<Equipamento> | null>(null);
  const [relatorio, setRelatorio] = useState(false);
  const [destino, setDestino] = useState("");
  const [teclado, setTeclado] = useState(false);
  const [confirmar, setConfirmar] = useState<ConfirmKind>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const ultimaRef = useRef({ c: "", at: 0 });
  const [ultimo, setUltimo] = useState<{ bruto: string; metodo: Metodo; resultado: string; tom: "ok" | "warn" | "err" } | null>(null);
  const [ficha, setFicha] = useState<Equipamento | null>(null);

  const d = q.data;
  const setor = d?.setores.find((s) => s.id === d.inv.setor_id);
  const conferidos = useMemo(() => new Set(d?.itens.map((i) => i.equipamento_id)), [d]);
  const total = d?.equipamentos.length ?? 0;
  const feitos = d ? d.equipamentos.filter((e) => conferidos.has(e.id)).length : 0;
  const pct = total ? Math.round((feitos / total) * 100) : 0;
  const finalizado = !!d?.inv.finalizado_em;
  const lista = (d?.equipamentos ?? []).filter((e) => filtro === "todos" || (filtro === "ok") === conferidos.has(e.id));

  useEffect(() => {
  if (camera || novo || relatorio || confirmar || ficha || (scan && scan.kind !== "ok")) return;
  const t = setInterval(() => { if (document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "SELECT") inputRef.current?.focus(); }, 800);
  return () => clearInterval(t);
}, [camera, novo, relatorio, confirmar, ficha, scan]);

  async function conferir(e: Equipamento, transferido = false) {
    const { error } = await db.from("inventario_itens").upsert({ inventario_id: id, equipamento_id: e.id, transferido }, { onConflict: "inventario_id,equipamento_id" });
    if (error && error.code !== "23505") throw error;
    if (!error) await logHistorico(e.id, "Conferido no inventário", `Setor: ${setor?.nome}`);
    q.refetch();
    return !error;
  }

  async function avaliar(e: Equipamento, lido: string, metodo: Metodo) {
    if (!d) return;
    if (e.setor_id !== d.inv.setor_id) {
      feedback(false); setDestino(d.inv.setor_id);
      const sa = d.setores.find((s) => s.id === e.setor_id);
      setUltimo({ bruto: lido, metodo, resultado: `Pertence ao setor ${sa?.nome ?? "(sem setor)"}`, tom: "warn" });
      setScan({ lido, kind: "outro", equip: e, setorAtual: sa });
      return;
    }
    const ja = conferidos.has(e.id);
    if (!ja) { await conferir(e); feedback(true); } else feedback(false);
    setUltimo({ bruto: lido, metodo, resultado: ja ? `Já conferido · ${e.tombamento}` : `Encontrado · ${e.tombamento}`, tom: ja ? "warn" : "ok" });
    setScan({ lido, kind: "ok", equip: e, repetido: ja });
    setTimeout(() => document.getElementById(`item-${e.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
  }

  async function processarLeitura(raw: string, metodo: Metodo = "Digitado") {
    const lido = raw.trim();
    const c = normalizarCodigo(raw);
    if (!c || !d) return;
    const now = Date.now();
    if (c === ultimaRef.current.c && now - ultimaRef.current.at < 2000) return;
    ultimaRef.current = { c, at: now };
    if (finalizado) { setUltimo({ bruto: lido, metodo, resultado: "Inventário finalizado", tom: "err" }); return void toast.error("Este inventário já foi finalizado"); }
    if (busy.current) return;
    busy.current = true;
    try {
      const { data, error } = await db.from("equipamentos").select("*").eq("tombamento_normalizado", c).limit(1);
      if (error) throw error;
      let e = data?.[0] as Equipamento | undefined;
      if (!e) {
        const r = await db.from("equipamentos").select("*").ilike("tombamento_normalizado", `%${c}%`).order("tombamento").limit(30);
        if (r.error) throw r.error;
        const op = (r.data ?? []) as Equipamento[];
        if (op.length > 1) { feedback(false); setUltimo({ bruto: lido, metodo, resultado: `${op.length} parecidos — escolha`, tom: "warn" }); setScan({ lido, kind: "escolha", opcoes: op }); return; }
        e = op[0];
      }
      if (!e) { feedback(false); setUltimo({ bruto: lido, metodo, resultado: "Tombamento não cadastrado", tom: "err" }); setScan({ lido, kind: "nao", codigo: lido }); return; }
      await avaliar(e, lido, metodo);
    } catch (err: any) {
      feedback(false); setUltimo({ bruto: lido, metodo, resultado: "Erro: " + err.message, tom: "err" }); toast.error("Erro: " + err.message);
    } finally { busy.current = false; }
  }

  const procRef = useRef(processarLeitura);
  procRef.current = processarLeitura;
  useEffect(() => {
    let buf = "", last = 0;
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t === inputRef.current) return; 
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const now = performance.now();
      if (now - last > 100) buf = "";
      last = now;
      if (ev.key === "Enter" || ev.key === "Tab") {
        if (buf.length >= 4) { ev.preventDefault(); ev.stopPropagation(); procRef.current(buf, "Pistola"); }
        buf = ""; return;
      }
      if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { buf += ev.key; ev.preventDefault(); ev.stopPropagation(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  async function fotoEtiqueta(file?: File) {
    if (!file) return;
    try {
      const code = await decodeFile(file);
      if (!code) { feedback(false); setUltimo({ bruto: "—", metodo: "Foto", resultado: "Não foi possível ler a foto", tom: "err" }); toast.error("Não foi possível ler o código na foto. Tente aproximar e evitar reflexo."); return; }
      processarLeitura(code, "Foto");
    } catch (err: any) { toast.error("Erro ao ler a foto: " + err.message); }
  }

    async function transferir() {
    if (scan?.kind !== "outro" || !d) return;
    const alvo = d.setores.find((s) => s.id === destino);
    
    const { error } = await db.from("equipamentos").update({ 
      setor_id: destino, 
      usuario: alvo?.responsavel || null,
      updated_at: new Date().toISOString() 
    }).eq("id", scan.equip.id);
    
    if (error) return void toast.error(error.message);
    
    await logHistorico(scan.equip.id, "Transferência", `De ${scan.setorAtual?.nome ?? "sem setor"} para ${alvo?.nome}. Responsável: ${alvo?.responsavel || "Não informado"}`);
    
    const e = { ...scan.equip, setor_id: destino, usuario: alvo?.responsavel || null };
    if (destino === d.inv.setor_id) {
      await conferir(e, true); feedback(true);
      setUltimo({ bruto: scan.lido, metodo: "Lista", resultado: `Transferido e conferido · ${e.tombamento}`, tom: "ok" });
      setScan({ lido: scan.lido, kind: "ok", equip: e, repetido: false });
      setTimeout(() => document.getElementById(`item-${e.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
    } else {
      toast.success(`Transferido para ${alvo?.nome}`);
      setScan(null);
    }
  }

  async function finalizar() {
    setConfirmar(null);
    const { error } = await db.from("inventarios").update({ finalizado_em: new Date().toISOString() }).eq("id", id);
    if (error) return void toast.error(error.message);
    toast.success("Inventário finalizado");
    await q.refetch();
    setRelatorio(true);
  }

  async function reiniciar() {
    setConfirmar(null);
    setScan(null);
    setUltimo(null);
    ultimaRef.current = { c: "", at: 0 };

    const { error } = await db.from("inventario_itens").delete().eq("inventario_id", id);
    if (error) return void toast.error(error.message);

    const { error: e2 } = await db.from("inventarios").update({ iniciado_em: new Date().toISOString(), finalizado_em: null }).eq("id", id);
    if (e2) return void toast.error(e2.message);

    const { data: u } = await supabase.auth.getUser();
    await db.from("historico").insert({
      acao: "Inventário reiniciado",
      detalhes: setor?.nome ?? null,
      usuario_email: u.user?.email ?? null,
    });

    toast.success("Inventário reiniciado");
    await q.refetch();
  }

    function exportar(kind: "csv" | "xlsx") {
      if (!d) return;
      const transf = new Set(d.itens.filter((i) => i.transferido).map((i) => i.equipamento_id));
      exportRows(d.equipamentos.map((e) => ({
        Tombamento: e.tombamento,
        Descrição: e.descricao ?? "",
        Estado: e.estado,
        Usuário: e.usuario ?? "",
        Situação: conferidos.has(e.id) ? (transf.has(e.id) ? "Conferido (transferido)" : "Conferido") : "Faltante",
      })), `inventario-${setor?.sigla || setor?.nome || id}`, kind);
    }

  if ((!q.data && !q.error)) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const completo = pct === 100 && total > 0;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link to="/inventario" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft size={16} />Setores
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setConfirmar("reiniciar")} className="text-destructive hover:text-destructive">
            <RotateCcw /><span className="hidden sm:inline">Reiniciar</span>
          </Button>
          {finalizado ? (
            <Button variant="outline" onClick={() => setRelatorio(true)}>Ver relatório</Button>
          ) : (
            <Button variant="outline" onClick={() => setConfirmar("finalizar")}>
              <Flag /><span className="hidden sm:inline">Finalizar</span>
            </Button>
          )}
        </div>
      </div>

      <div className="sticky top-14 z-20 -mx-4 bg-background px-4 pb-3 pt-1 md:top-0 md:mx-0 md:px-0">
        <div className={`rounded-2xl border p-5 transition-colors ${completo ? "border-success bg-success-soft" : "bg-card"}`}>
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0"><h1 className="truncate text-xl font-semibold md:text-2xl">{setor?.nome}</h1>
              <p className="text-sm text-muted-foreground">{finalizado ? `Finalizado em ${fmtDate(d!.inv.finalizado_em)}` : `Iniciado em ${fmtDate(d!.inv.iniciado_em)}`}</p></div>
            <div className="text-right"><div className={`text-4xl font-bold tabular-nums ${completo ? "text-success" : ""}`}>{pct}%</div>
              <div className="text-sm tabular-nums text-muted-foreground">{feitos} / {total}</div></div>
          </div>
          <div className="mt-3 h-5 overflow-hidden rounded-full bg-muted">
            <div className={`h-full rounded-full transition-all duration-500 ${completo ? "bg-success" : "bg-primary"}`} style={{ width: `${pct}%` }} />
          </div>
          {completo && <div className="mt-2 flex items-center gap-1 text-sm font-medium text-success"><CheckCircle2 size={16} />Todos os itens conferidos!</div>}
        </div>

        {!finalizado && (
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); processarLeitura(codigo, "Digitado"); setCodigo(""); }}>
            <div className="relative flex-1"><ScanLine className="absolute left-3 top-3.5 text-muted-foreground" size={20} />
              <Input ref={inputRef} autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value)} inputMode={teclado ? "text" : "none"} placeholder="Digitar ou bipar tombamento" className="h-12 pl-11 font-mono text-lg" /></div>
            <Button type="button" size="lg" className="h-12" onClick={() => setCamera(true)}><Camera /><span className="hidden sm:inline">Abrir câmera</span></Button>
            <label className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium">
              <ImageIcon size={18} /><span className="hidden sm:inline">Foto da etiqueta</span>
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { fotoEtiqueta(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </form>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-1 font-medium text-success"><ScanLine size={14} />Pistola pronta</span>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-medium ${camera ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}><Camera size={14} />Câmera {camera ? "ligada" : "desligada"}</span>
          <button type="button" onClick={() => { setTeclado(!teclado); setTimeout(() => inputRef.current?.focus(), 50); }} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-medium ${teclado ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Keyboard size={14} />Teclado do celular</button>
        </div>
        <div className={`mt-2 rounded-xl border-2 px-3 py-2 text-sm ${!ultimo ? "bg-card" : ultimo.tom === "ok" ? "border-success bg-success-soft" : ultimo.tom === "warn" ? "border-warning bg-warning-soft" : "border-destructive bg-destructive/10"}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span>Último código lido: <span className="font-mono font-semibold">{ultimo?.bruto ?? "—"}</span></span>
            {ultimo && <span className="text-xs text-muted-foreground">{ultimo.metodo === "OCR" ? "Lido por OCR" : `via ${ultimo.metodo}`}</span>}
          </div>
          {ultimo && <div className="font-semibold">{ultimo.resultado}</div>}
        </div>
      </div>

      {scan && scan.kind === "ok" && (
        <ScanCard
          scan={scan}
          setor={setor}
          setores={d!.setores}
          destino={destino}
          setDestino={setDestino}
          onTransfer={transferir}
          onEscolher={(e) => avaliar(e, scan.lido, "Lista")}
          onCadastrar={(c) => { setScan(null); setNovo({ tombamento: c, setor_id: d!.inv.setor_id, estado: "Bom" }); }}
          onClose={() => setScan(null)}
        />
      )}

      {scan && scan.kind !== "ok" && (
        <Dialog open onOpenChange={(o) => { if (!o) setScan(null); }}>
          <DialogContent className="z-[100] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto sm:w-full">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {scan.kind === "nao" && (<><AlertTriangle className="text-destructive" size={20} />Tombamento não cadastrado</>)}
                {scan.kind === "outro" && (<><AlertTriangle className="text-warning-foreground" size={20} />Equipamento de outro setor</>)}
                {scan.kind === "escolha" && (<><ScanLine className="text-primary" size={20} />Escolha o equipamento</>)}
              </DialogTitle>
            </DialogHeader>
            <ScanCard
              scan={scan}
              inDialog
              setor={setor}
              setores={d!.setores}
              destino={destino}
              setDestino={setDestino}
              onTransfer={transferir}
              onEscolher={(e) => avaliar(e, scan.lido, "Lista")}
              onCadastrar={(c) => { setScan(null); setNovo({ tombamento: c, setor_id: d!.inv.setor_id, estado: "Bom" }); }}
              onClose={() => setScan(null)}
            />
          </DialogContent>
        </Dialog>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border bg-card p-1">
          {([["todos", "Todos"], ["ok", "Conferidos"], ["falta", "Faltando"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFiltro(k)} className={`rounded-lg px-4 py-2 text-sm ${filtro === k ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{l}</button>
          ))}
        </div>
        <span className="rounded-lg bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-foreground">Faltam {total - feitos}</span>
      </div>

      <ul className="mt-3 divide-y overflow-hidden rounded-2xl border bg-card">
        {lista.map((e) => {
          const ok = conferidos.has(e.id);
          return (
            <li
              key={e.id}
              id={`item-${e.id}`}
              onClick={() => setFicha(e)}
              className={`flex cursor-pointer items-center gap-3 p-3 transition-colors hover:bg-muted/50 ${ok ? "bg-success-soft/60" : ""}`}
            >
              <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border-2 ${ok ? "border-success bg-success text-success-foreground" : "border-pending"}`}>{ok && <Check size={18} strokeWidth={3} />}</div>
              <div className="min-w-0 flex-1"><div className="font-mono text-sm font-semibold">{e.tombamento}</div><div className="truncate text-sm text-muted-foreground">{e.descricao || e.nome}{e.usuario && ` · ${e.usuario}`}</div></div>
              {!ok && !finalizado && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(ev) => { ev.stopPropagation(); ultimaRef.current = { c: "", at: 0 }; processarLeitura(e.tombamento, "Lista"); }}
                >
                  Conferir
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      {camera && (
        <CameraScanner
          paused={!!scan && scan.kind !== "ok"}
          onClose={() => setCamera(false)}
          onCode={(c, ocr) => {
            setCodigo(c);
            setTimeout(() => {
              processarLeitura(c, ocr ? "OCR" : "Câmera");
              setCodigo("");
            }, 150);
          }}
        />
      )}
      <EquipamentoDialog value={novo} setores={d!.setores} onClose={() => { setNovo(null); setScan(null); }} />

      {/* 🔧 Ficha de detalhe do equipamento aberta ao clicar na linha da lista */}
      <Ficha
        equip={ficha}
        setor={ficha?.setor_id ? d!.setores.find((s) => s.id === ficha.setor_id) : undefined}
        onClose={() => setFicha(null)}
      />

      <Dialog open={relatorio} onOpenChange={setRelatorio}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-lg sm:w-full">
          <DialogHeader><DialogTitle>Relatório — {setor?.nome}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-success-soft p-3"><div className="text-2xl font-semibold">{feitos}</div><div className="text-xs">Conferidos</div></div>
            <div className="rounded-xl bg-destructive/10 p-3"><div className="text-2xl font-semibold">{total - feitos}</div><div className="text-xs">Faltantes</div></div>
            <div className="rounded-xl bg-warning-soft p-3"><div className="text-2xl font-semibold">{d!.itens.filter((i) => i.transferido).length}</div><div className="text-xs">Transferidos</div></div>
          </div>
          <div className="max-h-56 overflow-y-auto text-sm">
            <div className="mb-1 font-semibold">Faltantes</div>
            {d!.equipamentos.filter((e) => !conferidos.has(e.id)).map((e) => <div key={e.id} className="py-1"><span className="font-mono">{e.tombamento}</span> · {e.descricao || e.nome}</div>)}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => exportar("csv")}><Download />CSV</Button>
            <Button onClick={() => exportar("xlsx")}><Download />Excel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmar === "finalizar"} onOpenChange={(o) => { if (!o) setConfirmar(null); }}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-lg sm:w-full">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Flag size={20} className="text-primary" /> Finalizar inventário?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {total - feitos > 0
                ? <>Ainda faltam <strong>{total - feitos} de {total}</strong> itens serem conferidos. Após finalizar, não será possível continuar a conferência sem reiniciar o inventário.</>
                : <>Todos os <strong>{total}</strong> itens foram conferidos. O inventário será encerrado e ficará disponível para exportação de relatório.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={finalizar}>Finalizar inventário</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmar === "reiniciar"} onOpenChange={(o) => { if (!o) setConfirmar(null); }}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-lg sm:w-full">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle size={20} className="text-destructive" /> Reiniciar inventário?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {feitos > 0
                ? <>As <strong>{feitos} conferências</strong> feitas até agora serão <strong>apagadas</strong> e a contagem voltará a zero. Esta ação não pode ser desfeita.</>
                : <>A contagem será zerada e a data de início será atualizada. Nenhuma conferência foi feita ainda, então não há dados a perder.</>}
              {finalizado && <> O inventário será <strong>reaberto</strong> para nova conferência.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={reiniciar} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Reiniciar inventário
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function SetorCombobox({ setores, value, onChange }: { setores: Setor[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  const selected = setores.find(s => s.id === value);
  const filtered = setores.filter(s => s.nome.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={ref} className="relative w-full">
      <Button type="button" variant="outline" className="w-full justify-between font-normal" onClick={() => { setOpen(!open); setSearch(""); }}>
        <span className="truncate">{selected ? selected.nome : "Selecione um setor..."}</span>
        <ChevronDown size={16} className="shrink-0 text-muted-foreground" />
      </Button>
      {open && (
        <div className="absolute z-[110] mt-1 w-full rounded-md border bg-popover shadow-md">
          <div className="p-2 border-b">
            <Input placeholder="Pesquisar setor..." value={search} onChange={e => setSearch(e.target.value)} autoFocus className="h-8" />
          </div>
          <div className="max-h-60 overflow-y-auto p-1">
            {filtered.map(s => (
              <button key={s.id} type="button" onClick={() => { onChange(s.id); setOpen(false); }} className="w-full text-left px-2 py-1.5 text-sm hover:bg-accent rounded-sm truncate">
                {s.nome}
              </button>
            ))}
            {filtered.length === 0 && <p className="text-center text-sm text-muted-foreground py-2">Nenhum setor encontrado.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function ScanCard({ scan, inDialog = false, setor, setores, destino, setDestino, onTransfer, onEscolher, onCadastrar, onClose }: {
  scan: Scan; inDialog?: boolean;
  setor?: Setor | undefined; setores: Setor[]; destino: string; setDestino: (v: string) => void;
  onTransfer: () => void; onEscolher: (e: Equipamento) => void; onCadastrar: (c: string) => void; onClose: () => void;
}) {
  const tone = scan.kind === "escolha" ? "border-primary bg-card" : scan.kind === "ok" ? (scan.repetido ? "border-warning bg-warning-soft" : "border-success bg-success-soft") : scan.kind === "outro" ? "border-warning bg-warning-soft" : "border-destructive bg-destructive/10";

  const conteudo = (
    <>
      <div className="mb-2 text-xs text-muted-foreground">Código lido: <span className="font-mono font-semibold text-foreground">{scan.lido}</span></div>

      {scan.kind === "escolha" ? (
        <div>
          {!inDialog && <div className="font-semibold">Vários equipamentos parecidos — escolha o correto:</div>}
          <div className="mt-2 max-h-64 divide-y overflow-y-auto rounded-xl border bg-card">
            {scan.opcoes.map((o) => (
              <button key={o.id} onClick={() => onEscolher(o)} className="block w-full p-3 text-left hover:bg-muted">
                <span className="font-mono font-semibold">{o.tombamento}</span> <span className="text-sm text-muted-foreground">· {o.descricao || o.nome}</span>
              </button>
            ))}
          </div>
        </div>
      ) : scan.kind === "nao" ? (
        <div>
          {!inDialog && (
            <div className="flex items-center gap-2 font-semibold text-destructive"><AlertTriangle size={20} />Tombamento não cadastrado</div>
          )}
          <p className={inDialog ? "text-sm" : "mt-1 text-sm"}>
            O tombamento <span className="font-mono font-semibold">{scan.codigo}</span> não existe no sistema.
          </p>
          <Button className="mt-3 w-full sm:w-auto" size="lg" onClick={() => onCadastrar(scan.codigo)}><PackagePlus />Cadastrar equipamento</Button>
        </div>
      ) : (
        <div>
          {!inDialog && (
            scan.kind === "ok" ? (
              scan.repetido
                ? <div className="flex items-center gap-2 font-semibold text-warning-foreground"><AlertTriangle size={20} />Já conferido</div>
                : <div className="flex items-center gap-2 font-semibold text-success"><CheckCircle2 size={20} />Conferido!</div>
            ) : (
              <div className="flex items-center gap-2 font-semibold text-warning-foreground"><AlertTriangle size={20} />Este equipamento pertence ao setor {scan.setorAtual?.nome ?? "(sem setor)"}</div>
            )
          )}
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><div className="text-xs text-muted-foreground">Tombamento</div><div className="font-mono font-semibold">{scan.equip.tombamento}</div></div>
            {/* 🔧 ALTERADO: Nome -> Descrição */}
            <div><div className="text-xs text-muted-foreground">Descrição</div><div className="font-medium">{scan.equip.descricao || "—"}</div></div>
            <div><div className="text-xs text-muted-foreground">Setor</div><div className="font-medium">{scan.kind === "ok" ? setor?.nome : scan.setorAtual?.nome ?? "—"}</div></div>
            <div><div className="text-xs text-muted-foreground">Usuário</div><div className="font-medium">{scan.equip.usuario || "—"}</div></div>
          </div>
          
          {scan.kind === "outro" && (
            <div className="mt-4 space-y-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Destino da transferência:</label>
                <SetorCombobox setores={setores} value={destino} onChange={setDestino} />
              </div>
              <Button size="lg" className="w-full h-12" onClick={onTransfer}>
                {destino === setor?.id ? "Transferir para este setor" : "Transferir"}
              </Button>
            </div>
          )}
          <details className="mt-3"><summary className="cursor-pointer text-sm font-medium">Histórico do item</summary><div className="mt-2"><HistoricoList equipamentoId={scan.equip.id} /></div></details>
        </div>
      )}
    </>
  );

  return inDialog
    ? <div className="space-y-1">{conteudo}</div>
    : (
      <div className={`relative mt-3 rounded-2xl border-2 p-4 animate-pop ${tone}`}>
        <button onClick={onClose} className="absolute right-3 top-3 text-muted-foreground" aria-label="Fechar"><X size={18} /></button>
        {conteudo}
      </div>
    );
}