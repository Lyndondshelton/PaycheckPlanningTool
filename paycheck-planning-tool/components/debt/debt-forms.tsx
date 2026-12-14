"use client";

import { useState, type FormEvent } from "react";
import { DEBT_SCHEDULES, type ActualPayment, type Debt, type DebtPlan, type ExtraPayment } from "@/lib/debt/debt";
import { todayString } from "@/lib/planner/planner";
import { Field } from "@/components/planner/ui";

type Save<T> = (entry: T) => string | undefined;
const amountProps = { type: "number", min: "0.01", max: "1000000000", step: "0.01", required: true } as const;
const dateProps = { type: "date", min: "1900-01-01", max: "9998-12-31", required: true } as const;

/** Drafts stay separate from saved entries so incomplete edits never affect projections. */
export function DebtForm({ initial, onSave, onCancel }: { initial?: Debt; onSave: Save<Debt>; onCancel: () => void }) {
  const [draft, setDraft] = useState<Debt>(initial ?? { id: "", name: "", balance: "", apr: "", minimum: "", planned: "", dueDate: todayString(), schedule: "monthly" });
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const problem = onSave({ ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() });
    if (problem) setError(problem); else onCancel();
  }
  return <form onSubmit={submit} className="grid gap-4 border-t border-[var(--border)] pt-5">
    <h3>{initial ? "Edit debt" : "Add a debt"}</h3>
    <Field id="debt-name" label="Debt name"><input id="debt-name" required maxLength={80} placeholder="e.g. Credit card" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="debt-balance" label="Opening balance ($)"><input id="debt-balance" {...amountProps} value={draft.balance} onChange={e => setDraft({ ...draft, balance: e.target.value })} /></Field>
      <Field id="debt-apr" label="APR (%)"><input id="debt-apr" type="number" required min="0" max="100" step="0.0001" value={draft.apr} onChange={e => setDraft({ ...draft, apr: e.target.value })} /></Field>
      <Field id="debt-minimum" label="Minimum per due date ($)"><input id="debt-minimum" {...amountProps} value={draft.minimum} onChange={e => setDraft({ ...draft, minimum: e.target.value })} /></Field>
      <Field id="debt-planned" label="Planned per due date ($)"><input id="debt-planned" {...amountProps} value={draft.planned} onChange={e => setDraft({ ...draft, planned: e.target.value })} /></Field>
      {/* Accrual and recurring payments have independent start dates. */}
      <div className="sm:col-span-2">
        <Field id="debt-statement" label="Last statement date (optional)">
          <input id="debt-statement" {...dateProps} required={false} max={todayString()}
            aria-describedby="statement-help" value={draft.lastStatementDate ?? ""}
            onChange={e => setDraft({ ...draft, lastStatementDate: e.target.value })} />
        </Field>
        <p id="statement-help" className="mt-1 text-xs leading-5 text-[var(--muted)]">
          No statement yet? Leave this blank and enter the expected first due date below.
          Interest will start on the plan’s opening balance date.
        </p>
      </div>
      <Field id="debt-due" label="First due date"><input id="debt-due" {...dateProps} value={draft.dueDate} onChange={e => setDraft({ ...draft, dueDate: e.target.value })} /></Field>
      <Field id="debt-schedule" label="Repeats"><select id="debt-schedule" value={draft.schedule} onChange={e => setDraft({ ...draft, schedule: e.target.value as Debt["schedule"] })}>{Object.entries(DEBT_SCHEDULES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
    </div>
    <p className="text-xs leading-5 text-[var(--muted)]">Custom applies the full planned amount to this debt. Snowball and Avalanche apply its minimum, then direct the amount above the minimum to the priority debt.</p>
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className="flex gap-4"><button className="button button-primary" type="submit">Save debt</button><button className="text-button" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}

/** New and edited one-time extras require an explicit target in every strategy. */
export function ExtraForm({ initial, debts, onSave, onCancel }: { initial?: ExtraPayment; debts: Debt[]; onSave: Save<ExtraPayment>; onCancel: () => void }) {
  const [draft, setDraft] = useState<ExtraPayment>(initial ?? { id: "", name: "", amount: "", date: todayString(), debtId: "" });
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!debts.some(debt => debt.id === draft.debtId)) { setError("Choose a target debt for this additional payment."); return; }
    const problem = onSave({ ...draft, id: draft.id || crypto.randomUUID(), name: draft.name.trim() });
    if (problem) setError(problem); else onCancel();
  }
  return(
     <form onSubmit={submit} className="grid gap-4 border-t border-[var(--border)] pt-5">
      <h3>{initial ? "Edit additional payment" : "Add an additional payment"}</h3>
      <Field id="extra-name" label="Payment name"><input id="extra-name" required maxLength={80} placeholder="e.g. Tax refund" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></Field>
      <Field id="extra-debt" label="Target debt"><select id="extra-debt" required value={draft.debtId} onChange={e => setDraft({ ...draft, debtId: e.target.value })}><option value="" disabled>Select a debt</option>{debts.map(debt => <option key={debt.id} value={debt.id}>{debt.name}</option>)}</select></Field>
      <Field id="extra-amount" label="Amount ($)"><input id="extra-amount" {...amountProps} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></Field>
      <Field id="extra-date" label="Additional payment date"><input id="extra-date" {...dateProps} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></Field>
      <p className="text-xs leading-5 text-[var(--muted)]">
        This payment goes only to the selected debt in every strategy. If it exceeds what that debt owes, the unused amount is freed rather than sent to another debt.
      </p>
      {error &&
          <p className="field-error" role="alert">{error}</p>
      }
      <div className="flex gap-4">
        <button className="button button-primary" type="submit">Save payment</button>
        <button className="text-button" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** Lender-reported interest lets the ledger track principal without simulating past interest. */
export function ActualForm({ plan, onSave, onCancel }: { plan: DebtPlan; onSave: Save<ActualPayment>; onCancel: () => void }) {
  const [draft, setDraft] = useState<ActualPayment>({ id: "", debtId: plan.debts[0]?.id ?? "", amount: "", interest: "0", date: todayString() });
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    const problem = onSave({ ...draft, id: crypto.randomUUID() });
    if (problem) setError(problem); else onCancel();
  }
  return <form onSubmit={submit} className="grid gap-4 border-t border-[var(--border)] pt-5">
    <h3>Record a completed payment</h3>
    <Field id="actual-debt" label="Debt"><select id="actual-debt" required value={draft.debtId} onChange={e => setDraft({ ...draft, debtId: e.target.value })}>{plan.debts.map(debt => <option key={debt.id} value={debt.id}>{debt.name}</option>)}</select></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="actual-amount" label="Total paid ($)"><input id="actual-amount" {...amountProps} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></Field>
      <Field id="actual-interest" label="Interest portion ($)"><input id="actual-interest" {...amountProps} min="0" value={draft.interest} onChange={e => setDraft({ ...draft, interest: e.target.value })} /></Field>
    </div>
    <Field id="actual-date" label="Payment date"><input id="actual-date" {...dateProps} min={plan.asOf} max={todayString()} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></Field>
    <p className="text-xs leading-5 text-[var(--muted)]">Use the interest portion from your lender. The remaining amount reduces principal. Today’s recorded payment replaces that debt’s scheduled payment today. Remove an incorrect record and enter it again.</p>
    {error && <p className="field-error" role="alert">{error}</p>}
    <div className="flex gap-4"><button className="button button-primary" type="submit">Record payment</button><button className="text-button" type="button" onClick={onCancel}>Cancel</button></div>
  </form>;
}
