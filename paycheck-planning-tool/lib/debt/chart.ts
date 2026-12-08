import type { Projection } from "./debt.ts";

export type DebtChartPoint = { date: string; balance: number; paid: number; interest: number; freed: number; kind: "opening" | "payment" | "ending"; balances?: Record<string, number> };

/** Preserve the pre-payment opening balance and the true horizon ending balance.
 * An incomplete projection may accrue interest after its last payment (or have no payments).
 * Charting only payment rows would hide that final debt growth.
 */
export function debtChartPoints(startDate: string, opening: number, projection: Projection, openingBalances?: Record<string, number>): DebtChartPoint[] {
  const points: DebtChartPoint[] = [{ date: startDate, balance: opening, paid: 0, interest: 0, freed: 0, kind: "opening" }];
  for (const row of projection.rows) {
    points.push({ date: row.date, balance: row.balance, paid: row.paid, interest: row.interest, freed: row.freed, kind: "payment" });
  }
  const last = points[points.length - 1];
  if (last.date !== projection.endDate || last.balance !== projection.remaining) {
    points.push({ date: projection.endDate, balance: projection.remaining, paid: 0, interest: 0, freed: 0, kind: "ending" });
  }
  // Optional per-debt snapshots share exactly the aggregate chart's opening/end boundaries.
  if (openingBalances) for (const [index, point] of points.entries()) {
    point.balances = index === 0 ? openingBalances : point.kind === "ending" ? projection.balances : projection.rows[index - 1].balances;
  }
  return points;
}
