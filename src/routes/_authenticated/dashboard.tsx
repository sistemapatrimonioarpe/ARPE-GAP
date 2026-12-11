import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { PolarAngleAxis, RadialBar, RadialBarChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Building2, ClipboardCheck, Package } from "lucide-react";
import { db, fetchAll, fmtDate, useRealtime, type Equipamento, type Historico, type Inventario, type InventarioItem, type Setor } from "@/lib/patrimonio";
import { ErrorBox, Loading, PageHeader } from "@/components/ui-kit";
import { sectorChartData } from "@/lib/setores";
import { SectorEquipmentChart } from "@/components/SectorEquipmentChart";
import { MovementCard } from "@/components/MovementCard";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Painel" }, { name: "description", content: "Resumo do patrimônio por setor, tipo e estado." }] }),
  component: Dashboard,
});

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--pending)"];

function Dashboard() {
  useRealtime(["equipamentos", "setores", "inventarios", "inventario_itens", "historico"], [["dash"]]);
  const q = useQuery({
    queryKey: ["dash"],
    queryFn: async () => {
      const [eq, se, inv, itens, hist] = await Promise.all([
        fetchAll<Equipamento>("equipamentos"),
        fetchAll<Setor>("setores", "nome"),
        fetchAll<Inventario>("inventarios"),
        fetchAll<InventarioItem>("inventario_itens", "conferido_em"),
        db.from("historico").select("*").order("created_at", { ascending: false }).limit(30),
      ]);
      if (hist.error) throw hist.error;
      return { eq, se, inv, itens, hist: hist.data as Historico[] };
    },
  });

  const charts = useMemo(() => {
    if (!q.data) return null;
    const { eq, se, itens } = q.data;
    const porSetor = sectorChartData(se, eq);
    const group = (k: (e: Equipamento) => string) => {
      const m = new Map<string, number>();
      eq.forEach((e) => m.set(k(e), (m.get(k(e)) ?? 0) + 1));
      const arr = [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
      if (arr.length > 6) { const rest = arr.slice(5).reduce((s, x) => s + x.value, 0); return [...arr.slice(0, 5), { name: "Outros", value: rest }]; }
      return arr;
    };
    const abertos = q.data.inv.filter((i) => !i.finalizado_em);
    const andamento = abertos.map((i) => {
      const s = se.find((x) => x.id === i.setor_id);
      const total = eq.filter((e) => e.setor_id === i.setor_id).length;
      const feitos = Math.min(total, itens.filter((it) => it.inventario_id === i.id).length);
      return { nome: s?.sigla || s?.nome || "—", conferidos: feitos, pendentes: Math.max(0, total - feitos), total };
    }).sort((a, b) => b.total - a.total);
    const tot = andamento.reduce((a, x) => a + x.total, 0);
    const conf = andamento.reduce((a, x) => a + x.conferidos, 0);
    const geral = tot ? Math.round((conf / tot) * 100) : 0;
    
    // 🔧 Gráfico por Estado
    return { andamento, geral, conf, tot, porSetor, estado: group((e) => e.estado) };
  }, [q.data]);

  const ultimosMovimentos = useMemo(() => {
    if (!q.data) return [];
    const out: Historico[] = [];
    for (const h of q.data.hist) {
      const prev = out[out.length - 1];
      if (prev) {
        const sameEvent = prev.equipamento_id === h.equipamento_id && prev.acao === h.acao && (prev.detalhes ?? "") === (h.detalhes ?? "");
        if (sameEvent) {
          const dt = Math.abs(Date.parse(h.created_at ?? "") - Date.parse(prev.created_at ?? ""));
          if (Number.isFinite(dt) && dt < 60_000) continue;
        }
      }
      out.push(h);
      if (out.length >= 10) break;
    }
    return out;
  }, [q.data]);

  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data || !charts) return <Loading />;
  const { eq, se, inv } = q.data;
  const eqName = new Map(eq.map((e) => [e.id, `${e.tombamento} · ${e.descricao || e.nome}`]));

  return (
    <div className="space-y-6">
      <PageHeader title="Painel" subtitle="Visão geral do patrimônio" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={Package} label="Equipamentos" value={eq.length} to="/equipamentos" />
        <Stat icon={Building2} label="Setores" value={se.length} to="/setores" />
        <Stat icon={ClipboardCheck} label="Inventários em andamento" value={inv.filter((i) => !i.finalizado_em).length} to="/inventario" />
      </div>

      <Progresso data={charts} />

      {/* 🔧 Grid de 2 colunas com items-stretch para alinhar as alturas */}
      <div className="grid items-stretch min-w-0 gap-4 lg:grid-cols-2">
        <Panel title="Equipamentos por setor">
          <SectorEquipmentChart data={charts.porSetor} />
        </Panel>
        
        <Panel title="Por estado">
          <Donut data={charts.estado} />
        </Panel>
        
        <div className="min-w-0 lg:col-span-2">
          <MovementCard equipamentos={eq} setores={se} inventarios={inv} />
        </div>
      </div>

      <Panel title="Últimos movimentos">
        {ultimosMovimentos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum movimento ainda.</p>
        ) : (
          <ul className="divide-y">
            {ultimosMovimentos.map((h) => (
              <li key={h.id} className="py-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{h.acao}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fmtDate(h.created_at)}</span>
                </div>
                <div className="break-words text-muted-foreground">
                  {h.equipamento_id ? eqName.get(h.equipamento_id) : ""} {h.detalhes && `— ${h.detalhes}`}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Stat({ icon: Icon, label, value, to }: { icon: any; label: string; value: number; to: string }) {
  return (
    <Link 
      to={to} 
      className="flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-5 transition-colors hover:bg-muted/50 hover:border-primary/50"
    >
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
        <Icon />
      </div>
      <div className="min-w-0">
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        <div className="truncate text-sm text-muted-foreground">{label}</div>
      </div>
    </Link>
  );
}

// 🔧 Panel agora usa flex-col e flex-1 para esticar os filhos
function Panel({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 flex flex-col h-full rounded-2xl border bg-card p-5 ${className}`}>
      <h2 className="mb-4 shrink-0 font-semibold">{title}</h2>
      <div className="flex-1 min-h-0 w-full">{children}</div>
    </section>
  );
}

// 🔧 Ajustado para altura h-[340px] (mesma altura do gráfico de setores)
function Donut({ data }: { data: { name: string; value: number }[] }) {
  if (data.length === 0) return <p className="text-sm text-muted-foreground">Sem dados.</p>;

  return (
    <div className="h-[340px] w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius={60} outerRadius={90} paddingAngle={2}>
            {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
          </Pie>
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function Progresso({ data }: { data: { andamento: { nome: string; conferidos: number; pendentes: number; total: number }[]; geral: number; conf: number; tot: number } }) {
  return (
    <section className="grid min-w-0 gap-4 rounded-2xl border bg-card p-5 lg:grid-cols-[240px_1fr]">
      <div className="flex min-w-0 flex-col items-center justify-center">
        <h2 className="mb-2 self-start font-semibold">Andamento do inventário</h2>
        <div className="relative h-48 w-48 max-w-full">
          <ResponsiveContainer width="100%" height="100%">
            <RadialBarChart innerRadius="72%" outerRadius="100%" data={[{ v: data.geral }]} startAngle={90} endAngle={-270}>
              <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
              <RadialBar dataKey="v" cornerRadius={12} fill="var(--success)" background={{ fill: "var(--muted)" }} />
            </RadialBarChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="text-4xl font-semibold tabular-nums">{data.geral}%</div>
              <div className="text-xs text-muted-foreground">{data.conf} de {data.tot} conferidos</div>
            </div>
          </div>
        </div>
      </div>
      <div className="min-w-0">
        <h3 className="mb-3 text-sm font-medium text-muted-foreground">Por setor em andamento</h3>
        {data.andamento.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum inventário em andamento no momento.</p>
        ) : (
          <div className="w-full min-w-0" style={{ height: Math.max(160, data.andamento.length * 44) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.andamento} layout="vertical" margin={{ left: 4, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                <XAxis type="number" allowDecimals={false} fontSize={11} />
                <YAxis type="category" dataKey="nome" width={80} fontSize={11} />
                <Tooltip cursor={{ fill: "var(--muted)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="conferidos" name="Conferidos" stackId="a" fill="var(--success)" radius={[6, 0, 0, 6]} />
                <Bar dataKey="pendentes" name="Pendentes" stackId="a" fill="var(--chart-1)" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}