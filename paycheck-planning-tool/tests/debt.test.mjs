// Financial behavior tests exercise the public domain functions independently of the UI.
import test from "node:test";
import assert from "node:assert/strict";
import { createDebtPlan, debtPlanError, occursOn, projectDebt, remainingBalances, restoreDebtPlan } from "../lib/debt/debt.ts";

const today = "2026-11-02";
const debt = (overrides = {}) => ({ id: "a", name: "Card", balance: "100", apr: "0", minimum: "10", planned: "25", dueDate: today, schedule: "monthly", ...overrides });
const plan = (overrides = {}) => ({ ...createDebtPlan(today), debts: [debt()], ...overrides });

test("zero interest payoff caps the final payment and reconciles principal", () => {
  const result = projectDebt(plan({ debts: [debt({ balance: "60" })] }), today);
  assert.equal(result.payoffDate, "2027-01-02");
  assert.equal(result.paid, 6000);
  assert.equal(result.interest, 0);
  assert.equal(result.remaining, 0);
  assert.equal(result.rows.at(-1).paid, 1000);
});

test("strategies protect scheduled minimums and send excess to the priority debt", () => {
  const input = plan({ debts: [debt({ balance: "100", planned: "30" }), debt({ id: "b", name: "Loan", balance: "200", apr: "25", planned: "10" })] });
  const snowball = projectDebt(input, today, "snowball", 0).rows[0];
  const avalanche = projectDebt(input, today, "avalanche", 0).rows[0];
  const paidTo = (row, id) => row.payments.filter(payment => payment.debtId === id).reduce((sum, payment) => sum + payment.amount, 0);
  assert.equal(paidTo(snowball, "a"), 3000);
  assert.equal(paidTo(snowball, "b"), 1000);
  assert.equal(paidTo(avalanche, "a"), 1000);
  assert.equal(paidTo(avalanche, "b"), 3000);
});

test("paid-off scheduled budgets continue and unused payments spill over", () => {
  const input = plan({ debts: [debt({ balance: "5", planned: "25" }), debt({ id: "b", balance: "100", minimum: "10", planned: "10" })] });
  const result = projectDebt(input, today, "snowball", 31);
  assert.equal(result.rows[0].paid, 3500);
  assert.equal(result.rows[0].balance, 7000);
  assert.equal(result.rows[1].paid, 3500);
  assert.equal(result.rows[1].balance, 3500);
});

test("weekly, biweekly, month-end, and leap-year recurrences keep their anchors", () => {
  assert.equal(occursOn(debt({ dueDate: "2027-01-31" }), "2027-02-28"), true);
  assert.equal(occursOn(debt({ dueDate: "2027-01-31" }), "2027-03-31"), true);
  assert.equal(occursOn(debt({ dueDate: "2027-01-31" }), "2027-03-28"), false);
  assert.equal(occursOn(debt({ dueDate: "2028-02-29", schedule: "yearly" }), "2029-02-28"), true);
  assert.equal(occursOn(debt({ schedule: "weekly" }), "2026-11-09"), true);
  assert.equal(occursOn(debt({ schedule: "biweekly" }), "2026-11-09"), false);
  assert.equal(occursOn(debt({ schedule: "biweekly" }), "2026-11-16"), true);
  assert.equal(occursOn(debt(), "2026-10-02"), false);
});

test("daily interest is paid before principal and sums reconcile at payoff", () => {
  const input = plan({ debts: [debt({ balance: "1000", apr: "36.5", minimum: "100", planned: "100", dueDate: "2026-11-12" })] });
  const result = projectDebt(input, today);
  assert.equal(result.rows[0].interest, 1000); // $1/day for ten days.
  assert.equal(result.rows[0].balance, 91000);
  assert.equal(result.paid, 100000 + result.interest);
  assert.equal(result.remaining, 0);
});

test("extra money caps at the outstanding amount and respects exact dates", () => {
  const input = plan({ debts: [debt({ dueDate: "2026-12-02" })], extras: [{ id: "e", name: "Bonus", amount: "150", date: "2026-11-05", debtId: "a" }] });
  const result = projectDebt(input, today);
  assert.equal(result.rows.length, 1);
  assert.equal(result.payoffDate, "2026-11-05");
  assert.equal(result.paid, 10000);
});

test("actuals subtract principal only and replace that debt's schedule today", () => {
  const input = plan({ actuals: [{ id: "p", debtId: "a", amount: "22", interest: "2", date: today }] });
  assert.deepEqual(remainingBalances(input), { a: 8000 });
  const result = projectDebt(input, today);
  assert.equal(result.rows[0].date, "2026-12-02");
  assert.equal(result.paid, 8000);
});

test("past planned extras do not silently become actual payments", () => {
  const input = plan({ asOf: "2026-10-01", extras: [{ id: "e", name: "Old plan", amount: "100", date: "2026-10-15", debtId: "a" }] });
  assert.equal(projectDebt(input, today).paid, 10000);
  assert.equal(remainingBalances(input).a, 10000);
});

