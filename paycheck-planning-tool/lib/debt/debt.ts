// Browser-only debt models; keep calculations independent of React and future persistence.
import { addDays, cents, dateValue, isDate, isMoney } from "../planner/planner.ts";

export const DEBT_SCHEDULES = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", yearly: "Yearly" } as const;
export type Debt = { id: string; name: string; balance: string; apr: string; minimum: string; planned: string; lastStatementDate?: string; dueDate: string; schedule: keyof typeof DEBT_SCHEDULES };
export const DEBT_STRATEGIES = { snowball: "Snowball", avalanche: "Avalanche", custom: "Custom" } as const;
export const CUSTOM_ROLLOVERS = { snowball: "Snowball — smallest balance first", avalanche: "Avalanche — highest APR first", free: "Free up the money" } as const;
export type DebtStrategy = keyof typeof DEBT_STRATEGIES;
export type CustomRollover = keyof typeof CUSTOM_ROLLOVERS;
// Empty targets are reserved for restored legacy payments; new forms require a debt.
export type ExtraPayment = { id: string; name: string; amount: string; date: string; debtId: string };
// Periods add to regular planned amounts; pauses override every additional budget.
export type ExtraPeriod = { id: string; name: string; amount: string; startDate: string; endDate: string; debtId: string };
export type PaymentPause = { id: string; name: string; startDate: string; endDate: string };
// Principal and interest are separate so recorded lender interest is never guessed.
export type ActualPayment = { id: string; debtId: string; amount: string; interest: string; date: string };
export type DebtPlan = { version: 1; asOf: string; strategy: DebtStrategy; customRollover: CustomRollover; debts: Debt[]; extras: ExtraPayment[]; actuals: ActualPayment[]; periods?: ExtraPeriod[]; pauses?: PaymentPause[] };
export type PaymentRow = { date: string; paid: number; interest: number; freed: number; balance: number; balances: Record<string, number>; paused: boolean; payments: { debtId: string; name: string; amount: number }[] };
export type Projection = { rows: PaymentRow[]; interest: number; paid: number; freed: number; remaining: number; payoffDate: string | null; endDate: string; balances: Record<string, number>; payoffDates: Record<string, string | null> };
export const MAX_DEBTS = 50;
export const MAX_ENTRIES = 500;
const MAX_DAYS = 365 * 30;

export function createDebtPlan(today: string): DebtPlan {
  return { version: 1, asOf: today, strategy: "avalanche", customRollover: "free", debts: [], extras: [], actuals: [] };
}

/** Upgrade additive browser fields without inventing targets or overwriting the backup.
 * Legacy untargeted extras retain their Snowball/Avalanche behavior until edited.
 * Custom requires explicit targets, so users must assign these before selecting it.
 */
export function restoreDebtPlan(value: unknown, today: string): DebtPlan {
  if (!value || typeof value !== "object") throw new Error("Invalid debt plan.");
  const saved = value as Record<string, unknown>;
  const restored = { ...saved, customRollover: saved.customRollover === undefined ? "free" : saved.customRollover,
    extras: Array.isArray(saved.extras) ? saved.extras.map(extra => extra && typeof extra === "object"
      ? { ...extra, debtId: extra.debtId === undefined ? "" : extra.debtId } : extra) : saved.extras };
  const error = debtPlanError(restored, today);
  if (error) throw new Error(error);
  return restored as DebtPlan;
}

const positive = (value: string) => isMoney(value) && cents(value) > 0;
const nameValid = (value: string) => Boolean(value.trim()) && value.trim().length <= 80;
export function debtError(debt: Debt): string | undefined {
  if (!nameValid(debt.name)) return "Enter a debt name of 1–80 characters.";
  if (!positive(debt.balance)) return "Enter a positive opening balance (up to $1 billion).";
  if (!/^\d+(\.\d{1,4})?$/.test(debt.apr) || Number(debt.apr) > 100) return "Enter an APR from 0 to 100%.";
  if (!positive(debt.minimum) || !positive(debt.planned)) return "Minimum and planned payments must be positive amounts.";
  if (cents(debt.planned) < cents(debt.minimum)) return "Planned payment must cover the minimum payment.";
  if (!isDate(debt.dueDate) || !Object.hasOwn(DEBT_SCHEDULES, debt.schedule)) return "Choose a valid due date and recurrence.";
}

