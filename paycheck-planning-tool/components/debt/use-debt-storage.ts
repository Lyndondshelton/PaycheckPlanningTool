"use client";

import { useEffect, useRef, useState } from "react";
import { createDebtPlan, debtPlanError, restoreDebtPlan, type DebtPlan } from "@/lib/debt/debt";
import { todayString } from "@/lib/planner/planner";

/** Account-scoped local storage is a temporary adapter, not account/cloud persistence. */
export function useDebtStorage(userId: string) {
  const key = `paycheck-debt:v1:${userId}`;
  const [plan, setPlan] = useState<DebtPlan | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const baseline = useRef<string | null>(null);

  useEffect(() => {
    // Browser storage is read after hydration; unreadable data is never replaced.
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        const raw = localStorage.getItem(key);
        // Upgrade additive fields in memory; preserve the old stored snapshot until a save.
        const restored = raw ? restoreDebtPlan(JSON.parse(raw), todayString()) : createDebtPlan(todayString());
        baseline.current = raw;
        setPlan(restored); setLoadError("");
      } catch {
        setLoadError("Your browser plan could not be loaded. Stored data has been preserved. Check browser storage permissions, then retry.");
      }
    });
    return () => { active = false; };
  }, [key, attempt]);

  function save(next: DebtPlan) {
    setPlan(next);
    try {
      const error = debtPlanError(next, todayString());
      if (error) throw new Error(error);
      if (localStorage.getItem(key) !== baseline.current) throw new Error("This plan changed in another tab. Copy any unsaved edits, then reload before continuing.");
      const raw = JSON.stringify(next);
      localStorage.setItem(key, raw);
      baseline.current = raw;
      setSaveError("");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save in this browser. Keep this tab open and retry.");
    }
  }

  useEffect(() => {
    if (!saveError) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saveError]);

  return { plan, save, loadError, saveError, retryLoad: () => setAttempt(value => value + 1) };
}