// Custom protects each planned amount before applying any payoff preference.
const paidTo = (row, id) => row.payments.filter(payment => payment.debtId === id).reduce((sum, payment) => sum + payment.amount, 0);

test("Custom keeps the full planned amount on its original debt in all payoff preferences", () => {
  for (const customRollover of ["snowball", "avalanche", "free"]) {
    const input = plan({ strategy: "custom", customRollover, debts: [
      debt({ balance: "1000", minimum: "50", planned: "150" }),
      debt({ id: "b", balance: "100", apr: "25", minimum: "10", planned: "10" }),
    ] });
    const result = projectDebt(input, today, "custom", 0);
    assert.equal(paidTo(result.rows[0], "a"), 15000);
    assert.equal(paidTo(result.rows[0], "b"), 1000);
    assert.equal(result.freed, 0);
  }
});

test("Custom redirects only the final unused recurring budget by the selected priority", () => {
  for (const customRollover of ["snowball", "avalanche", "free"]) {
    const input = plan({ strategy: "custom", customRollover, debts: [
      debt({ balance: "40", planned: "100" }),
      debt({ id: "b", balance: "1000", planned: "30" }),
      debt({ id: "c", balance: "2000", apr: "25", planned: "50" }),
    ] });
    const result = projectDebt(input, today, "custom", 0);
    assert.equal(paidTo(result.rows[0], "a"), 4000);
    assert.equal(paidTo(result.rows[0], "b"), customRollover === "snowball" ? 9000 : 3000);
    assert.equal(paidTo(result.rows[0], "c"), customRollover === "avalanche" ? 11000 : 5000);
    assert.equal(result.freed, customRollover === "free" ? 6000 : 0);
    assert.equal(result.paid + result.freed, 18000);
  }
});

test("freed weekly budgets keep their dates without changing another debt's monthly schedule", () => {
  const input = plan({ strategy: "custom", customRollover: "snowball", debts: [
    debt({ balance: "20", minimum: "10", planned: "30", schedule: "weekly" }),
    debt({ id: "b", balance: "1000", planned: "50", dueDate: "2026-11-05" }),
  ] });
  const result = projectDebt(input, today, "custom", 14);
  assert.deepEqual(result.rows.map(row => row.date), [today, "2026-11-05", "2026-11-09", "2026-11-16"]);
  assert.equal(paidTo(result.rows[0], "b"), 1000);
  assert.equal(paidTo(result.rows[1], "b"), 5000);
  assert.equal(paidTo(result.rows[2], "b"), 3000);
  assert.equal(paidTo(result.rows[3], "b"), 3000);
});

test("Free up the money records freed-only dates and does not redirect after payoff", () => {
  const input = plan({ strategy: "custom", customRollover: "free", debts: [
    debt({ balance: "20", minimum: "10", planned: "30", schedule: "weekly" }),
    debt({ id: "b", balance: "1000", planned: "50", dueDate: "2026-11-05" }),
  ] });
  const result = projectDebt(input, today, "custom", 14);
  assert.equal(result.paid, 7000);
  assert.equal(result.freed, 7000);
  assert.equal(result.rows[2].paid, 0);
  assert.equal(result.rows[2].freed, 3000);
  assert.equal(result.rows[3].balance, 95000);
});

test("additional payments honor their target in all strategies and cap at that debt's balance", () => {
  for (const strategy of ["snowball", "avalanche", "custom"]) {
    const input = plan({ strategy, debts: [debt({ balance: "1000", apr: "30", dueDate: "2027-01-01" }),
      debt({ id: "b", balance: "100", dueDate: "2027-01-01" })],
      extras: [{ id: "e", name: "Bonus", amount: "150", date: today, debtId: "b" }] });
    const result = projectDebt(input, today, strategy, 0);
    assert.equal(paidTo(result.rows[0], "a"), 0);
    assert.equal(paidTo(result.rows[0], "b"), 10000);
    assert.equal(result.freed, 5000);
  }
});

test("Custom covers planned payments before extra payments and rollover, irrespective of debt order", () => {
  const a = debt({ balance: "20", planned: "100" });
  const b = debt({ id: "b", balance: "1000", planned: "100" });
  for (const debts of [[a, b], [b, a]]) {
    const input = plan({ strategy: "custom", customRollover: "snowball", debts,
      extras: [{ id: "e", name: "Bonus", amount: "10", date: today, debtId: "b" }] });
    const result = projectDebt(input, today, "custom", 0);
    assert.equal(paidTo(result.rows[0], "a"), 2000);
    assert.equal(paidTo(result.rows[0], "b"), 19000);
    assert.equal(result.paid + result.freed, 21000);
  }
});

