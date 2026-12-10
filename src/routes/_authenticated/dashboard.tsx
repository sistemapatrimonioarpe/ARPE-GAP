import { createFileRoute } from "@tanstack/react-router";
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
  head: () => ({ meta: [{ title: "Painel — Controle de Patrimônio" }, { name: "description", content: "Resumo do patrimônio por setor, tipo e estado." }, { property: "og:title", content: "Painel — Controle de Patrimônio" }, { property: "og:description", content: "Resumo do patrimônio por setor, tipo e estado." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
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
        // 🔧 Busca 30 para ter headroom na deduplicação abaixo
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
    return { andamento, geral, conf, tot, porSetor, tipo: group((e) => e.nome) };
  }, [q.data]);

  const ultimosMovimentos = useMemo(() => {
    if (!q.data) return [];
    const out: Historico[] = [];
    for (const h of q.data.hist) {
      const prev = out[out.length - 1];
      if (prev) {
        const sameEvent =
          prev.equipamento_id === h.equipamento_id &&
          prev.acao === h.acao &&
          (prev.detalhes ?? "") === (h.detalhes ?? "");
        if (sameEvent) {
          const dt = Math.abs(Date.parse(h.created_at ?? "") - Date.parse(prev.created_at ?? ""));
          if (Number.isFinite(dt) && dt < 60_000) continue; // colapsa dentro de 1 min
        }
      }
      out.push(h);
      if (out.length >= 15) break;
    }
    return out;
  }, [q.data]);

  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data || !charts) return <Loading />;
  const { eq, se, inv } = q.data;
  const eqName = new Map(eq.map((e) => [e.id, `${e.tombamento} · ${e.nome}`]));

  return (
    // 🔧 max-w-7xl + mx-auto + px-4: contém o zoom-out e mantém o conteúdo centrado
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4">
      <PageHeader title="Painel" subtitle="Visão geral do patrimônio" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat icon={Package} label="Equipamentos" value={eq.length} />
        <Stat icon={Building2} label="Setores" value={se.length} />
        <Stat icon={ClipboardCheck} label="Inventários em andamento" value={inv.filter((i) => !i.finalizado_em).length} />
      </div>

      <Progresso data={charts} />

      {/* 🔧 min-w-0 nos filhos do grid: evita que gráficos forcem expansão da track */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Panel title="Equipamentos por setor" className="min-w-0 lg:col-span-2">
          <SectorEquipmentChart data={charts.porSetor} />
        </Panel>
        <div className="min-w-0">
          <Donut title="Por tipo" data={charts.tipo} />
        </div>
        <div className="min-w-0">
          <MovementCard equipamentos={eq} setores={se} inventarios={inv} />
        </div>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: number }) {
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-5">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent text-accent-foreground">
        <Icon />
      </div>
      <div className="min-w-0">
        <div className="text-3xl font-semibold tabular-nums">{value}</div>
        <div className="truncate text-sm text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function Panel({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border bg-card p-5 ${className}`}>
      <h2 className="mb-4 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Donut({ title, data }: { title: string; data: { name: string; value: number }[] }) {
  return (
    <Panel title={title}>
      {data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sem dados.</p>
      ) : (
        // 🔧 h-[260px] + w-full + min-w-0: altura responsiva, largura contida
        <div className="h-[260px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                {data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function Progresso({ data }: { data: { andamento: { nome: string; conferidos: number; pendentes: number; total: number }[]; geral: number; conf: number; tot: number } }) {
  return (
    // 🔧 min-w-0 no section e em cada filho do grid lg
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
          // 🔧 h dinâmico via style + min-w-0 no wrapper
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