export function remainingBalances(plan: DebtPlan): Record<string, number> {
  return Object.fromEntries(plan.debts.map(debt => [debt.id, cents(debt.balance) - plan.actuals
    .filter(payment => payment.debtId === debt.id)
    .reduce((sum, payment) => sum + cents(payment.amount) - cents(payment.interest), 0)]));
}

/** Validate runtime browser data as well as forms before any simulation or save. */
export function debtPlanError(value: unknown, today: string): string | undefined {
  if (!value || typeof value !== "object") return "Invalid debt plan.";
  const plan = value as DebtPlan;
  if (plan.version !== 1 || !isDate(plan.asOf) || plan.asOf > today || plan.asOf < "1900-01-01"
    || !Object.hasOwn(DEBT_STRATEGIES, plan.strategy)) return "Choose a balance date on or before today and a valid strategy.";
  if (!Object.hasOwn(CUSTOM_ROLLOVERS, plan.customRollover)) return "Choose how Custom handles money after payoff.";
  if (!Array.isArray(plan.debts) || !Array.isArray(plan.extras) || !Array.isArray(plan.actuals)
    || plan.debts.length > MAX_DEBTS || plan.extras.length > MAX_ENTRIES || plan.actuals.length > MAX_ENTRIES) return "The debt plan exceeds its entry limits or has an invalid format.";
  // Optional arrays preserve version-1 backups; present values must be fully valid.
  if ((plan.periods !== undefined && !Array.isArray(plan.periods)) || (plan.pauses !== undefined && !Array.isArray(plan.pauses))) return "Invalid payment periods or pauses.";
  for (const entries of [plan.periods ?? [], plan.pauses ?? []]) {
    if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) return "Invalid payment periods or pauses.";
    if (entries.some(entry => !entry || typeof entry !== "object" || typeof entry.id !== "string" || !entry.id || entry.id.length > 200
      || typeof entry.name !== "string" || !nameValid(entry.name)
      || typeof entry.startDate !== "string" || !isDate(entry.startDate) || entry.startDate < plan.asOf
      || typeof entry.endDate !== "string" || !isDate(entry.endDate) || entry.endDate < entry.startDate)
      || new Set(entries.map(entry => entry.id)).size !== entries.length) return "Periods and pauses need a name and an end date on or after their start date, starting on or after the balance date.";
  }
  if ((plan.periods ?? []).some(period => typeof period.amount !== "string" || !positive(period.amount)
    || typeof period.debtId !== "string" || !plan.debts.some(debt => debt.id === period.debtId))) return "Recurring additional payments need a positive amount and a target debt.";
  // Reject overlapping recurring periods for the same debt instead of silently doubling them.
  if ((plan.periods ?? []).some((period, index, periods) => periods.slice(index + 1).some(other => other.debtId === period.debtId
    && period.startDate <= other.endDate && other.startDate <= period.endDate))) return "Recurring periods for the same debt must not overlap. Edit the existing period instead.";
  for (const [entries, fields] of [[plan.debts, ["name", "balance", "apr", "minimum", "planned", "dueDate", "schedule"]],
    [plan.extras, ["name", "amount", "date", "debtId"]], [plan.actuals, ["debtId", "amount", "interest", "date"]]] as const) {
    if (entries.some(entry => !entry || typeof entry !== "object" || typeof entry.id !== "string" || !entry.id || entry.id.length > 200
      || fields.some(field => typeof (entry as unknown as Record<string, unknown>)[field] !== "string"))
      || new Set(entries.map(entry => entry.id)).size !== entries.length) return "Invalid or duplicate entries in the debt plan.";
  }
  for (const debt of plan.debts) {
    const error = debtError(debt);
    if (error) return error;
    // Older backups omit this field and cleared inputs save an empty string.
    const statement = debt.lastStatementDate;
    if (statement !== undefined && statement !== "" && (typeof statement !== "string"
      || !isDate(statement) || statement < "1900-01-01" || statement > today))
      return "Last statement date must be a valid date on or before today.";
  }
  if (plan.extras.some(extra => !nameValid(extra.name) || !positive(extra.amount) || !isDate(extra.date) || extra.date < plan.asOf)) return "Additional payments need a name, positive amount, and date on or after the balance date.";
  if (plan.extras.some(extra => extra.debtId !== "" && !plan.debts.some(debt => debt.id === extra.debtId))) return "Each additional payment must target a debt in this plan.";
  if (plan.strategy === "custom" && plan.extras.some(extra => !extra.debtId)) return "Choose a target debt for each additional payment before using Custom.";
  if (plan.actuals.some(payment => !plan.debts.some(debt => debt.id === payment.debtId) || !positive(payment.amount)
    || !isMoney(payment.interest) || cents(payment.interest) > cents(payment.amount)
    || !isDate(payment.date) || payment.date < plan.asOf || payment.date > today)) return "Recorded payments need a debt, positive amount, valid interest portion, and date between the balance date and today.";
  if (Object.values(remainingBalances(plan)).some(balance => balance < 0)) return "Recorded principal payments exceed a debt's opening balance.";
}

