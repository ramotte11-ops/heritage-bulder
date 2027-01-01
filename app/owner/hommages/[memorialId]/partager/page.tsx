import Link from "@/components/navigation/IntentLink";
import { BackIcon } from "@/components/owner/FamilyIcons";
import { FamilyShell } from "@/components/owner/FamilyShell";
import styles from "@/components/owner/FamilySpace.module.css";
import { TributeSharingPage } from "@/components/owner/sharing/TributeSharingPage";
import { translate } from "@/lib/i18n/translate";
import { loadSharedTribute } from "@/lib/owner/load-shared-tribute";
import { sharePath } from "@/lib/owner/sharing-paths";

/** 09-Q — « Partager mon hommage », permanent: the family finds its address and its QR code here at any time. */
export const dynamic = "force-dynamic";

export default async function ShareTributePage({ params, searchParams }: {
  params: Promise<{ memorialId: string }>;
  searchParams: Promise<{ langue?: string | string[] }>;
}) {
  const { memorialId } = await params;
  const { langue } = await searchParams;
  const { space, tribute, sharing, name, language, spaceHref } = await loadSharedTribute(memorialId, langue, sharePath(memorialId));

  return (
    <FamilyShell language={language} email={space.email} title={translate(language, "sharePage.title")} subtitle={name} homeHref={spaceHref}>
      <p className={styles.back}>
        <Link href={spaceHref} className={styles.textLink}>
          <BackIcon className={styles.textLinkIcon} />
          {translate(language, "owner.backToSpace")}
        </Link>
      </p>
      <TributeSharingPage language={language} memorialId={tribute.id} name={name} sharing={sharing} />
    </FamilyShell>
  );
}
