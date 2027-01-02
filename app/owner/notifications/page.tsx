import Link from "@/components/navigation/IntentLink";
import { redirect } from "next/navigation";
import { BackIcon } from "@/components/owner/FamilyIcons";
import { FamilyShell } from "@/components/owner/FamilyShell";
import styles from "@/components/owner/FamilySpace.module.css";
import { NotificationRhythmForm } from "@/components/owner/sharing/NotificationRhythmForm";
import { isLanguage } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { isNotificationRhythm, type NotificationRhythm } from "@/lib/owner/notification-rhythm";
import { NOTIFICATIONS_PATH } from "@/lib/owner/sharing-paths";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { saveNotificationRhythmAction } from "./actions";

/** 09-Q — « Mes notifications »: one choice for the whole account. */
export const dynamic = "force-dynamic";

/** `null` when it cannot be read: a default is never shown as the family's choice. */
async function readRhythm(ownerId: string): Promise<NotificationRhythm | null> {
  try {
    const { data, error } = await createServiceRoleSupabaseClient().rpc("read_family_digest_rhythm_v1", { p_owner_id: ownerId });
    if (error) throw error;
    return isNotificationRhythm(data) ? data : null;
  } catch (error) {
    console.error("Notification rhythm unavailable:", error instanceof Error ? error.message : "read failed");
    return null;
  }
}

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ langue?: string | string[] }> }) {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect(`/login?next=${NOTIFICATIONS_PATH}`);

  const { langue } = await searchParams;
  const asked = typeof langue === "string" && isLanguage(langue) ? langue : null;
  const tributes = space.status === "ready" ? space.tributes : [];
  const language = asked ?? tributes.find((tribute) => tribute.language !== null)?.language ?? "fr";
  const spaceHref = asked ? `/owner?langue=${asked}` : "/owner";
  // Without a tribute there is nothing to hear about, and maybe no Owner yet.
  if (space.status === "none") redirect(spaceHref);

  const rhythm = space.status === "ready" && space.actor.audience === "owner" ? await readRhythm(space.actor.owner.id) : null;

  return (
    <FamilyShell language={language} email={space.email} title={translate(language, "notifications.title")} homeHref={spaceHref}>
      <p className={styles.back}>
        <Link href={spaceHref} className={styles.textLink}>
          <BackIcon className={styles.textLinkIcon} />
          {translate(language, "owner.backToSpace")}
        </Link>
      </p>
      {rhythm === null ? (
        <p className={styles.subtitle} role="alert">{translate(language, "notifications.unavailable")}</p>
      ) : (
        <NotificationRhythmForm language={language} rhythm={rhythm} save={saveNotificationRhythmAction} />
      )}
    </FamilyShell>
  );
}
