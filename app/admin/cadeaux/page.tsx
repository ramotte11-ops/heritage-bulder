import { notFound } from "next/navigation";
import { parsePageNumber } from "@/lib/admin/premium-gifts";
import { loadPremiumGifts } from "@/lib/admin/premium-gifts-session";
import { AdminShell } from "../_components/AdminShell";
import { ReadingNotice } from "../_components/ReadingNotice";
import { GiftFigures, GiftHistory } from "./GiftHistory";
import { OfferGift } from "./OfferGift";
import styles from "./page.module.css";

/** Mission 12-C.5 — same gate and same 404 as the rest of the administration. */
export const dynamic = "force-dynamic";

export default async function AdminGiftsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { page } = await searchParams;
  const outcome = await loadPremiumGifts(parsePageNumber(page));
  if (outcome.status === "denied") notFound();
  const gifts = outcome.status === "ready" ? outcome.value : null;

  return (
    <AdminShell current="/admin/cadeaux" title="Cadeaux Premium">
      <div className={styles.flow}>
        <div>{gifts ? <GiftFigures gifts={gifts} /> : <ReadingNotice status={outcome.status as "unavailable" | "error"} />}</div>
        {/* Always at the same place: a failed refresh must not take a displayed key away. */}
        <OfferGift open={gifts?.open ?? false} months={gifts?.months ?? 0} />
        {gifts ? <GiftHistory gifts={gifts} /> : null}
      </div>
    </AdminShell>
  );
}
