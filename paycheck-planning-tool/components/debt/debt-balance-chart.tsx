"use client";

import { useId, useMemo, useState, type PointerEvent } from "react";
import { debtChartPoints } from "@/lib/debt/chart";
import type { Debt, DebtStrategy, Projection } from "@/lib/debt/debt";
import { dateValue } from "@/lib/planner/planner";
import { formatDate, money } from "@/lib/formatting/format";

const LEFT = 104, RIGHT = 712, TOP = 22, BOTTOM = 206, WIDTH = 740;
const COLORS = ["#25634c", "#2563eb", "#b45309", "#9333ea", "#be185d", "#0e7490", "#4d7c0f", "#c2410c"];
const axisMoney = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

/** Render the existing projection rather than running a second financial calculation.
 * Pointer exploration and a native range input share the same point selection, giving
 * touch and keyboard users access without thousands of focusable SVG markers.
 */
export function DebtBalanceChart({ projection, opening, startDate, strategy, hasDebts, debts, openingBalances }: {
  projection: Projection; opening: number; startDate: string;
  strategy: DebtStrategy; hasDebts: boolean; debts: Debt[]; openingBalances: Record<string, number>;
}) {
  const id = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const points = useMemo(() => debtChartPoints(startDate, opening, projection, openingBalances), [startDate, opening, projection, openingBalances]);
  const activeIndex = Math.min(selected ?? points.length - 1, points.length - 1);
  const active = points[activeIndex];
  const start = dateValue(startDate);
  const span = dateValue(projection.endDate) - start;
  const high = Math.max(100, ...points.map(point => Math.max(0, ...Object.values(point.balances ?? {}))));
  // A same-day payoff gets a horizontal opening segment and a final vertical drop.
  const xAt = (date: string, index: number) => span === 0
    ? index === 0 ? LEFT : RIGHT
    : LEFT + (dateValue(date) - start) / span * (RIGHT - LEFT);
  const yAt = (balance: number) => BOTTOM - balance / high * (BOTTOM - TOP);
  // Draw each account from engine snapshots; never derive interest a second time in the UI.
  const lineFor = (debtId: string) => points.map((point, index) => span === 0 && index > 0
    ? `H ${RIGHT} V ${yAt(point.balances?.[debtId] ?? 0)}`
    : `${index ? "L" : "M"} ${xAt(point.date, index)} ${yAt(point.balances?.[debtId] ?? 0)}`).join(" ");

  function selectFromPointer(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const target = Math.max(LEFT, Math.min(RIGHT, (event.clientX - rect.left) / rect.width * WIDTH));
    // Binary search keeps exploration responsive even for a 30-year weekly plan.
    let low = 0, upper = points.length - 1;
    while (low < upper) {
      const middle = Math.floor((low + upper) / 2);
      if (xAt(points[middle].date, middle) < target) low = middle + 1;
      else upper = middle;
    }
    const previous = Math.max(0, low - 1);
    setSelected(Math.abs(xAt(points[previous].date, previous) - target) < Math.abs(xAt(points[low].date, low) - target) ? previous : low);
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="rounded-2xl border border-[var(--border)] bg-white p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id={`${id}-heading`}>Your debt payoff graph</h2>
      <span className="rounded-full bg-[#f0f5ed] px-3 py-1 text-xs capitalize text-[var(--green)]">{strategy} strategy</span>
    </div>
    {
      !hasDebts ? <p className="mt-5 text-sm text-[var(--muted)]">Add a debt to see your projected balance over time.</p> : <>
      <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
        Each line shows one debt, including accrued interest, from today through {projection.payoffDate ? "payoff" : "the projection limit"}. Select debt names below to show or hide their lines.
      </p>
      <div className="mt-5 overflow-x-auto">
        <svg viewBox="0 0 740 250" className="block w-full min-w-[560px] text-[var(--muted)]" role="img"
          aria-labelledby={`${id}-title ${id}-description`} onPointerMove={selectFromPointer} onPointerDown={selectFromPointer}>
          <title id={`${id}-title`}>Projected debt balance with the {strategy} strategy</title>
          <desc id={`${id}-description`}>
            Starting at {money(opening)} on {formatDate(startDate, true)} and ending at {money(projection.remaining)} on {formatDate(projection.endDate, true)}.
            Lines connect balances on payment dates. Use the date slider below to explore exact values. The payment timeline lists individual payments.
          </desc>
          {
            [high, high / 2, 0].map( (value, index) =>
              <g key={index}>
                <line x1={LEFT} x2={RIGHT} y1={yAt(value)} y2={yAt(value)} stroke="var(--border)" strokeDasharray={index === 2 ? undefined : "4 5"} />
                <text x={LEFT - 12} y={yAt(value) + 4} textAnchor="end" fontSize="14" fill="currentColor">
                  {axisMoney.format(value / 100)}
                </text>
              </g>)
          }
          {debts.map((debt, index) => !hidden.includes(debt.id) && <g key={debt.id}>
            <path d={lineFor(debt.id)} fill="none" stroke={COLORS[index % COLORS.length]} strokeDasharray={index >= COLORS.length ? "6 3" : undefined} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke"><title>{debt.name}</title></path>
            <circle cx={xAt(active.date, activeIndex)} cy={yAt(active.balances?.[debt.id] ?? 0)} r="4" fill={COLORS[index % COLORS.length]} stroke="white" strokeWidth="1.5" />
          </g>)}
          <line x1={xAt(active.date, activeIndex)} x2={xAt(active.date, activeIndex)} y1={TOP} y2={BOTTOM} stroke="var(--green)" strokeDasharray="3 4" opacity="0.5" />
          <text x={LEFT} y="238" fontSize="14" fill="currentColor">
            {formatDate(startDate, true)}
          </text>
          <text x={RIGHT} y="238" textAnchor="end" fontSize="14" fill="currentColor">
            {formatDate(projection.endDate, true)}
          </text>
        </svg>
      </div>
      <ul className="mt-3 grid gap-2 text-xs sm:grid-cols-2" aria-label="Debt lines and estimated payoff dates">{debts.map((debt, index) => <li key={debt.id}>
        <button type="button" aria-pressed={!hidden.includes(debt.id)} onClick={() => setHidden(previous => previous.includes(debt.id) ? previous.filter(id => id !== debt.id) : [...previous, debt.id])} className={`w-full rounded-lg border border-[var(--border)] p-3 text-left ${hidden.includes(debt.id) ? "opacity-50" : ""}`}>
          <span style={{ color: COLORS[index % COLORS.length] }} aria-hidden="true">━ </span><strong className="break-words">{debt.name}</strong>: {money(active.balances?.[debt.id] ?? 0)}
          <span className="mt-1 block text-[var(--muted)]">Estimated payoff: {projection.payoffDates[debt.id] ? formatDate(projection.payoffDates[debt.id]!, true) : "Beyond projection limit"}</span>
        </button>
      </li>)}</ul>
      <div className="mt-3 rounded-lg bg-[#f6f7f3] p-3 text-xs leading-6" aria-live="polite" aria-atomic="true">
        <p>
          <strong>{formatDate(active.date, true)}</strong> · {active.kind === "opening" ? "Before today’s planned payments" : active.kind === "ending" ? "Projection ending balance" : "After planned activity"}
        </p>
        <p>
          Remaining <strong>{money(active.balance)}</strong>{active.kind === "payment" && <> · Payment {money(active.paid)} · Interest paid {money(active.interest)}{active.freed > 0 && <> · Freed {money(active.freed)}</>}</>}
        </p>
      </div>
      {
        points.length > 1 &&
          <div className="mt-4">
            <label htmlFor={`${id}-date`} className="block text-xs font-semibold">Explore projected dates</label>
            <input id={`${id}-date`} type="range" min="0" max={points.length - 1} step="1" value={activeIndex}
              aria-valuetext={`${formatDate(active.date, true)}, 
              ${active.kind === "opening" ? "opening" : active.kind === "payment" ? "after payment" : "ending"} balance ${money(active.balance)}`}
              onChange={event => setSelected(Number(event.target.value))} className="mt-2 w-full accent-[var(--green)]" />
          </div>
      }
      <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
        Hover, tap, or use the slider’s arrow keys to explore. Lines connect projected payment-date balances; interest may accrue between dates.
        {projection.payoffDate ? `Projected debt-free date: ${formatDate(projection.payoffDate, true)}.` : "This plan does not reach zero within the projection limit."}
      </p>
    </>}
  </section>
  );
}
