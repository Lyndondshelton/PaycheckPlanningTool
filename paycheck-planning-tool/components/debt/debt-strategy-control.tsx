"use client";

import { CUSTOM_ROLLOVERS, DEBT_STRATEGIES, type CustomRollover, type DebtPlan, type DebtStrategy, type Projection } from "@/lib/debt/debt";
import { formatDate, money } from "@/lib/formatting/format";

/** Keep allocation choices and their explanations together; previews share the calculator. */
export function DebtStrategyControl({ plan, projections, onChange }: {
  plan: DebtPlan; projections: Record<DebtStrategy, Projection | null>; onChange: (plan: DebtPlan) => void;
}) {
  return <section className="rounded-2xl border border-[var(--border)] bg-white p-5 sm:p-6" aria-labelledby="debt-strategy-heading">
    <h2 id="debt-strategy-heading">Choose your strategy</h2>
    <p className="mb-5 mt-2 text-xs leading-5 text-[var(--muted)]">Compare three approaches using the same debts and payment amounts.</p>
    <div className="grid gap-3 sm:grid-cols-3">
      {(Object.keys(DEBT_STRATEGIES) as DebtStrategy[]).map(strategy => {
        const result = projections[strategy];
        return <button type="button" key={strategy} aria-pressed={plan.strategy === strategy} disabled={!result}
          onClick={() => onChange({ ...plan, strategy })}
          className={`min-w-0 rounded-xl border p-4 text-left disabled:cursor-not-allowed disabled:opacity-60 ${plan.strategy === strategy ? "border-[var(--green)] bg-[#f0f5ed]" : "border-[var(--border)]"}`}>
          <strong className="block">{DEBT_STRATEGIES[strategy]}</strong>
          <span className="mt-1 block text-xs leading-5 text-[var(--muted)]">{strategy === "custom" ? "Your planned amounts first" : strategy === "snowball" ? "Smallest balance first" : "Highest APR first"}</span>
          <span className="mt-4 block text-sm">{!result ? "Assign extra payment targets first" : !plan.debts.length ? "Add debts to compare" : result.payoffDate ? formatDate(result.payoffDate, true) : "Beyond projection limit"}</span>
          {result && <span className="mt-1 block text-xs text-[var(--muted)]">{money(result.interest)} estimated interest</span>}
        </button>;
      })}
    </div>
    {plan.strategy === "custom" ? <div className="mt-5 space-y-3">
      <label htmlFor="custom-rollover" className="block text-xs font-semibold">After a debt is paid off</label>
      <select id="custom-rollover" value={plan.customRollover} onChange={event => onChange({ ...plan, customRollover: event.target.value as CustomRollover })}>
        {Object.entries(CUSTOM_ROLLOVERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <p className="text-xs leading-6 text-[var(--muted)]">Each debt receives its full planned amount on its own due dates, capped at what it owes. {plan.customRollover === "free"
        ? "Unused portions of final payments and future budgets for paid-off debts are freed instead of paid toward other debts."
        : `Unused portions of final payments and future budgets for paid-off debts go to the ${plan.customRollover === "snowball" ? "smallest remaining balance" : "highest APR"} after all scheduled planned payments are covered. Redirected budgets keep their original dates.`}</p>
      <p className="text-xs leading-6 text-[var(--muted)]">Freed through {formatDate(projections.custom!.endDate, true)}: <strong>{money(projections.custom!.freed)}</strong>. This counts unused budgets through the projection end, including the payoff date; it does not change your paycheck forecast.</p>
    </div> : <p className="mt-4 text-xs leading-6 text-[var(--muted)]">Each debt receives its minimum on its due date. Amounts above minimums go to the priority debt. Paid-off debts keep contributing their planned budgets on their original schedules. Use Custom to keep each planned amount assigned to its debt.</p>}
    {/* A pause overrides every strategy's usual additional-payment/rollover behavior. */}
    <p className="mt-3 text-xs leading-6 text-[var(--muted)]">Additional payments go only to their selected debt; unused amounts are freed. During minimum-only pauses, all strategies pay only outstanding minimums and free additional budgets. After a pause, regular planned amounts and these rollover rules resume.</p>
  </section>;
}
