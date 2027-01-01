import { resumePath } from "@/lib/builder/guided-flow/resume-welcome";
import type { TributeCardStage } from "@/lib/owner/load-tribute-stages";
import Link from "@/components/navigation/IntentLink";
import { PendingLinkLabel } from "@/components/auth/PendingLinkLabel";
import { heroPhotoPath } from "@/components/builder/preview/hero-photo-path";
import type { Language } from "@/config/languages";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { FamilyTribute, FamilyTributeState } from "@/lib/owner/family-space";
import type { FamilyTributePhoto } from "@/lib/owner/load-tribute-photos";
import type { FamilyCommercePresentation, FamilyCommerceStatus } from "@/lib/commerce/family/family-commerce-types";
import { sharePath } from "@/lib/owner/sharing-paths";
import { ArrowIcon, CheckIcon, PencilIcon, UserIcon } from "./FamilyIcons";
import { TributeVisibilityMenu, type TributeVisibilityControl } from "./TributeVisibilityMenu";
import type { TributeDeletionControl } from "./TributeDeletionDialog";
import styles from "./FamilySpace.module.css";

const STATE_LABELS: Record<FamilyTributeState, TranslationKey> = {
  in_preparation: "owner.stateInPreparation",
  published: "owner.statePublished",
  editing: "owner.stateEditing",
  no_longer_visible: "owner.stateNoLongerVisible",
  voluntarily_withdrawn: "owner.stateWithdrawn",
  kept_private_after_conversion: "owner.stateKeptPrivate",
  archived: "owner.stateArchived",
};

/** Chef 10, 10-C.1-C — ce que la carte dit du paiement (relu en base par la page). */
export type TributeCommerce = Pick<FamilyCommerceStatus, "view" | "presentation" | "canStart">;

const COMMERCE_LABELS: Partial<Record<FamilyCommercePresentation, TranslationKey>> = {
  free: "commerce.planFree",
  not_finalized: "commerce.planFree",
  failed: "commerce.planFailed",
  confirmed: "commerce.planComplete",
  already_complete: "commerce.planComplete",
  verifying: "commerce.planVerifying",
  activation_pending: "commerce.planActivationPending",
  deferred: "commerce.planVerifying",
  review: "commerce.planReview",
};

/**
 * Espace famille — la carte d'un hommage : tirage papier de la photographie
 * du Hero, nom, années, statut réel, actions.
 *
 * Les actions sont les chemins existants, inchangés : `/builder/{id}` (qui
 * ré-autorise à chaque requête) et `/hommage/{slug}` (uniquement quand le
 * serveur a décidé que la page publique répond : `publicSlug`).
 *
 * - en préparation : « Reprendre l'atelier » ;
 * - publié : « Voir l'hommage », puis le lien secondaire « Modifier » ;
 * - autres états : « Reprendre l'atelier », comme aujourd'hui.
 * Sans photographie : un emplacement sobre et « Ajouter la photo », qui ouvre
 * l'écran photo du Builder (`heroPhotoPath`).
 */