test("Custom reconciles interest and principal without changing actual-payment treatment", () => {
  for (const customRollover of ["snowball", "avalanche", "free"]) {
    const input = plan({ strategy: "custom", customRollover, debts: [debt({ balance: "1000", apr: "36.5", planned: "100" })],
      actuals: [{ id: "p", debtId: "a", amount: "110", interest: "10", date: today }] });
    const result = projectDebt(input, today);
    assert.equal(result.paid, 90000 + result.interest);
    assert.equal(result.rows[0].date, "2026-12-02");
    assert.equal(result.remaining, 0);
    assert.ok(result.payoffDate);
  }
});

test("old plans and backups upgrade without guessing targets or changing their projection", () => {
  const legacy = plan({ extras: [{ id: "e", name: "Bonus", amount: "50", date: today }] });
  delete legacy.customRollover;
  const original = JSON.stringify(legacy);
  const restored = restoreDebtPlan(legacy, today);
  assert.equal(restored.customRollover, "free");
  assert.equal(restored.extras[0].debtId, "");
  assert.equal(projectDebt(restored, today).rows[0].paid, 7500);
  assert.equal(JSON.stringify(legacy), original);
  assert.match(debtPlanError({ ...restored, strategy: "custom" }, today), /target/);
  assert.throws(() => projectDebt(restored, today, "custom"), /target/);
  assert.equal(debtPlanError({ ...restored, strategy: "custom", extras: [{ ...restored.extras[0], debtId: "a" }] }, today), undefined);
  const current = { ...restored, customRollover: "avalanche", extras: [{ ...restored.extras[0], debtId: "a" }] };
  assert.deepEqual(restoreDebtPlan(JSON.parse(JSON.stringify(current)), today), current);
});

test("invalid payoff preferences and deleted or malformed additional-payment targets are rejected", () => {
  assert.ok(debtPlanError(plan({ customRollover: "invalid" }), today));
  for (const debtId of ["missing-debt", null, 7]) {
    assert.ok(debtPlanError(plan({ extras: [{ id: "e", name: "Bonus", amount: "50", date: today, debtId }] }), today));
  }
  assert.throws(() => restoreDebtPlan({ ...plan(), version: 99 }, today));
  assert.throws(() => restoreDebtPlan({ ...plan(), customRollover: null }, today));
});

test("underfunded plans stop at the horizon and report unpaid interest", () => {
  const result = projectDebt(plan({ debts: [debt({ balance: "10000", apr: "100", minimum: "1", planned: "1" })] }), today, "avalanche", 90);
  assert.equal(result.payoffDate, null);
  assert.ok(result.remaining > 1000000);
  assert.ok(result.interest > result.paid);
});

test("saved plans and forms reject malformed values, overpayments, and future actuals", () => {
  for (const input of [null, {}, { ...plan(), debts: [null] }, { ...plan(), debts: [debt({ apr: "NaN" })] },
    { ...plan(), debts: [debt({ minimum: "50" })] }, { ...plan(), debts: [debt({ dueDate: "2026-02-30" })] },
    { ...plan(), actuals: [{ id: "p", debtId: "a", amount: "101", interest: "0", date: today }] },
    { ...plan(), actuals: [{ id: "p", debtId: "a", amount: "10", interest: "0", date: "2026-11-03" }] },
    { ...plan(), debts: [debt(), debt()] }, { ...plan(), strategy: "unknown" }]) {
    assert.ok(debtPlanError(input, today));
  }
  assert.equal(debtPlanError(plan(), today), undefined);
  assert.equal(projectDebt(createDebtPlan(today), today).rows.length, 0);
});

// Reproduce a 30-day cycle with only ten days remaining when the plan is viewed.
test("first payment includes interest accrued before today across strategies", () => {
  const card = debt({ balance: "3500", apr: "10", planned: "100", dueDate: "2026-11-12", lastStatementDate: "2026-10-13" });
  for (const strategy of ["custom", "avalanche", "snowball"]) {
    const result = projectDebt(plan({ debts: [card] }), today, strategy, 40);
    assert.equal(result.rows[0].interest, 2877);
    assert.equal(result.rows[1].interest, 2818);
  }
  assert.ok(debtPlanError(plan({ debts: [{ ...card, lastStatementDate: "2026-11-03" }] }), today));
});

// New debts and older backups share the opening date until a payment settles interest.
test("blank and omitted statement dates respect opening balances and recorded payments", () => {
  for (const lastStatementDate of ["", undefined]) {
    const input = plan({ asOf: "2026-10-23", debts: [debt({ lastStatementDate, apr: "36.5" })] });
    assert.equal(projectDebt(input, today).rows[0].interest, 100);
    input.actuals.push({ id: "p", debtId: "a", amount: "11", interest: "1", date: "2026-10-31" });
    assert.equal(projectDebt(input, today).rows[0].interest, 18);
  }
});
