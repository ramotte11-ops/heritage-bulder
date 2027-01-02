import { notFound } from "next/navigation";
import { loadPartnerSettings } from "@/lib/admin/partners-session";
import { AdminShell } from "../../_components/AdminShell";
import { ReadingNotice } from "../../_components/ReadingNotice";
import { PartnerCreateView } from "../PartnerViews";
import { partnerActions } from "../views";

export const dynamic = "force-dynamic";

export default async function NewPartnerPage() {
  const reading = await loadPartnerSettings();
  if (reading.status === "denied") notFound();
  return (
    <AdminShell current="/admin/partenaires" title="Nouveau partenaire">
      {reading.status === "ready" ? <PartnerCreateView settings={reading.value} actions={partnerActions} /> : <ReadingNotice status={reading.status} />}
    </AdminShell>
  );
}
