import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import { AdminShell } from "../_components/AdminShell";
import { TechnicalWatch, TechnicalWatchLoading } from "./TechnicalWatch";
import { ServicesHealth, ServicesHealthLoading } from "./ServicesHealth";

/** Mission 12-C.3 — same gate and same 404 as the rest of the administration. */
export const dynamic = "force-dynamic";

export default async function AdminHealthPage() {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") notFound();

  return (
    <AdminShell current="/admin/sante" title="Santé de HERITAGE">
      <Suspense fallback={<ServicesHealthLoading />}>
        <ServicesHealth />
      </Suspense>
      <Suspense fallback={<TechnicalWatchLoading />}>
        <TechnicalWatch />
      </Suspense>
    </AdminShell>
  );
}
