// Verify changing payment plans against hand-calculated balances and the shared graph data.
import test from "node:test";
import assert from "node:assert/strict";
import { createDebtPlan, debtPlanError, projectDebt, remainingBalances, restoreDebtPlan } from "../lib/debt/debt.ts";
import { debtChartPoints } from "../lib/debt/chart.ts";

const today = "2027-01-01";
const debt = (overrides = {}) => ({ id: "a", name: "Card", balance: "1000", apr: "0", minimum: "10", planned: "30", dueDate: today, schedule: "monthly", ...overrides });
const period = (overrides = {}) => ({ id: "period", name: "Winter extras", amount: "50", startDate: today, endDate: "2027-04-01", debtId: "a", ...overrides });
const pause = (overrides = {}) => ({ id: "pause", name: "Break", startDate: "2027-02-01", endDate: "2027-03-31", ...overrides });
const plan = (overrides = {}) => ({ ...createDebtPlan(today), debts: [debt()], ...overrides });
const paidTo = (row, id) => row.payments.filter(payment => payment.debtId === id).reduce((sum, payment) => sum + payment.amount, 0);

test("all strategies pay only minimums during inclusive pauses, skip extras, then resume", () => {
  for (const strategy of ["snowball", "avalanche", "custom"]) {
    const input = plan({ strategy, periods: [period()], pauses: [pause()], extras: [
      { id: "e", name: "One-time extra", amount: "20", date: "2027-02-01", debtId: "a" },
    ] });
    const projection = projectDebt(input, today, strategy, 90);
    assert.deepEqual(projection.rows.map(row => row.paid), [8000, 1000, 1000, 8000]);
    assert.deepEqual(projection.rows.map(row => row.freed), [0, 9000, 7000, 0]);
    assert.deepEqual(projection.rows.map(row => row.paused), [false, true, true, false]);
    assert.equal(projection.remaining, 82000);
    assert.equal(remainingBalances(input).a, 100000); // Planned edits never change actual principal.
  }
});

test("paid-off debt budgets are freed during a pause, then follow selected rollover rules", () => {
  for (const strategy of ["snowball", "avalanche", "custom"]) {
    const input = plan({ strategy, customRollover: "snowball", debts: [debt({ balance: "5" }), debt({ id: "b", planned: "10" })], pauses: [pause()] });
    const rows = projectDebt(input, today, strategy, 90).rows;
    assert.equal(paidTo(rows[0], "b"), 3500);
    assert.equal(paidTo(rows[1], "b"), 1000);
    assert.equal(rows[1].freed, 3000);
    assert.equal(paidTo(rows[2], "b"), 1000);
    assert.equal(paidTo(rows[3], "b"), 4000);
  }
});

test("recurring extras keep month-end anchors and do not run after their end date", () => {
  const input = plan({ debts: [debt({ planned: "10", dueDate: "2027-06-01" })], periods: [period({ startDate: "2027-01-31", endDate: "2027-03-31" })] });
  const rows = projectDebt(input, today, "custom", 120).rows;
  assert.deepEqual(rows.map(row => row.date), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(rows.map(row => row.paid), [5000, 5000, 5000]);
});

test("individual entries add to periods, honor targets, and cap at the target balance", () => {
  const input = plan({ debts: [debt({ balance: "60", planned: "10" }), debt({ id: "b", planned: "10" })], periods: [period()], extras: [{ id: "e", name: "Extra", amount: "20", date: today, debtId: "a" }] });
  const result = projectDebt(input, today, "avalanche", 0);
  assert.equal(paidTo(result.rows[0], "a"), 6000);
  assert.equal(paidTo(result.rows[0], "b"), 1000);
  assert.equal(result.freed, 2000);
  assert.equal(result.payoffDates.a, today);
  assert.equal(result.payoffDates.b, null);
});

test("per-debt chart snapshots sum to total balance including horizon interest", () => {
  const input = plan({ debts: [debt({ apr: "36.5" }), debt({ id: "b", apr: "20" })], pauses: [pause()] });
  const result = projectDebt(input, today, "avalanche", 100);
  const points = debtChartPoints(today, 200000, result, remainingBalances(input));
  for (const point of points) assert.equal(Object.values(point.balances).reduce((a, b) => a + b, 0), point.balance);
  assert.deepEqual(points.at(-1).balances, result.balances);
});

test("old saves keep the same forecast and new schedules survive backup restore", () => {
  const legacy = plan();
  assert.deepEqual(projectDebt(restoreDebtPlan(JSON.parse(JSON.stringify(legacy)), today), today), projectDebt(legacy, today));
  const scheduled = plan({ periods: [period()], pauses: [pause()] });
  assert.deepEqual(restoreDebtPlan(JSON.parse(JSON.stringify(scheduled)), today), scheduled);
});

test("monthly extras advance estimated payoff and reduce interest; pauses reflect the lost payments", () => {
  const input = plan({ debts: [debt({ apr: "12", minimum: "30", planned: "30" })] });
  const baseline = projectDebt(input, today);
  const scheduled = { ...input, periods: [period({ amount: "100", endDate: "2030-01-01" })] };
  const accelerated = projectDebt(scheduled, today);
  const withPause = projectDebt({ ...scheduled, pauses: [pause()] }, today);
  assert.ok(accelerated.payoffDate < baseline.payoffDate);
  assert.ok(accelerated.interest < baseline.interest);
  assert.ok(withPause.payoffDate > accelerated.payoffDate);
  assert.ok(withPause.interest > accelerated.interest);
});

test("malformed, overlapping, and orphaned schedule entries are rejected", () => {
  for (const override of [
    { periods: null }, { pauses: {} }, { periods: [period({ amount: "0" })] },
    { periods: [period({ debtId: "missing" })] }, { pauses: [pause({ endDate: today })] },
    { periods: [period({ startDate: "2026-12-31" })] },
    { periods: [period(), period({ id: "p2", startDate: "2027-04-01" })] },
    { pauses: [pause(), pause()] },
  ]) assert.ok(debtPlanError(plan(override), today));
  assert.equal(debtPlanError(plan({ periods: [period(), period({ id: "p2", startDate: "2027-04-02", endDate: "2027-05-01" })] }), today), undefined);
});
