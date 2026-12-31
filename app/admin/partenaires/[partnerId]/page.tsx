import { notFound } from "next/navigation";
import { loadPartnerSettings, loadPartnerSheet, SALES_PAGE_SIZE } from "@/lib/admin/partners-session";
import { UUID } from "@/lib/partners/admin-input";
import { getSiteUrl } from "@/lib/supabase/site-url";
import { AdminShell } from "../../_components/AdminShell";
import { ReadingNotice } from "../../_components/ReadingNotice";
import { PartnerSheetView } from "../PartnerViews";
import { pageNumber, parisToday, partnerActions } from "../views";

export const dynamic = "force-dynamic";

export default async function PartnerPage({ params, searchParams }: { params: Promise<{ partnerId: string }>; searchParams: Promise<{ page?: string | string[] }> }) {
  const { partnerId } = await params;
  if (!UUID.test(partnerId)) notFound();
  const page = pageNumber((await searchParams).page);
  const [reading, settings] = await Promise.all([loadPartnerSheet(partnerId, page), loadPartnerSettings()]);
  if (reading.status === "denied" || settings.status === "denied" || (reading.status === "ready" && reading.value === null)) notFound();
  const sheet = reading.status === "ready" ? reading.value : null;
  return (
    <AdminShell current="/admin/partenaires" title={sheet?.partner.display_name ?? "Partenaire"}>
      {sheet && settings.status === "ready"
        ? <PartnerSheetView key={partnerId} sheet={sheet} settings={settings.value} today={parisToday()} site={await getSiteUrl()} page={page} pageSize={SALES_PAGE_SIZE} actions={partnerActions} />
        : <ReadingNotice status={reading.status === "ready" ? (settings.status === "ready" ? "error" : settings.status) : reading.status} />}
    </AdminShell>
  );
}
