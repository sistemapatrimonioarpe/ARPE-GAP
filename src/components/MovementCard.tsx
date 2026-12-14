import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRightLeft, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { db, type Equipamento, type Historico, type Inventario, type InventarioItem, type Setor } from "@/lib/patrimonio";
import { buildMovements, movementStart, movementSummary, type MovementPeriod } from "@/lib/movimentacao";
import { Button } from "@/components/ui/button";
import { ErrorBox } from "@/components/ui-kit";
import { Ficha } from "@/routes/_authenticated/equipamentos";

async function readRecent<T>(table: string, column: string, since: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.from(table).select("*").gte(column, since).order(column, { ascending: false }).order("id").range(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return rows;
  }
}

export function MovementCard({ equipamentos, setores, inventarios }: { equipamentos: Equipamento[]; setores: Setor[]; inventarios: Inventario[] }) {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<MovementPeriod>("hoje");
  const [now, setNow] = useState(() => new Date());
  const [connected, setConnected] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [ficha, setFicha] = useState<Equipamento | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const since = movementStart("30", now).toISOString();
  const q = useQuery({ queryKey: ["movement", since], queryFn: async () => {
    const [itens, historico] = await Promise.all([readRecent<InventarioItem>("inventario_itens", "conferido_em", since), readRecent<Historico>("historico", "created_at", since)]);
    return { itens, historico };
  } });

  useEffect(() => {
    setReducedMotion(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const clock = setInterval(() => setNow(new Date()), 30000);
    let queued: ReturnType<typeof setTimeout> | null = null;
    const invalidate = () => {
      if (queued) return;
      queued = setTimeout(() => { queued = null; void qc.invalidateQueries({ queryKey: ["movement"] }); }, 250);
    };
    const channel = supabase.channel(`movement-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventario_itens" }, invalidate)
      .on("postgres_changes", { event: "*", schema: "public", table: "historico" }, invalidate)
      .subscribe((status) => { setConnected(status === "SUBSCRIBED"); if (status === "SUBSCRIBED") invalidate(); });
    return () => {
      clearInterval(clock);
      if (queued) clearTimeout(queued);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
      if (pulseTimer.current) clearTimeout(pulseTimer.current);
      void supabase.removeChannel(channel);
    };
  }, [qc]);

  const movements = useMemo(() => buildMovements(q.data?.itens ?? [], q.data?.historico ?? [], inventarios, equipamentos, setores), [q.data, inventarios, equipamentos, setores]);
  useEffect(() => {
    if (!q.data) return;
    const next = new Set(movements.map((m) => m.id));
    const added = known.current ? movements.filter((m) => !known.current?.has(m.id)).map((m) => m.id) : [];
    known.current = next;
    if (!added.length) return;
    setNow(new Date()); setFresh(new Set(added)); setPulse(true);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    if (pulseTimer.current) clearTimeout(pulseTimer.current);
    highlightTimer.current = setTimeout(() => setFresh(new Set()), 2000);
    pulseTimer.current = setTimeout(() => setPulse(false), 1000);
  }, [movements, q.data]);
  const summary = useMemo(() => movementSummary(movements, period, now), [movements, period, now]);
  const eqMap = new Map(equipamentos.map((e) => [e.id, e]));

  return <section className="min-w-0 rounded-lg border bg-card p-5 lg:col-span-2">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3"><h2 className="font-semibold">Movimentação</h2><span className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className={`h-2 w-2 rounded-full ${connected ? "bg-success motion-safe:animate-pulse" : "bg-pending"}`} />{connected ? "Ao vivo" : "Conectando..."}</span></div>
      <div className="flex gap-1" role="group" aria-label="Período da movimentação">{([ ["hoje", "Hoje"], ["7", "7 dias"], ["30", "30 dias"] ] as const).map(([value, label]) => <Button key={value} size="sm" variant={period === value ? "default" : "ghost"} aria-pressed={period === value} onClick={() => setPeriod(value)}>{label}</Button>)}</div>
    </div>
    {q.error ? <div role="alert"><ErrorBox error={q.error} /><Button className="mt-3" variant="outline" onClick={() => q.refetch()}><RefreshCw />Tentar novamente</Button></div> : !q.data ? <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground"><Loader2 className="animate-spin" />Carregando movimentações...</div> : <>
      <div className="mb-5 grid gap-4 border-b pb-5 sm:grid-cols-3">
        <Indicator label="Conferidos hoje" value={summary.todayConferidos} />
        <Indicator label="Transferências hoje" value={summary.todayTransferencias} />
        <div><p className="text-xs text-muted-foreground">Setor mais ativo hoje</p><p className="mt-1 break-words text-sm font-semibold">{summary.activeSector}</p></div>
      </div>
      {!summary.selected.length ? <p className="py-14 text-center text-sm text-muted-foreground">Nenhuma movimentação ainda. Inicie um inventário.</p> : <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0" aria-label="Conferidos e transferências ao longo do tempo">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={summary.bins} margin={{ top: 18, left: -20, right: 12, bottom: 0 }}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" fontSize={11} minTickGap={20} tick={{ fill: "var(--muted-foreground)" }} />
              <YAxis allowDecimals={false} fontSize={11} tick={{ fill: "var(--muted-foreground)" }} />
              <Tooltip contentStyle={{ background: "var(--popover)", borderColor: "var(--border)", color: "var(--popover-foreground)", borderRadius: 8 }} /><Legend wrapperStyle={{ fontSize: 12 }} />
              <Area key={`conf-${period}-${q.dataUpdatedAt}`} type="monotone" dataKey="conferidos" name="Conferidos" stroke="var(--success)" fill="var(--success)" fillOpacity={0.12} strokeWidth={2.5} isAnimationActive={!reducedMotion} animationDuration={800} dot={(props) => <MovementDot {...props} last={summary.lastPoint} pulse={pulse} color="var(--success)" />} />
              <Area key={`trans-${period}-${q.dataUpdatedAt}`} type="monotone" dataKey="transferencias" name="Transferências" stroke="var(--movement-transfer)" fill="var(--movement-transfer)" fillOpacity={0.09} strokeWidth={2.5} isAnimationActive={!reducedMotion} animationDuration={800} dot={(props) => <MovementDot {...props} last={summary.lastPoint} pulse={pulse} color="var(--movement-transfer)" />} />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* 🔧 Coluna da direita com altura fixa (300px = altura do gráfico) e lista com scroll interno */}
        <div className="flex min-w-0 h-[300px] flex-col">
          <h3 className="mb-3 shrink-0 text-xs font-semibold uppercase text-muted-foreground">Últimas movimentações</h3>
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin] [scrollbar-gutter:stable]">
            {summary.selected.slice(0, 30).map((m) => {
              const eq = m.equipamentoId ? eqMap.get(m.equipamentoId) : undefined;
              const Icon = m.kind === "conferido" ? CheckCircle2 : ArrowRightLeft;
              return <li key={m.id} className={fresh.has(m.id) ? "movement-new" : ""}><Button variant="ghost" disabled={!eq} onClick={() => { if (eq) setFicha(eq); }} className="h-auto w-full items-start justify-start gap-3 whitespace-normal px-2 py-3 text-left">
                <Icon size={18} className={`mt-0.5 shrink-0 ${m.kind === "conferido" ? "text-success" : "text-movement-transfer"}`} />
                <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{eq ? `${eq.tombamento} · ${eq.nome}` : "Equipamento não disponível"}</p><p className="text-xs text-muted-foreground">{m.kind === "conferido" ? "Conferência" : "Transferência"} · {m.setor}</p><p className="break-words text-xs text-muted-foreground">{m.usuario ? m.usuario.replace(/@arpe\.local$/, "") : "Usuário não registrado"}</p><time dateTime={m.at} className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(m.at), { addSuffix: true, locale: ptBR })}</time></div>
              </Button></li>;
            })}
          </ul>
        </div>
      </div>}
    </>}
    <Ficha equip={ficha} setor={setores.find((s) => s.id === ficha?.setor_id)} onClose={() => setFicha(null)} />
  </section>;
}

function Indicator({ label, value }: { label: string; value: number }) {
  const [display, setDisplay] = useState(0);
  const previous = useRef(0);
  useEffect(() => {
    const start = previous.current; previous.current = value;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(value); return; }
    let frame = 0; const began = performance.now();
    const tick = (at: number) => { const progress = Math.min((at - began) / 800, 1); setDisplay(Math.round(start + (value - start) * (1 - (1 - progress) ** 3))); if (progress < 1) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{display}</p></div>;
}

function MovementDot({ cx, cy, index, last, pulse, color }: { cx?: number; cy?: number; index?: number; last: number; pulse: boolean; color: string }) {
  if (index !== last || cx === undefined || cy === undefined) return <g />;
  return <g>{pulse && <circle cx={cx} cy={cy} r={8} fill={color} opacity={0.25} className="movement-point" />}<circle cx={cx} cy={cy} r={4} fill={color} stroke="var(--card)" strokeWidth={2} /></g>;
}