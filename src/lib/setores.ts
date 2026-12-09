import type { Equipamento, Setor } from "@/lib/patrimonio";

export function sectorChartData(setores: Setor[], equipamentos: Equipamento[]) {
  const counts = new Map<string, number>();
  equipamentos.forEach((e) => {
    if (e.setor_id) counts.set(e.setor_id, (counts.get(e.setor_id) ?? 0) + 1);
  });
  return setores.map((s) => ({
    setor_id: s.id,
    nome: s.nome,
    sigla: s.sigla || (s.nome.length > 12 ? `${s.nome.slice(0, 11)}…` : s.nome),
    quantidade: counts.get(s.id) ?? 0,
  })).sort((a, b) => b.quantidade - a.quantidade);
}

export function filterSectorEquipment(equipamentos: Equipamento[], setorId: string, busca: string, tipo: string, estado: string) {
  const term = busca.trim().toLocaleLowerCase("pt-BR");
  return equipamentos.filter((e) => e.setor_id === setorId
    && (!tipo || e.nome === tipo)
    && (!estado || e.estado === estado)
    && (!term || [e.tombamento, e.nome, e.descricao, e.usuario].some((v) => v?.toLocaleLowerCase("pt-BR").includes(term))));
}