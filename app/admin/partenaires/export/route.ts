import { loadPartnerExport } from "@/lib/admin/partners-session";
import { accountingCsv } from "@/lib/partners/accounting-csv";
import { isDay, UUID } from "@/lib/partners/admin-input";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

/** INFLUENCE-01 — export comptable, réservé à l'administration. Lecture seule ; aucune donnée d'une famille. */
export async function GET(request: Request): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const from = query.get("from");
  const to = query.get("to");
  const partner = query.get("partner");
  // La garde d'abord : un visiteur ne distingue pas une mauvaise demande.
  const valid = isDay(from) && isDay(to) && from <= to && (partner === null || UUID.test(partner));
  const reading = await loadPartnerExport(valid ? from : "1970-01-01", valid ? to : "1970-01-01", valid ? partner : null);
  if (reading.status === "denied") return new Response(null, { status: 404, headers });
  if (!valid) return new Response("Dates invalides.", { status: 400, headers });
  if (reading.status !== "ready") return new Response("Export momentanément indisponible.", { status: 503, headers });
  return new Response(accountingCsv(reading.value), {
    headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="heritage-partenaires-${from}-${to}.csv"` },
  });
}
