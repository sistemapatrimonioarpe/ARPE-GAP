import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, Package } from "lucide-react";
import { fetchAll, useRealtime, type Equipamento, type Setor } from "@/lib/patrimonio";
import { ErrorBox, Loading } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { SectorEquipmentChart } from "@/components/SectorEquipmentChart";
import { sectorChartData } from "@/lib/setores";

export const Route = createFileRoute("/_authenticated/mapa")({
  head: () => ({ meta: [{ title: "Mapa geral — Controle de Patrimônio" }, { name: "description", content: "Visão geral dos equipamentos por setor." }, { property: "og:title", content: "Mapa geral — Controle de Patrimônio" }, { property: "og:description", content: "Visão geral dos equipamentos por setor." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Mapa,
});

const TONES = ["bg-primary text-primary-foreground", "bg-chart-2 text-success-foreground", "bg-chart-3 text-warning-foreground", "bg-chart-4 text-destructive-foreground", "bg-chart-5 text-sidebar-accent-foreground", "bg-sidebar text-sidebar-foreground"];

function Mapa() {
  useRealtime(["equipamentos", "setores"], [["mapa"]]);
  const q = useQuery({
    queryKey: ["mapa"],
    queryFn: async () => ({ eq: await fetchAll<Equipamento>("equipamentos", "tombamento"), se: await fetchAll<Setor>("setores", "nome") }),
  });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading />;
  const { eq, se } = q.data;
  const cont = new Map<string, number>();
  eq.forEach((e) => e.setor_id && cont.set(e.setor_id, (cont.get(e.setor_id) ?? 0) + 1));
  const items = se.map((s) => ({ id: s.id, nome: s.sigla || s.nome, n: cont.get(s.id) ?? 0 })).filter((s) => s.n > 0).sort((a, b) => b.n - a.n);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Mapa geral</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center gap-4 rounded-2xl border bg-card p-6"><Package className="text-primary" size={40} /><div><div className="text-4xl font-bold">{eq.length}</div><div className="text-sm text-muted-foreground">Equipamentos cadastrados</div></div></div>
        <div className="flex items-center gap-4 rounded-2xl border bg-card p-6"><Building2 className="text-primary" size={40} /><div><div className="text-4xl font-bold">{se.length}</div><div className="text-sm text-muted-foreground">Setores</div></div></div>
      </div>
      <section className="min-w-0 border-y py-5">
        <h2 className="mb-4 font-semibold">Equipamentos por setor</h2>
        <SectorEquipmentChart data={sectorChartData(se, eq)} />
      </section>
      {items.length === 0 ? <p className="text-muted-foreground">Nenhum equipamento vinculado a setores ainda.</p> : (
        <div aria-label="Equipamentos por setor" className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((r, i) => (
            <Button key={r.id} variant="ghost" asChild
              aria-label={`${r.nome}: ${r.n} equipamentos`}
              className={`h-auto min-h-36 min-w-0 flex-col gap-3 whitespace-normal rounded-lg p-4 text-center shadow-none transition hover:bg-opacity-90 hover:text-inherit hover:brightness-110 ${TONES[i % TONES.length]}`}>
              <Link to="/setores/$id" params={{ id: r.id }}>
                <span className="w-full break-words text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{r.nome}</span>
                <span className="shrink-0 text-3xl font-bold leading-none tabular-nums">{r.n}</span>
              </Link>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
