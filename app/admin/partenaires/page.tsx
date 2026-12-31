import { notFound } from "next/navigation";
import { loadPartners } from "@/lib/admin/partners-session";
import { AdminShell } from "../_components/AdminShell";
import { ReadingNotice } from "../_components/ReadingNotice";
import { PartnersOverviewView } from "./PartnerViews";
import { parisToday, partnerActions } from "./views";

export const dynamic = "force-dynamic";

/** INFLUENCE-01 — vue d'ensemble du programme de partenariats. */
export default async function PartnersPage() {
  const reading = await loadPartners();
  if (reading.status === "denied") notFound();
  return (
    <AdminShell current="/admin/partenaires" title="Partenaires">
      {reading.status === "ready" ? <PartnersOverviewView {...reading.value} today={parisToday()} actions={partnerActions} /> : <ReadingNotice status={reading.status} />}
    </AdminShell>
  );
}
