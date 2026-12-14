"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ActualForm, DebtForm, ExtraForm } from "@/components/debt/debt-forms";
import { DebtBalanceChart } from "@/components/debt/debt-balance-chart";
import { DebtStrategyControl } from "@/components/debt/debt-strategy-control";
import { DebtPaymentSchedule } from "@/components/debt/debt-payment-schedule";
import { useDebtStorage } from "@/components/debt/use-debt-storage";
import { SignOutButton } from "@/components/login/sign-out-button";
import { DEBT_SCHEDULES, debtPlanError, projectDebt, remainingBalances, restoreDebtPlan, type Debt, type DebtPlan, type ExtraPayment } from "@/lib/debt/debt";
import { cents, todayString } from "@/lib/planner/planner";
import { formatDate, money } from "@/lib/formatting/format";

function Panel({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-[var(--border)] bg-white p-5 sm:p-6"><h2>{title}</h2><p className="mb-5 mt-2 text-xs leading-5 text-[var(--muted)]">{description}</p>{children}</section>;
}

/** Route component owns storage only; the workspace receives a replaceable plan/save boundary. */
export function DebtPlanner({ userId }: { userId: string }) {
  const { plan, save, loadError, saveError, retryLoad } = useDebtStorage(userId);
  return <div className="mx-auto w-full max-w-7xl px-4 pb-12 sm:px-8">
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] py-6">
      <Link className="text-lg font-bold tracking-tight" href="/">Paycheck <span className="font-normal text-[var(--muted)]">/ debt paydown</span></Link>
      <nav aria-label="Main navigation" className="flex items-center gap-5"><Link href="/" className="text-button">Paycheck planner</Link><SignOutButton hasUnsavedChanges={Boolean(saveError)} /></nav>
    </header>
    <main>
      <div className="py-9 sm:py-12"><p className="eyebrow">A PLAN FOR YOUR NEXT CHAPTER</p><h1>Make room for debt freedom.</h1><p className="intro-copy">Model your payoff strategy, plan extra payments, and track what you’ve paid.</p></div>
      <div className="mb-6 rounded-xl border border-[var(--border)] bg-white p-4 text-xs leading-6 text-[var(--muted)]">
        <strong className="text-[var(--foreground)]">Saved in this browser only.</strong> This debt plan is separate from your paycheck forecast and does not sync across devices. Clearing browser data removes it. Export a backup to keep a copy.
      </div>
      {saveError && <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4" role="alert"><p>Changes are not saved: {saveError}</p><button className="text-button" onClick={() => plan && save(plan)}>Retry saving</button></div>}
      {!plan ? <div className="panel p-6" role="status">{loadError ? <><p>{loadError}</p><button className="text-button mt-3" onClick={retryLoad}>Retry loading</button></> : "Loading your debt plan…"}</div>
        : <DebtWorkspace plan={plan} onSave={save} />}
    </main>
  </div>;
}

/** Forms commit only complete validated snapshots; projections never run on partial drafts. */
function DebtWorkspace({ plan, onSave }: { plan: DebtPlan; onSave: (plan: DebtPlan) => void }) {
  const today = todayString();
  const [debtEditor, setDebtEditor] = useState<Debt | "new" | null>(null);
  const [extraEditor, setExtraEditor] = useState<ExtraPayment | "new" | null>(null);
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState(1);
  const [removeDebtId, setRemoveDebtId] = useState<string | null>(null);
  const [importedPlan, setImportedPlan] = useState<DebtPlan | null>(null);
  // Legacy extras keep their former allocation until explicitly targeted; Custom needs targets.
  const needsTargets = plan.extras.some(extra => !extra.debtId);
  const projections = useMemo(() => ({ snowball: projectDebt(plan, today, "snowball"), avalanche: projectDebt(plan, today, "avalanche"),
    custom: needsTargets ? null : projectDebt(plan, today, "custom") }), [plan, today, needsTargets]);
  const projection = projections[plan.strategy]!;
  const remaining = remainingBalances(plan);
  const opening = plan.debts.reduce((sum, debt) => sum + cents(debt.balance), 0);
  const outstanding = Object.values(remaining).reduce((sum, amount) => sum + amount, 0);
  const principalPaid = opening - outstanding;
  const actualPaid = plan.actuals.reduce((sum, payment) => sum + cents(payment.amount), 0);
  function commit(next: DebtPlan): string | undefined {
    const error = debtPlanError(next, today);
    if (error) return error;
    onSave(next); setNotice("Plan updated."); setPage(1);
  }
  // Export is client-side and includes only this debt plan, never session or account secrets.
  function exportPlan() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `debt-plan-${today}.json`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // Validate before presenting a replacement; importing never silently overwrites the plan.
  async function readBackup(file: File | undefined) {
    if (!file) return;
    setImportedPlan(null);
    try {
      if (file.size > 2_000_000) throw new Error("Choose a debt backup smaller than 2 MB.");
      // Old backups receive the same additive upgrade as plans loaded from browser storage.
      setImportedPlan(restoreDebtPlan(JSON.parse(await file.text()), today));
    } catch (error) {
      setNotice(error instanceof SyntaxError ? "This file is not a valid JSON debt backup." : error instanceof Error ? error.message : "The backup could not be read.");
    }
  }
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-sm"><label htmlFor="balance-date" className="mb-2 block text-xs font-semibold">Opening balances as of</label><input id="balance-date" type="date" min="1900-01-01" max={today} required value={plan.asOf} onChange={e => { const error = commit({ ...plan, asOf: e.target.value }); if (error) setNotice(error); }} /><p className="mt-2 text-xs text-[var(--muted)]">Enter balances before any payments recorded on this date.</p></div>
      <div className="flex flex-wrap items-center gap-3"><button type="button" className="button button-secondary w-auto" onClick={exportPlan}>Export backup</button><div className="max-w-52"><label htmlFor="import-debt" className="mb-2 block text-xs font-semibold">Restore JSON backup</label><input id="import-debt" type="file" accept="application/json,.json" className="h-auto py-2" onChange={e => { void readBackup(e.target.files?.[0]); e.target.value = ""; }} /></div></div>
    </div>
    {importedPlan && <div className="rounded-xl border border-[var(--border)] bg-white p-4" role="alert"><p className="text-sm">Replace this plan with {importedPlan.debts.length} debts, {importedPlan.extras.length} additional payments, and {importedPlan.actuals.length} recorded payments, {importedPlan.periods?.length ?? 0} recurring periods, and {importedPlan.pauses?.length ?? 0} pauses from the backup? Export your current plan first if you want to keep it.</p><div className="mt-3 flex gap-4"><button className="text-button" onClick={() => { const error = commit(importedPlan); if (error) setNotice(error); else { setImportedPlan(null); setDebtEditor(null); setExtraEditor(null); setRecording(false); setRemoveDebtId(null); } }}>Replace with backup</button><button className="text-button" onClick={() => setImportedPlan(null)}>Cancel</button></div></div>}
    <p role="status" className="text-xs text-[var(--green)]">{notice || "Ready. Valid changes save automatically in this browser."}</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {[["Remaining principal", money(outstanding)], ["Principal paid", money(principalPaid)], ["Projected debt-free date", !plan.debts.length ? "Add your debts" : projection.payoffDate ? formatDate(projection.payoffDate, true) : "Beyond 30 years"], ["Estimated future interest", money(projection.interest)]].map(([label, value]) => <div key={label} className="rounded-xl border border-[var(--border)] bg-white p-5"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-3 text-xl font-semibold tracking-tight">{value}</p></div>)}
    </div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
      <div className="space-y-6">
        <Panel title="Your debts" description="Opening balances, rates, and recurring payment budgets.">
          {!plan.debts.length && <p className="mb-5 text-sm text-[var(--muted)]">Add your first debt to see your payoff plan.</p>}
          <ul className="mb-4 divide-y divide-[var(--border)]">{plan.debts.map(debt => <li className="py-4 first:pt-0" key={debt.id}>
            <div className="flex flex-wrap justify-between gap-2"><strong className="break-words">{debt.name}</strong><strong>{money(remaining[debt.id])}</strong></div>
            <p className="mt-2 text-xs leading-6 text-[var(--muted)]">{debt.apr}% APR · {DEBT_SCHEDULES[debt.schedule]} from {formatDate(debt.dueDate, true)}<br />Minimum {money(cents(debt.minimum))} · Planned {money(cents(debt.planned))}</p>
            <div className="mt-2 flex gap-4"><button className="text-button" aria-label={`Edit debt ${debt.name}`} onClick={() => setDebtEditor(debt)}>Edit</button><button className="text-button" aria-label={`Remove debt ${debt.name}`} onClick={() => setRemoveDebtId(debt.id)}>Remove</button></div>
            {/* Removing a debt also removes its recurring extras to keep references valid. */}
            {removeDebtId === debt.id && <div className="mt-3 rounded-lg bg-red-50 p-3 text-xs" role="alert"><p>Remove {debt.name}, its recorded payments, and one-time and recurring additional payments targeting it?</p><div className="mt-2 flex gap-4"><button className="text-button" onClick={() => { commit({ ...plan, debts: plan.debts.filter(item => item.id !== debt.id), actuals: plan.actuals.filter(item => item.debtId !== debt.id), extras: plan.extras.filter(item => item.debtId !== debt.id), periods: (plan.periods ?? []).filter(item => item.debtId !== debt.id) }); setRemoveDebtId(null); setRecording(false); if (extraEditor !== "new" && extraEditor?.debtId === debt.id) setExtraEditor(null); if (debtEditor !== "new" && debtEditor?.id === debt.id) setDebtEditor(null); }}>Remove debt and related payments</button><button className="text-button" onClick={() => setRemoveDebtId(null)}>Keep debt</button></div></div>}
          </li>)}</ul>
          {debtEditor ? <DebtForm key={debtEditor === "new" ? "new" : debtEditor.id} initial={debtEditor === "new" ? undefined : debtEditor} onCancel={() => setDebtEditor(null)} onSave={debt => commit({ ...plan, debts: plan.debts.some(item => item.id === debt.id) ? plan.debts.map(item => item.id === debt.id ? debt : item) : [...plan.debts, debt] })} /> : <button className="button button-secondary" onClick={() => setDebtEditor("new")}>+ Add debt</button>}
        </Panel>
        <DebtPaymentSchedule plan={plan} onSave={commit} />
        <Panel title="Additional payments" description="One-time payments to a debt you select, added to any monthly extras. Minimum-only pauses skip these payments. Past plans remain visible but are not treated as completed payments.">
          {needsTargets && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-xs leading-6">Your existing additional payments have no target debt. They retain their previous strategy allocation. Edit each one to choose a target before using Custom.</p>}
          <ul className="mb-4 divide-y divide-[var(--border)]">{[...plan.extras].sort((a, b) => a.date.localeCompare(b.date)).map(extra => <li key={extra.id} className="py-3 first:pt-0"><div className="flex flex-wrap justify-between gap-2"><strong className="break-words">{extra.name}</strong><span>{money(cents(extra.amount))}</span></div><p className="mt-1 text-xs text-[var(--muted)]">{formatDate(extra.date, true)} / {extra.debtId ? plan.debts.find(debt => debt.id === extra.debtId)?.name : "Choose a target debt"}{extra.date < today ? " · Past plan — record if paid" : ""}</p><div className="mt-2 flex gap-4"><button className="text-button" aria-label={`Edit additional payment ${extra.name}`} onClick={() => setExtraEditor(extra)}>Edit</button><button className="text-button" aria-label={`Remove additional payment ${extra.name}`} onClick={() => { commit({ ...plan, extras: plan.extras.filter(item => item.id !== extra.id) }); if (extraEditor !== "new" && extraEditor?.id === extra.id) setExtraEditor(null); }}>Remove</button></div></li>)}</ul>
          {extraEditor ? <ExtraForm debts={plan.debts} key={extraEditor === "new" ? "new" : extraEditor.id} initial={extraEditor === "new" ? undefined : extraEditor} onCancel={() => setExtraEditor(null)} onSave={extra => commit({ ...plan, extras: plan.extras.some(item => item.id === extra.id) ? plan.extras.map(item => item.id === extra.id ? extra : item) : [...plan.extras, extra] })} /> : <button disabled={!plan.debts.length} className="button button-secondary disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setExtraEditor("new")}>+ Add additional payment</button>}
        </Panel>
        <Panel title="Payment history" description="Record payments confirmed by your lender. Projections are never marked paid automatically.">
          <p className="mb-3 text-sm">Total recorded: <strong>{money(actualPaid)}</strong></p>
          <label htmlFor="debt-progress" className="mb-2 block text-xs text-[var(--muted)]">Principal repaid: {opening ? Math.round(principalPaid / opening * 100) : 0}%</label><progress id="debt-progress" className="mb-4 h-3 w-full accent-[var(--green)]" value={principalPaid} max={opening || 1} />
          <ul className="mb-4 max-h-80 divide-y divide-[var(--border)] overflow-y-auto">{[...plan.actuals].sort((a, b) => b.date.localeCompare(a.date)).map(payment => <li key={payment.id} className="py-3"><strong>{plan.debts.find(debt => debt.id === payment.debtId)?.name}</strong><p className="mt-1 text-xs leading-5 text-[var(--muted)]">{formatDate(payment.date, true)} · {money(cents(payment.amount))} paid<br />Includes {money(cents(payment.interest))} interest</p><button className="text-button mt-1" aria-label={`Remove payment ${payment.date} ${payment.amount}`} onClick={() => commit({ ...plan, actuals: plan.actuals.filter(item => item.id !== payment.id) })}>Remove record</button></li>)}</ul>
          {recording && plan.debts.length ? <ActualForm plan={plan} onCancel={() => setRecording(false)} onSave={payment => commit({ ...plan, actuals: [...plan.actuals, payment] })} /> : <button disabled={!plan.debts.length} className="button button-secondary disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setRecording(true)}>+ Record completed payment</button>}
        </Panel>
      </div>
      <div className="min-w-0 space-y-6">
        <DebtStrategyControl plan={plan} projections={projections} onChange={next => { const error = commit(next); if (error) setNotice(error); }} />
        {/* The graph shares the selected projection with the detailed timeline below. */}
        <DebtBalanceChart projection={projection} opening={outstanding} openingBalances={remaining} debts={plan.debts} startDate={today} strategy={plan.strategy} hasDebts={plan.debts.length > 0} />
        <Panel title="Projected payment timeline" description={`Starts ${formatDate(today, true)}. Shows payment and freed-budget dates; all amounts are estimates.`}>
          {!plan.debts.length ? <p className="text-sm text-[var(--muted)]">Your payment timeline will appear here.</p> : <>
            {!projection.payoffDate && <p role="status" className="mb-4 rounded-lg bg-amber-50 p-3 text-xs leading-6">This plan does not pay off within 30 years, or exceeds the projection’s balance limit. Try increasing payments. Projected remaining balance: {money(projection.remaining)} on {formatDate(projection.endDate, true)}.</p>}
            {outstanding === 0 && <p className="mb-4 text-sm text-[var(--green)]">All recorded principal has been repaid.</p>}
            <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="sr-only">Projected debt payments, freed budgets, interest included, and remaining balance</caption><thead><tr className="border-b border-[var(--border)] text-[var(--muted)]"><th className="py-3 pr-3">Date / debt</th><th className="px-2 py-3 text-right">Payment</th><th className="px-2 py-3 text-right">Interest</th><th className="py-3 pl-2 text-right">Remaining</th></tr></thead><tbody>{projection.rows.slice((page - 1) * 24, page * 24).map(row => <tr key={row.date} className="border-b border-[var(--border)] align-top"><td className="py-4 pr-3"><strong className="whitespace-nowrap">{formatDate(row.date, true)}</strong>{row.paused && <p className="mt-1 text-[var(--muted)]">Minimum-only pause</p>}{row.freed > 0 && <p className="mt-2 text-[var(--green)]">Freed {money(row.freed)}</p>}<ul className="mt-2 space-y-1 text-[var(--muted)]">{row.payments.map((payment, index) => <li key={`${payment.debtId}-${index}`} className="break-words">{payment.name}: {money(payment.amount)}{projection.payoffDates[payment.debtId] === row.date && <span className="ml-1 font-semibold text-[var(--green)]"> · Paid off</span>}</li>)}</ul></td><td className="whitespace-nowrap px-2 py-4 text-right tabular-nums">{money(row.paid)}</td><td className="whitespace-nowrap px-2 py-4 text-right tabular-nums">{money(row.interest)}</td><td className="whitespace-nowrap py-4 pl-2 text-right tabular-nums">{money(row.balance)}</td></tr>)}</tbody></table></div>
            {projection.rows.length > 24 && <div className="mt-4 flex items-center justify-between gap-3"><button disabled={page === 1} className="text-button disabled:opacity-40" onClick={() => setPage(value => value - 1)}>Previous</button><span className="text-xs">Page {page} of {Math.ceil(projection.rows.length / 24)}</span><button disabled={page * 24 >= projection.rows.length} className="text-button disabled:opacity-40" onClick={() => setPage(value => value + 1)}>Next</button></div>}
          </>}
          <details className="mt-6 border-t border-[var(--border)] pt-4 text-xs leading-6 text-[var(--muted)]"><summary className="cursor-pointer font-semibold">Calculation assumptions</summary><p className="mt-3">The projection begins today using opening principal minus recorded principal payments. It excludes fees, new borrowing, changing rates, or variable minimums. Keep opening balances and recorded interest accurate.</p><p className="mt-2">Interest is estimated daily on principal at APR / 365 from the last statement date or, if blank, the opening balance date. A later recorded payment is assumed to settle interest through that day. Payments settle accrued interest first, rounded to cents on each payment. Actual lender calculations may differ. Monthly and yearly due dates clamp to month end without shifting later dates. Weekends and holidays are unchanged.</p><p className="mt-2">Recording a payment today replaces that debt’s scheduled payment today. Additional payments are separate budgets: remove today’s additional payment after recording it to avoid counting it twice. Older planned payments are excluded, and a recorded payment is never automatically created from a projection.</p></details>
        </Panel>
      </div>
    </div>
  </div>;
}
