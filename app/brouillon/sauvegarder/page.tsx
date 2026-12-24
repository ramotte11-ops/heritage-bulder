import { BuilderBrand } from "@/components/builder/BuilderChrome";
import { DurableSaveForm } from "@/components/builder/transfer/DurableSaveForm";
import { WaitingLink } from "@/components/builder/WaitingLink";
import { GuestDraftTransfer } from "@/components/builder/transfer/GuestDraftTransfer";
import {
  durableSaveLanguage,
} from "@/components/builder/transfer/durable-save-language";
import styles from "@/components/builder/transfer/DurableSave.module.css";
import { GUEST_CREATION_HREF, SPACE_CREATION_HREF } from "@/lib/guest-draft/guest-entry";
import { translate } from "@/lib/i18n/translate";
import { getAuthenticatedUser } from "@/lib/supabase/session";

/**
 * QG 008 Lot 2 — « Enregistrer votre hommage » : the e-mail step.
 *
 *   /brouillon/sauvegarder?langue=fr
 *
 * QG 017: a family already signed in stays on this page and sees the
 * connected address plus the read-only save preview before any new transfer.
 */
export default async function DurableSavePage({
  searchParams,
}: {
  searchParams: Promise<{ langue?: string | string[]; espace?: string | string[] }>;
}) {
  const params = await searchParams;
  const language = durableSaveLanguage(params.langue);
  // UX-F (F09) — the draft comes from the account's own workshop.
  const fromSpace = params.espace === "1";
  const user = await getAuthenticatedUser();

  return (
    <main className={styles.main} lang={language}>
      <BuilderBrand />
      <h1 className={styles.title}>{translate(language, "durableSave.title")}</h1>
      {user ? (
        <GuestDraftTransfer account={user.id} fromSpace={fromSpace} accountEmail={user.email ?? ""} fallbackLanguage={language} />
      ) : (
        <>
          <p className={styles.text}>{translate(language, "durableSave.intro")}</p>
          <p className={styles.text}><strong>{translate(language, "durableSave.sameBrowser")}</strong></p>
          <DurableSaveForm language={language} next={fromSpace ? SPACE_CREATION_HREF : undefined} />
        </>
      )}
      <div className={styles.actions}>
        <WaitingLink className={styles.secondary} href={fromSpace ? SPACE_CREATION_HREF : GUEST_CREATION_HREF} pendingLabel={translate(language, "common.pleaseWait")}>
          {translate(language, "durableSave.backToBuilder")}
        </WaitingLink>
      </div>
    </main>
  );
}