export function TributeCard({
  tribute,
  photo,
  language,
  notes,
  visibility,
  deletion,
  commerce,
  premium = null,
  stage = null,
}: {
  tribute: FamilyTribute;
  photo: FamilyTributePhoto | null;
  language: Language;
  /** Discreet real deadlines of this tribute, already worded. */
  notes: readonly { kind: "publish" | "draft"; text: string }[];
  visibility?: TributeVisibilityControl;
  deletion?: TributeDeletionControl;
  /** 10-C.1-C — absent tant que le parcours de paiement n'est pas ouvert. */
  commerce?: TributeCommerce;
  /** T2-UX (UX-05) — Premium, déjà formulé (échéance ou début) ; `null` pour un hommage gratuit. */
  premium?: string | null;
  /** UX-B — a finished preparation, or changes to publish. */
  stage?: TributeCardStage | null;
}) {
  const label: TranslationKey = stage === null ? STATE_LABELS[tribute.state] : `tribute.stage.${stage}`;
  const name = tribute.displayName ?? translate(language, "owner.defaultName");
  const builderPath = `/builder/${encodeURIComponent(tribute.id)}`;
  const published = tribute.state === "published" && tribute.publicSlug !== null;
  // UX-05 / UX-06 — le niveau d'accès, distinct du statut de publication. Pour
  // l'affichage seulement : le serveur refuse toujours une clé sur un Premium.
  const isPremium = premium !== null || (tribute.premium ?? null) !== null;
  const commercePresentation = commerce?.presentation ?? commerce?.view;
  const canManageVisibility = visibility?.operation === "withdraw"
    ? published
    : tribute.state === "voluntarily_withdrawn" || tribute.state === "kept_private_after_conversion";

  return (
    <article className={styles.card} data-tribute={tribute.id} data-tribute-state={tribute.state}>
      {((visibility && canManageVisibility) || deletion) &&
        <TributeVisibilityMenu control={canManageVisibility ? visibility : undefined} deletion={deletion} language={language} name={name}
          restoredLinks={tribute.sharing && { view: `/hommage/${encodeURIComponent(tribute.sharing.publicSlug)}`, share: sharePath(tribute.id) }} />}
      <div className={styles.print}>
        <div className={styles.printPaper}>
          <div className={styles.window}>
            {photo ? (
              // A short-lived signed URL of the private bucket: not a
              // candidate for the image optimizer, exactly like the Hero.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className={photo.frame ? styles.photo : `${styles.photo} ${styles.photoCover}`}
                src={photo.readUrl}
                alt={translateWith(language, "owner.photoAlt", { name })}
                style={
                  photo.frame
                    ? {
                        left: `${photo.frame.leftPercent}%`,
                        top: `${photo.frame.topPercent}%`,
                        width: `${photo.frame.widthPercent}%`,
                        height: `${photo.frame.heightPercent}%`,
                      }
                    : undefined
                }
                decoding="async"
              />
            ) : (
              <div className={styles.noPhoto} data-tribute-no-photo="">
                <UserIcon className={styles.noPhotoIcon} />
                <p className={styles.noPhotoText}>{translate(language, "owner.noPhoto")}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className={styles.body}>
        <h3 className={styles.name}>{name}</h3>
        {tribute.years ? <p className={styles.years}>{tribute.years}</p> : null}

        <p className={styles.badge} data-state={tribute.state} data-tribute-stage={stage ?? undefined}>
          {tribute.state === "published" ? (
            <CheckIcon className={styles.badgeIcon} />
          ) : tribute.state === "in_preparation" || tribute.state === "editing" ? (
            <PencilIcon className={styles.badgeIcon} />
          ) : null}
          {translate(language, label)}
        </p>

        {isPremium ? (
          <p className={styles.premium} data-tribute-premium="">
            <span className={styles.premiumMark}>{translate(language, "owner.premiumMark")}</span>
            {premium ? <span className={styles.premiumTerm}>{premium}</span> : null}
          </p>
        ) : null}

        {/* Pas de second libellé commercial quand la marque Premium le dit déjà. */}
        {commercePresentation && COMMERCE_LABELS[commercePresentation] && !isPremium ? (
          <p className={styles.meta} data-tribute-commerce={commercePresentation}>
            {translate(language, COMMERCE_LABELS[commercePresentation] as TranslationKey)}
          </p>
        ) : null}

        {tribute.state === "kept_private_after_conversion" ? (
          <p className={styles.meta} data-tribute-kept-private="">
            {translate(language, "owner.keptPrivateNote")}
          </p>
        ) : null}

        {notes.map((note) => (
          <p key={note.kind} className={styles.meta} data-free-deadline={note.kind}>
            {note.text}
          </p>
        ))}

        <div className={styles.actions}>
          {published ? (
            <>
              <Link
                href={`/hommage/${encodeURIComponent(tribute.publicSlug as string)}`}
                prefetch={false}
                className={styles.pill}
              >
                {translate(language, "owner.viewTributeShort")}
                <ArrowIcon className={styles.pillIcon} />
              </Link>
              {/* 13-L6 R06 — « Modifier » : un vrai bouton secondaire, à côté de « Voir l'hommage ». */}
              <Link href={resumePath(builderPath)} className={styles.pill} data-tribute-edit="">
                <PendingLinkLabel pendingLabel={translate(language, "owner.openingBuilder")}>
                  <PencilIcon className={styles.pillIcon} />
                  {translate(language, "owner.editTribute")}
                </PendingLinkLabel>
              </Link>
            </>
          ) : (
            <Link href={resumePath(builderPath)} className={`${styles.pill} ${styles.pillPrimary}`}>
              <PendingLinkLabel pendingLabel={translate(language, "owner.openingBuilder")}>
                {translate(language, "owner.resumeBuilder")}
              </PendingLinkLabel>
              <ArrowIcon className={styles.pillIcon} />
            </Link>
          )}
          {published ? (
            <Link href={sharePath(tribute.id)} className={styles.textLink} data-tribute-share="">
              {translate(language, "sharePage.title")}
            </Link>
          ) : null}
          {commerce?.canStart ? (
            <Link
              href={`/owner/hommages/${encodeURIComponent(tribute.id)}/hommage-complet`}
              className={styles.textLink}
              data-tribute-complete-offer=""
            >
              {translate(language, "commerce.discoverComplete")}
            </Link>
          ) : null}
          {tribute.state !== "archived" && !isPremium && commerce?.view !== "confirmed" && commerce?.view !== "already_complete" ? (
            <Link
              href={`/owner/hommages/${encodeURIComponent(tribute.id)}/cle`}
              className={styles.textLink}
              data-tribute-use-key=""
            >
              {translate(language, "commerce.useKey")}
            </Link>
          ) : null}
          {tribute.photo === null ? (
            <Link href={heroPhotoPath(builderPath) as string} className={styles.textLink} data-tribute-add-photo="">
              {translate(language, "owner.addPhoto")}
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}
