import { Suspense } from "react";
import { redirect } from "next/navigation";
import { DebtPlanner } from "@/components/debt/debt-planner";
import { SessionLoading } from "@/components/login/session-loading";
import { getSession } from "@/lib/auth/session";

// Reuse the planner's session boundary; debt data stays in the browser for now.
async function ProtectedDebtPlanner() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <DebtPlanner key={session.user.id} userId={session.user.id} />;
}

export default function DebtPage() {
  return <Suspense fallback={<SessionLoading />}><ProtectedDebtPlanner /></Suspense>;
}
