import { describe, expect, it } from "vitest";
import { buildMovements, movementStart, movementSummary, type Movement } from "@/lib/movimentacao";
import type { Historico, InventarioItem } from "@/lib/patrimonio";

const now = new Date("2026-12-09T15:00:00-03:00");
function movement(id: string, at: string, kind: Movement["kind"] = "conferido", setorId = "s1"): Movement {
  return { id, at, kind, equipamentoId: "e1", setorId, setor: setorId === "s1" ? "DAF" : "GAP", usuario: null, detalhes: null };
}

describe("Movimentação", () => {
  it("agrupa hoje em 24 horas no horário de Recife, não no dia UTC", () => {
    const s = movementSummary([movement("1", "2026-12-09T13:20:00Z"), movement("2", "2026-12-09T01:00:00Z")], "hoje", now);
    expect(s.bins).toHaveLength(24);
    expect(s.bins.find((b) => b.label === "10h")?.conferidos).toBe(1);
    expect(s.todayConferidos).toBe(1);
  });
  it("agrupa sete dias em sete datas, incluindo o dia atual", () => {
    const s = movementSummary([movement("1", "2026-12-03T12:00:00-03:00"), movement("2", "2026-12-02T12:00:00-03:00")], "7", now);
    expect(s.bins).toHaveLength(7);
    expect(s.selected.map((m) => m.id)).toEqual(["1"]);
    expect(s.bins[0]?.conferidos).toBe(1);
  });
  it("agrupa trinta dias em trinta datas e exclui dados anteriores", () => {
    const s = movementSummary([movement("1", "2026-11-10T00:00:00-03:00"), movement("2", "2026-11-09T23:59:59-03:00")], "30", now);
    expect(s.bins).toHaveLength(30);
    expect(s.selected.map((m) => m.id)).toEqual(["1"]);
    expect(movementStart("30", now).toISOString()).toBe("2026-11-10T03:00:00.000Z");
  });
  it("separa as duas séries e mantém indicadores de hoje no período maior", () => {
    const s = movementSummary([movement("1", "2026-12-09T10:00:00-03:00"), movement("2", "2026-12-09T10:30:00-03:00", "transferencia"), movement("3", "2026-12-08T10:30:00-03:00")], "7", now);
    expect(s.todayConferidos).toBe(1);
    expect(s.todayTransferencias).toBe(1);
    expect(s.bins.at(-1)).toMatchObject({ conferidos: 1, transferencias: 1 });
  });
  it("considera conferências e transferências para o setor mais ativo", () => {
    const s = movementSummary([movement("1", now.toISOString()), movement("2", now.toISOString(), "transferencia", "s2"), movement("3", now.toISOString(), "conferido", "s2")], "hoje", now);
    expect(s.activeSector).toBe("GAP");
  });
  it("não duplica conferência do histórico e só identifica o autor pelo registro correspondente", () => {
    const itens: InventarioItem[] = [{ id: "i1", inventario_id: "inv1", equipamento_id: "e1", conferido_em: now.toISOString(), transferido: false }];
    const h: Historico = { id: "h1", equipamento_id: "e1", acao: "Conferido no inventário", created_at: now.toISOString(), detalhes: null, usuario_email: "teste@arpe.local" };
    const m = buildMovements(itens, [h], [], [], []);
    expect(m).toHaveLength(1);
    expect(m[0]?.usuario).toBe("teste@arpe.local");
    expect(buildMovements(itens, [], [], [], [])[0]?.usuario).toBeNull();
  });
  it("usa a data real do histórico para transferências e identifica o destino", () => {
    const m = buildMovements([], [{ id: "h1", equipamento_id: "e1", acao: "Transferência", created_at: now.toISOString(), detalhes: "De GAP para DAF", usuario_email: null }], [], [], [{ id: "s1", nome: "DAF", sigla: "DAF", responsavel: null, diretoria: null, created_at: now.toISOString() }]);
    expect(m[0]).toMatchObject({ kind: "transferencia", at: now.toISOString(), setorId: "s1" });
  });
  it("ordena a lista recente e retorna vazio quando o período não tem movimentações", () => {
    const s = movementSummary([], "hoje", now);
    expect(s.selected).toEqual([]);
    expect(s.todayConferidos).toBe(0);
    expect(s.activeSector).toBe("—");
    expect(s.lastPoint).toBe(-1);
  });
});