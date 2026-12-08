"use client";

import { useState, type FormEvent } from "react";
import type { DebtPlan, ExtraPeriod, PaymentPause } from "@/lib/debt/debt";
import { todayString } from "@/lib/planner/planner";
import { formatDate, money } from "@/lib/formatting/format";
import { Field } from "@/components/planner/ui";

type Editor = { kind: "period"; initial?: ExtraPeriod } | { kind: "pause"; initial?: PaymentPause };

/** Keep scheduling drafts local; only validated complete plans reach storage/projections. */
export function DebtPaymentSchedule({ plan, onSave }: { plan: DebtPlan; onSave: (plan: DebtPlan) => string | undefined }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const periods = plan.periods ?? [];
  const pauses = plan.pauses ?? [];
  const [error, setError] = useState("");
  function remove(kind: Editor["kind"], id: string) {
    const problem = onSave(kind === "period" ? { ...plan, periods: periods.filter(entry => entry.id !== id) } : { ...plan, pauses: pauses.filter(entry => entry.id !== id) });
    setError(problem ?? "");
    if (!problem) setEditor(null);
  }
  return <section className="rounded-2xl border border-[var(--border)] bg-white p-5 sm:p-6" aria-labelledby="payment-periods-heading">
    <h2 id="payment-periods-heading">Payment periods &amp; pauses</h2>
    <p className="mt-2 text-xs leading-6 text-[var(--muted)]">Plan extra payments for a few months, take a break, then resume. Monthly periods add to your regular planned amounts and any one-time payments. To use periods as your only extras, set each debt’s regular planned amount equal to its minimum.</p>
    <h3 className="mt-5 text-sm font-semibold">Monthly additional payments</h3>
    {!periods.length && <p className="mt-2 text-xs text-[var(--muted)]">No recurring additional payments yet.</p>}
    <ul className="divide-y divide-[var(--border)]">{[...periods].sort((a, b) => a.startDate.localeCompare(b.startDate)).map(period => <li key={period.id} className="py-3 text-xs leading-6">
      <strong className="break-words">{period.name}</strong><p>{money(Number(period.amount) * 100)} monthly toward {plan.debts.find(debt => debt.id === period.debtId)?.name}</p>
      <p>{formatDate(period.startDate, true)} through {formatDate(period.endDate, true)}</p>
      <div className="flex gap-4"><button type="button" className="text-button" aria-label={`Edit period ${period.name}`} onClick={() => setEditor({ kind: "period", initial: period })}>Edit</button><button type="button" className="text-button" aria-label={`Remove period ${period.name}`} onClick={() => remove("period", period.id)}>Remove</button></div>
    </li>)}</ul>
    <h3 className="mt-5 text-sm font-semibold">Minimum-only pauses</h3>
    <p className="mt-2 text-xs leading-6 text-[var(--muted)]">During a pause, only minimums continue. Regular extras, monthly extras, and one-time extras are freed for other uses, including budgets from paid-off debts. Paused extras are skipped, not deferred. All dates are inclusive; the next day restores your planned amounts and selected strategy’s rollover rules.</p>
    {!pauses.length && <p className="mt-2 text-xs text-[var(--muted)]">No pauses scheduled.</p>}
    <ul className="divide-y divide-[var(--border)]">{[...pauses].sort((a, b) => a.startDate.localeCompare(b.startDate)).map(pause => <li key={pause.id} className="py-3 text-xs leading-6">
      <strong className="break-words">{pause.name}</strong><p>{formatDate(pause.startDate, true)} through {formatDate(pause.endDate, true)}</p>
      <div className="flex gap-4"><button type="button" className="text-button" aria-label={`Edit pause ${pause.name}`} onClick={() => setEditor({ kind: "pause", initial: pause })}>Edit</button><button type="button" className="text-button" aria-label={`Remove pause ${pause.name}`} onClick={() => remove("pause", pause.id)}>Remove</button></div>
    </li>)}</ul>
    {error && <p className="field-error" role="alert">{error}</p>}
    {editor ? <ScheduleForm key={`${editor.kind}-${editor.initial?.id ?? "new"}`} editor={editor} plan={plan} onSave={onSave} onClose={() => setEditor(null)} /> : <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" disabled={!plan.debts.length} className="button button-secondary disabled:opacity-50" onClick={() => setEditor({ kind: "period" })}>+ Monthly extra period</button>
      <button type="button" className="button button-secondary" onClick={() => setEditor({ kind: "pause" })}>+ Minimum-only pause</button>
    </div>}
  </section>;
}

/** A monthly period uses the start date's day, keeping that anchor after short months. */
function ScheduleForm({ editor, plan, onSave, onClose }: { editor: Editor; plan: DebtPlan; onSave: (plan: DebtPlan) => string | undefined; onClose: () => void }) {
  const initial = editor.initial;
  const [draft, setDraft] = useState({ id: initial?.id ?? "", name: initial?.name ?? "", startDate: initial?.startDate ?? todayString(), endDate: initial?.endDate ?? todayString(), amount: initial && "amount" in initial ? initial.amount : "", debtId: initial && "debtId" in initial ? initial.debtId : plan.debts[0]?.id ?? "" });
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const entry = { ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() };
    const problem = editor.kind === "period"
      ? onSave({ ...plan, periods: [...(plan.periods ?? []).filter(period => period.id !== entry.id), entry] })
      : onSave({ ...plan, pauses: [...(plan.pauses ?? []).filter(pause => pause.id !== entry.id), { id: entry.id, name: entry.name, startDate: entry.startDate, endDate: entry.endDate }] });
    if (problem) setError(problem); else onClose();
  }
  return <form onSubmit={submit} className="mt-5 grid gap-4 border-t border-[var(--border)] pt-5">
    <h3>{initial ? "Edit" : "Add"} {editor.kind === "period" ? "monthly extra period" : "minimum-only pause"}</h3>
    <Field id="schedule-name" label="Name"><input id="schedule-name" required maxLength={80} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></Field>
    {editor.kind === "period" && <>
      <Field id="schedule-debt" label="Target debt"><select id="schedule-debt" required value={draft.debtId} onChange={event => setDraft({ ...draft, debtId: event.target.value })}>{plan.debts.map(debt => <option key={debt.id} value={debt.id}>{debt.name}</option>)}</select></Field>
      <Field id="schedule-amount" label="Additional amount each month ($)"><input id="schedule-amount" type="number" min="0.01" max="1000000000" step="0.01" required value={draft.amount} onChange={event => setDraft({ ...draft, amount: event.target.value })} /></Field>
      <p className="text-xs leading-6 text-[var(--muted)]">The first payment is on the start date, then monthly on that day through the end date. Short months use their last day. One-time payments add to this amount; overlapping periods for the same debt are not allowed.</p>
    </>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="schedule-start" label="Start date"><input id="schedule-start" type="date" min={plan.asOf} max="9998-12-31" required value={draft.startDate} onChange={event => setDraft({ ...draft, startDate: event.target.value })} /></Field>
      <Field id="schedule-end" label="End date (inclusive)"><input id="schedule-end" type="date" min={draft.startDate} max="9998-12-31" required value={draft.endDate} onChange={event => setDraft({ ...draft, endDate: event.target.value })} /></Field>
    </div>
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className="flex gap-4"><button type="submit" className="button button-primary">Save {editor.kind === "period" ? "period" : "pause"}</button><button type="button" className="text-button" onClick={onClose}>Cancel</button></div>
  </form>;
}