/** Calendar anchors retain the original day after February and other short months. */
export function occursOn(debt: Pick<Debt, "dueDate" | "schedule">, date: string): boolean {
  if (date < debt.dueDate) return false;
  const days = Math.round((dateValue(date) - dateValue(debt.dueDate)) / 86400000);
  if (debt.schedule === "weekly" || debt.schedule === "biweekly") return days % (debt.schedule === "weekly" ? 7 : 14) === 0;
  const anchor = new Date(dateValue(debt.dueDate));
  const current = new Date(dateValue(date));
  const months = (current.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + current.getUTCMonth() - anchor.getUTCMonth();
  const lastDay = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)).getUTCDate();
  return (debt.schedule === "monthly" || months % 12 === 0) && current.getUTCDate() === Math.min(anchor.getUTCDate(), lastDay);
}

/** Forecast future payments only. Actuals reduce principal before the projection starts.
 * Accrue simple daily interest on principal (APR/365); payments settle interest first.
 * Snowball/Avalanche pool amounts above minimums; Custom pays each full planned amount.
 * Custom's payoff preference handles only released recurring budgets, on original dates.
 * Targeted one-time extras pay only their selected debt; unused amounts are freed.
 * Monthly periods are additive targeted budgets. Inclusive pauses override all
 * extras and rollover; regular planned budgets/strategy rules return after the pause.
 */
