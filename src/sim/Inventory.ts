/** Cargo on board: tonnes of each good and what was paid for them in total. */
export type Cargo = Record<string, { tonnes: number; cost: number }>;

export const cargoTonnes = (cargo: Cargo): number =>
  Object.values(cargo).reduce((sum, c) => sum + c.tonnes, 0);

export const held = (cargo: Cargo, id: string): number => cargo[id]?.tonnes ?? 0;

/** Average price paid per tonne, or 0 when none is held. */
export const averageCost = (cargo: Cargo, id: string): number => {
  const c = cargo[id];
  return c && c.tonnes > 0 ? c.cost / c.tonnes : 0;
};

export function load(cargo: Cargo, id: string, tonnes: number, cost: number): void {
  const c = (cargo[id] ??= { tonnes: 0, cost: 0 });
  c.tonnes += tonnes;
  c.cost += cost;
}

/** Remove cargo and return what it had cost, at the average price paid. */
export function unload(cargo: Cargo, id: string, tonnes: number): number {
  const c = cargo[id];
  if (!c || c.tonnes < tonnes) throw new Error(`Not enough ${id} on board`);
  const cost = (c.cost / c.tonnes) * tonnes;
  c.tonnes -= tonnes;
  c.cost -= cost;
  if (c.tonnes === 0) delete cargo[id];
  return cost;
}
