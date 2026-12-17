import { describe, expect, it } from "vitest";
import { filterSectorEquipment, sectorChartData } from "@/lib/setores";
import type { Equipamento, Setor } from "@/lib/patrimonio";

const setores: Setor[] = Array.from({ length: 15 }, (_, i) => ({ id: `s${i}`, nome: `Setor completo ${i}`, sigla: i === 0 ? "DAF" : null, responsavel: null, diretoria: null, created_at: "2026-12-09" }));
const equipamento = (id: string, setor: string, estado = "Bom"): Equipamento => ({ id, setor_id: setor, estado, nome: "Computador", descricao: "Desktop", usuario: "Ana", tombamento: id, created_at: "2026-12-09", updated_at: "2026-12-09" });

describe("Dados por setor", () => {
  it("inclui todos os setores, inclusive além dos primeiros 12 e os sem equipamentos", () => {
    const data = sectorChartData(setores, [equipamento("1", "s14")]);
    expect(data).toHaveLength(15);
    expect(data.find((s) => s.setor_id === "s14")?.quantidade).toBe(1);
    expect(data.find((s) => s.setor_id === "s0")?.quantidade).toBe(0);
  });
  it("mantém a sigla no eixo e o nome completo e id para tooltip e navegação", () => {
    expect(sectorChartData(setores, [])[0]).toEqual({ setor_id: "s0", nome: "Setor completo 0", sigla: "DAF", quantidade: 0 });
    expect(sectorChartData(setores, []).find((s) => s.setor_id === "s1")?.sigla).toBe("Setor compl…");
  });
  it("conta apenas os equipamentos vinculados ao setor correspondente", () => {
    const data = sectorChartData(setores, [equipamento("1", "s0"), equipamento("2", "s0"), equipamento("3", "s1")]);
    expect(data.find((s) => s.setor_id === "s0")?.quantidade).toBe(2);
    expect(data.find((s) => s.setor_id === "s1")?.quantidade).toBe(1);
  });
  it("restringe a lista ao setor e combina busca, tipo e estado", () => {
    const eq = [equipamento("1", "s0"), equipamento("2", "s1"), equipamento("3", "s0", "Ruim")];
    expect(filterSectorEquipment(eq, "s0", "ana", "Computador", "Bom").map((e) => e.id)).toEqual(["1"]);
    expect(filterSectorEquipment(eq, "s0", "inexistente", "", "")).toEqual([]);
  });
});