export function projectDebt(plan: DebtPlan, today: string, strategy = plan.strategy, days = MAX_DAYS): Projection {
  const error = debtPlanError(plan, today);
  if (error) throw new Error(error);
  if (strategy === "custom" && plan.extras.some(extra => !extra.debtId)) throw new Error("Choose a target debt for each additional payment before using Custom.");
  const balances = remainingBalances(plan);
  const accounts = plan.debts.map(debt => {
    // Assume the latest recorded payment settled interest through its date.
    // ISO dates sort chronologically even for out-of-order payment entries.
    const start = plan.actuals.reduce((date, payment) =>
      payment.debtId === debt.id && payment.date > date ? payment.date : date,
      debt.lastStatementDate || plan.asOf);
    const elapsedDays = (dateValue(today) - dateValue(start)) / 86400000;
    const principal = balances[debt.id];
    const dailyRate = Number(debt.apr) / 36500;
    return { debt, principal, dailyRate, interest: principal * dailyRate * elapsedDays };
  });
  const snapshot = () => Object.fromEntries(accounts.map(account => [account.debt.id, account.principal + Math.round(account.interest)]));
  const payoffDates: Record<string, string | null> = Object.fromEntries(accounts.map(account => [account.debt.id, account.principal === 0 ? today : null]));
  const rows: PaymentRow[] = [];
  let totalInterest = 0, totalPaid = 0, totalFreed = 0;
  const total = () => accounts.reduce((sum, account) => sum + account.principal + Math.round(account.interest), 0);
  let endDate = today;
  if (total() === 0) return { rows, interest: 0, paid: 0, freed: 0, remaining: 0, payoffDate: today, endDate, balances: snapshot(), payoffDates };
  for (let day = 0; day <= Math.min(days, MAX_DAYS); day++) {
    const date = addDays(today, day);
    const paused = (plan.pauses ?? []).some(pause => pause.startDate <= date && date <= pause.endDate);
    endDate = date;
    if (day > 0) for (const account of accounts) account.interest += account.principal * account.dailyRate;
    const payments: PaymentRow["payments"] = [];
    let paidInterest = 0;
    function pay(account: typeof accounts[number], budget: number) {
      const interest = Math.round(account.interest);
      const paid = Math.min(budget, account.principal + interest);
      if (!paid) return 0;
      const interestPart = Math.min(interest, paid);
      // Settle fractions at transaction boundaries, keeping currency amounts in cents.
      account.interest = interest - interestPart;
      account.principal -= paid - interestPart;
      paidInterest += interestPart;
      payments.push({ debtId: account.debt.id, name: account.debt.name, amount: paid });
      return paid;
    }
    let extraBudget = 0, freed = 0;
    // Protect all scheduled minimums (or Custom planned amounts) before redirecting money.
    for (const account of accounts.filter(account => occursOn(account.debt, date)
      && !(date === today && plan.actuals.some(payment => payment.debtId === account.debt.id && payment.date === today)))) {
      const released = cents(account.debt.planned) - pay(account, cents(!paused && strategy === "custom" ? account.debt.planned : account.debt.minimum));
      if (paused || (strategy === "custom" && plan.customRollover === "free")) freed += released;
      else extraBudget += released;
    }
    // Explicit targets are honored in every strategy, even if they are not the priority debt.
    // A period repeats monthly on its start-day anchor, clamped at month end.
    const recurring = (plan.periods ?? []).filter(period => date <= period.endDate && occursOn({ dueDate: period.startDate, schedule: "monthly" }, date));
    for (const extra of [...plan.extras.filter(extra => extra.date === date), ...recurring]) {
      if (paused) { freed += cents(extra.amount); continue; }
      if (!extra.debtId) { extraBudget += cents(extra.amount); continue; } // Legacy plans only.
      const target = accounts.find(account => account.debt.id === extra.debtId)!;
      freed += cents(extra.amount) - pay(target, cents(extra.amount));
    }
    const priority = strategy === "custom" ? plan.customRollover : strategy;
    const ordered = [...accounts].sort((a, b) => priority === "snowball"
      ? (a.principal + a.interest) - (b.principal + b.interest) || Number(b.debt.apr) - Number(a.debt.apr) || a.debt.id.localeCompare(b.debt.id)
      : Number(b.debt.apr) - Number(a.debt.apr) || a.principal - b.principal || a.debt.id.localeCompare(b.debt.id));
    for (const account of ordered) { if (extraBudget <= 0) break; extraBudget -= pay(account, extraBudget); }
    freed += extraBudget;
    for (const account of accounts) {
      if (account.principal + Math.round(account.interest) === 0 && !payoffDates[account.debt.id]) payoffDates[account.debt.id] = date;
    }
    totalFreed += freed;
    if (payments.length || freed > 0) {
      const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
      totalPaid += paid; totalInterest += paidInterest;
      rows.push({ date, paid, interest: paidInterest, freed, balance: total(), payments, balances: snapshot(), paused });
    }
    if (total() === 0) return { rows, interest: totalInterest, paid: totalPaid, freed: totalFreed, remaining: 0, payoffDate: date, endDate, balances: snapshot(), payoffDates };
    // Cap runaway projections at $1 trillion to preserve safe cent arithmetic.
    if (total() > 100_000_000_000_000) break;
  }
  return { rows, interest: totalInterest + accounts.reduce((sum, account) => sum + Math.round(account.interest), 0), paid: totalPaid, freed: totalFreed, remaining: total(), payoffDate: null, endDate, balances: snapshot(), payoffDates };
}
