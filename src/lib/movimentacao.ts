import type { Equipamento, Historico, Inventario, InventarioItem, Setor } from "@/lib/patrimonio";

export type MovementPeriod = "hoje" | "7" | "30";
export type Movement = { id: string; kind: "conferido" | "transferencia"; at: string; equipamentoId: string | null; setorId: string | null; setor: string; usuario: string | null; detalhes: string | null };
export const MOVEMENT_TIMEZONE = "America/Recife";

function parts(at: Date | string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: MOVEMENT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const get = (type: string) => p.find((v) => v.type === type)?.value ?? "00";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: get("hour") };
}

export function movementStart(period: MovementPeriod, now: Date) {
  const today = parts(now).day;
  const start = new Date(`${today}T00:00:00-03:00`);
  start.setUTCDate(start.getUTCDate() - (period === "hoje" ? 0 : Number(period) - 1));
  return start;
}

export function buildMovements(itens: InventarioItem[], historico: Historico[], inv: Inventario[], equipamentos: Equipamento[], setores: Setor[]): Movement[] {
  const eq = new Map(equipamentos.map((e) => [e.id, e]));
  const se = new Map(setores.map((s) => [s.id, s]));
  const inventories = new Map(inv.map((i) => [i.id, i]));
  const conferences = historico.filter((h) => h.acao === "Conferido no inventário");
  const movements: Movement[] = itens.map((i) => {
    const setorId = inventories.get(i.inventario_id)?.setor_id ?? eq.get(i.equipamento_id)?.setor_id ?? null;
    // Items have no actor column. Only a matching conference audit can identify the person; never use the equipment responsible or inventory creator.
    const audit = conferences.filter((h) => h.equipamento_id === i.equipamento_id && Math.abs(Date.parse(h.created_at) - Date.parse(i.conferido_em)) < 10000)
      .sort((a, b) => Math.abs(Date.parse(a.created_at) - Date.parse(i.conferido_em)) - Math.abs(Date.parse(b.created_at) - Date.parse(i.conferido_em)))[0];
    return { id: `item:${i.id}`, kind: "conferido", at: i.conferido_em, equipamentoId: i.equipamento_id, setorId, setor: setorId ? se.get(setorId)?.nome ?? "Setor não informado" : "Sem setor", usuario: audit?.usuario_email ?? null, detalhes: audit?.detalhes ?? null };
  });
  historico.filter((h) => h.acao.toLocaleLowerCase("pt-BR").includes("transferência") || h.acao.toLowerCase().includes("transferencia")).forEach((h) => {
    const destination = h.detalhes?.split(" para ").at(-1);
    const setor = destination ? setores.find((s) => s.nome === destination) : undefined;
    const setorId = setor?.id ?? (h.equipamento_id ? eq.get(h.equipamento_id)?.setor_id ?? null : null);
    movements.push({ id: `hist:${h.id}`, kind: "transferencia", at: h.created_at, equipamentoId: h.equipamento_id, setorId, setor: setor?.nome ?? (setorId ? se.get(setorId)?.nome ?? "Setor não informado" : "Sem setor"), usuario: h.usuario_email, detalhes: h.detalhes });
  });
  return movements.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function movementSummary(movements: Movement[], period: MovementPeriod, now: Date) {
  const start = movementStart(period, now);
  const end = now.getTime();
  const selected = movements.filter((m) => Date.parse(m.at) >= start.getTime() && Date.parse(m.at) <= end);
  const bins = Array.from({ length: period === "hoje" ? 24 : Number(period) }, (_, i) => {
    const at = new Date(start.getTime() + i * (period === "hoje" ? 3600000 : 86400000));
    const p = parts(at);
    return { key: period === "hoje" ? `${p.day}:${p.hour}` : p.day, label: period === "hoje" ? `${p.hour}h` : `${p.day.slice(8)}/${p.day.slice(5, 7)}`, conferidos: 0, transferencias: 0 };
  });
  const byKey = new Map(bins.map((b) => [b.key, b]));
  selected.forEach((m) => {
    const p = parts(m.at);
    const bin = byKey.get(period === "hoje" ? `${p.day}:${p.hour}` : p.day);
    if (bin) { if (m.kind === "conferido") bin.conferidos++; else bin.transferencias++; }
  });
  const today = movements.filter((m) => parts(m.at).day === parts(now).day && Date.parse(m.at) <= end);
  const active = new Map<string, { nome: string; count: number }>();
  today.forEach((m) => { if (m.setorId) { const v = active.get(m.setorId) ?? { nome: m.setor, count: 0 }; v.count++; active.set(m.setorId, v); } });
  const lastPoint = bins.reduce((last, b, i) => b.conferidos > 0 || b.transferencias > 0 ? i : last, -1);
  return { bins, selected, todayConferidos: today.filter((m) => m.kind === "conferido").length, todayTransferencias: today.filter((m) => m.kind === "transferencia").length, activeSector: [...active.values()].sort((a, b) => b.count - a.count)[0]?.nome ?? "—", lastPoint };
}