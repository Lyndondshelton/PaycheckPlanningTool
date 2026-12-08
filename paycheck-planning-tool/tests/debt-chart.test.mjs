// Verify chart balances reconcile with projections, including incomplete and same-day plans.
import test from "node:test";
import assert from "node:assert/strict";
import { debtChartPoints } from "../lib/debt/chart.ts";
import { createDebtPlan, projectDebt } from "../lib/debt/debt.ts";

const today = "2026-11-02";
const debt = { id: "a", name: "Card", balance: "100", apr: "0", minimum: "25", planned: "25", dueDate: today, schedule: "monthly" };

test("the graph preserves the opening balance and all payment-day closing balances", () => {
  const plan = { ...createDebtPlan(today), debts: [debt] };
  const projection = projectDebt(plan, today);
  const points = debtChartPoints(today, 10000, projection);
  assert.deepEqual(points[0], { date: today, balance: 10000, paid: 0, interest: 0, freed: 0, kind: "opening" });
  assert.deepEqual(points.slice(1).map(({ date, balance, paid, interest }) => ({ date, balance, paid, interest })), projection.rows.map(({ date, balance, paid, interest }) => ({ date, balance, paid, interest })));
  assert.equal(points.at(-1).date, projection.payoffDate);
  assert.equal(points.at(-1).balance, 0);
});

test("a same-day payoff retains both the pre-payment balance and the zero ending balance", () => {
  const projection = projectDebt({ ...createDebtPlan(today), debts: [{ ...debt, planned: "100" }] }, today);
  const points = debtChartPoints(today, 10000, projection);
  assert.equal(points.length, 2);
  assert.deepEqual(points.map(point => point.balance), [10000, 0]);
  assert.deepEqual(points.map(point => point.date), [today, today]);
});

test("unpaid interest after the last scheduled payment remains visible at the horizon", () => {
  const projection = projectDebt({ ...createDebtPlan(today), debts: [{ ...debt, apr: "36.5" }] }, today, "avalanche", 5);
  const points = debtChartPoints(today, 10000, projection);
  assert.equal(points.at(-1).kind, "ending");
  assert.equal(points.at(-1).date, "2026-11-07");
  assert.equal(points.at(-1).balance, projection.remaining);
  assert.ok(points.at(-1).balance > projection.rows.at(-1).balance);
});

test("a plan with no payments still graphs growth to the true ending date", () => {
  const projection = projectDebt({ ...createDebtPlan(today), debts: [{ ...debt, apr: "36.5", dueDate: "2027-01-01" }] }, today, "avalanche", 5);
  const points = debtChartPoints(today, 10000, projection);
  assert.equal(projection.rows.length, 0);
  assert.equal(points.length, 2);
  assert.equal(points[1].balance, 10050);
  assert.equal(points[1].date, projection.endDate);
});

test("an empty or fully repaid plan has one finite zero point", () => {
  const projection = projectDebt(createDebtPlan(today), today);
  assert.deepEqual(debtChartPoints(today, 0, projection), [{ date: today, balance: 0, paid: 0, interest: 0, freed: 0, kind: "opening" }]);
});

test("Custom's freed-only budget dates carry the correct balance and freed amount to the graph", () => {
  const input = { ...createDebtPlan(today), strategy: "custom", customRollover: "free", debts: [
    { ...debt, balance: "10", planned: "25", schedule: "weekly" },
    { ...debt, id: "b", balance: "1000", dueDate: "2026-12-01" },
  ] };
  const projection = projectDebt(input, today, "custom", 7);
  const points = debtChartPoints(today, 101000, projection);
  assert.equal(points.at(-1).date, "2026-11-09");
  assert.equal(points.at(-1).paid, 0);
  assert.equal(points.at(-1).freed, 2500);
  assert.equal(points.at(-1).balance, 100000);
});
