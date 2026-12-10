import { Link, useNavigate } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { sectorChartData } from "@/lib/setores";

type SectorDatum = ReturnType<typeof sectorChartData>[number];

export function SectorEquipmentChart({ data }: { data: SectorDatum[] }) {
  const navigate = useNavigate();
  if (!data.length) return <p className="text-sm text-muted-foreground">Nenhum setor cadastrado.</p>;
  return (
    <div className="max-w-full overflow-x-auto" aria-label="Gráfico de equipamentos por setor" tabIndex={0}>
      <div style={{ minWidth: data.length * 70 + 70 }}>
        <ResponsiveContainer width="100%" height={340}>
          <BarChart data={data} margin={{ top: 28, right: 20, left: 0, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="sigla" interval={0} angle={-35} textAnchor="end" height={80} fontSize={12} tick={{ fill: "var(--muted-foreground)" }} />
            <YAxis allowDecimals={false} fontSize={12} tick={{ fill: "var(--muted-foreground)" }} />
            <Tooltip cursor={{ fill: "var(--accent)" }} content={<SectorTooltip />} />
            <Bar dataKey="quantidade" name="Quantidade" fill="var(--chart-1)" radius={[6, 6, 0, 0]} maxBarSize={52}
              onClick={(entry: { payload?: SectorDatum }, _index, event) => {
                if (event.defaultPrevented || !entry.payload) return;
                void navigate({ to: "/setores/$id", params: { id: entry.payload.setor_id } });
              }}
              shape={<SectorBar />} activeBar={<SectorBar active />}>
              {data.map((s) => <Cell key={s.setor_id} cursor="pointer" />)}
              <LabelList dataKey="quantidade" position="top" fill="var(--foreground)" fontSize={12} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// Each SVG column is a real router link: click, touch, keyboard and open-in-new-tab work alike.
function SectorBar({ x, y, width, height, payload, active = false }: { x?: number; y?: number; width?: number; height?: number; payload?: SectorDatum; active?: boolean }) {
  if (!payload || x === undefined || y === undefined || width === undefined || height === undefined) return <g />;
  const hitHeight = Math.max(height, 8);
  return (
    <Link to="/setores/$id" params={{ id: payload.setor_id }} aria-label={`${payload.nome}: ${payload.quantidade} equipamentos. Abrir setor`} className="cursor-pointer outline-none">
      <rect x={x} y={y - (hitHeight - height)} width={width} height={hitHeight} rx={5}
        fill="var(--chart-1)" stroke={active ? "var(--chart-2)" : "var(--chart-1)"} strokeWidth={active ? 3 : 0}
        className="transition-[filter] hover:brightness-125 focus:brightness-125" />
    </Link>
  );
}

function SectorTooltip({ active, payload }: { active?: boolean; payload?: { payload?: SectorDatum }[] }) {
  const setor = payload?.[0]?.payload;
  if (!active || !setor) return null;
  return <div className="max-w-64 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-sm">
    <p className="font-semibold">{setor.nome}</p>
    <p>{setor.quantidade} equipamentos</p>
    <p className="mt-1 text-xs text-muted-foreground">Clique para abrir o setor</p>
  </div>;
}