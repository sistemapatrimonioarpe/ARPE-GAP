import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InventarioItem, Historico, Equipamento } from "@/lib/patrimonio";

const state = vi.hoisted(() => ({ itens: [] as InventarioItem[], historico: [] as Historico[], callbacks: [] as (() => void)[], fail: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  channel: () => {
    const c = { on: (_event: string, _filter: unknown, callback: () => void) => { state.callbacks.push(callback); return c; }, subscribe: (callback: (status: string) => void) => { callback("SUBSCRIBED"); return c; } };
    return c;
  }, removeChannel: vi.fn(),
} }));
vi.mock("@/lib/patrimonio", () => ({ db: { from: (table: string) => {
  const chain = { select: () => chain, gte: () => chain, order: () => chain, range: async () => ({ data: table === "inventario_itens" ? [...state.itens] : [...state.historico], error: state.fail ? new Error("Teste de consulta") : null }) };
  return chain;
} } }));
vi.mock("@/routes/_authenticated/equipamentos", () => ({ Ficha: ({ equip }: { equip: Equipamento | null }) => equip ? <div role="dialog" aria-label="Ficha">{equip.id}</div> : null }));
vi.mock("recharts", () => {
  const Wrapper = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return { ResponsiveContainer: Wrapper, AreaChart: Wrapper, Area: Nothing, XAxis: Nothing, YAxis: Nothing, Tooltip: Nothing, Legend: Nothing, CartesianGrid: Nothing };
});
import { MovementCard } from "@/components/MovementCard";

const at = new Date().toISOString();
const eq: Equipamento = { id: "equip-1", tombamento: "PC-1", nome: "Computador", descricao: "Desktop", usuario: "Ana", setor_id: "s1", estado: "Bom", created_at: at, updated_at: at };
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MovementCard equipamentos={[eq]} setores={[{ id: "s1", nome: "DAF", sigla: "DAF", responsavel: null, diretoria: null, created_at: at }]} inventarios={[{ id: "inv1", setor_id: "s1", iniciado_em: at, finalizado_em: null, criado_por: null }]} /></QueryClientProvider>);
  return client;
}
afterEach(() => { cleanup(); state.itens = []; state.historico = []; state.callbacks = []; state.fail = false; });

describe("Movimentação ao vivo", () => {
  it("refaz a consulta após o evento e abre a ficha do equipamento recebido", async () => {
    mount();
    await waitFor(() => expect(state.callbacks.length).toBe(2));
    state.itens = [{ id: "item1", inventario_id: "inv1", equipamento_id: eq.id, conferido_em: new Date().toISOString(), transferido: false }];
    state.callbacks[0]?.();
    const row = await screen.findByRole("button", { name: /PC-1/ });
    await waitFor(() => expect(screen.getByText("Conferidos hoje").parentElement?.textContent).toContain("1"), { timeout: 2500 });
    fireEvent.click(row);
    expect(within(screen.getByRole("dialog", { name: "Ficha" })).getByText("equip-1")).toBeInTheDocument();
  });
  it("limita a lista às oito movimentações mais recentes", async () => {
    state.itens = Array.from({ length: 10 }, (_, i) => ({ id: `item${i}`, inventario_id: "inv1", equipamento_id: eq.id, conferido_em: new Date(Date.now() - i * 60000).toISOString(), transferido: false }));
    mount();
    await waitFor(() => expect(screen.getAllByRole("button", { name: /PC-1/ })).toHaveLength(8));
  });
  it("o erro da consulta fica no card e permite nova tentativa", async () => {
    state.fail = true;
    mount();
    await screen.findByRole("alert");
    state.fail = false;
    state.itens = [{ id: "i1", inventario_id: "inv1", equipamento_id: eq.id, conferido_em: at, transferido: false }];
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await screen.findByRole("button", { name: /PC-1/ });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});