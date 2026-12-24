import type { ReactNode } from "react";
import { notFound, unstable_rethrow } from "next/navigation";
import {
  requireAdminForRequest,
  runAdminSupportSearch,
} from "@/lib/admin/admin-session";
import {
  parseAdminSupportQueryKind,
  type AdminSupportQueryKind,
  type AdminSupportRecord,
  type EntitlementSupportView,
} from "@/lib/admin/support-search";
import { effectiveVariant, isCollectionId } from "@/config/skins";
import type { MemorialSupportSummary, OwnerSupportSummary } from "@/types/admin-support";
import { EntitlementActions } from "@/components/admin/EntitlementActions";
import { EtsyOrderProvision } from "@/components/admin/EtsyOrderProvision";
import { AdminShell } from "./_components/AdminShell";
import { formatDate } from "./_components/format-date";
import {
  CONTEXT_LABELS,
  LANGUAGE_LABELS,
  LEVEL_LABELS,
  MALFORMED_MESSAGES,
  NOT_FOUND_HINTS,
  PUBLICATION_LABELS,
  QUERY_LABELS,
  RIGHT_LABELS,
  SKIN_LABELS,
  SOURCE_LABELS,
  VARIANT_LABELS,
} from "./support-labels";
import styles from "./page.module.css";

/**
 * Mission 015A — the HERITAGE staff support console: a read-only search,
 * deliberately plain, so support can answer "what is the state of this
 * family's right?" without opening the Supabase dashboard. Mission 015B
 * adds the only mutations this page will ever offer — replace/invalidate
 * an activation key, revoke an `available` right — each one gated and
 * audited server-side (lib/admin/admin-session.ts). It is not a product
 * surface and no family ever sees it.
 *
 * ## Why `notFound()` rather than a redirect to /login
 *
 * A visitor, an ordinary signed-in user and an owner with fifty
 * memorials all get the same 404. Redirecting to /login, or showing
 * "administrators only", would confirm to anybody who guessed the URL
 * that an Admin area exists here — and turn this page into a way to
 * test whether an account happens to be staff. Staff know to sign in
 * first; nobody else learns anything.
 *
 * ## Search is a GET; mutations are Server Actions
 *
 * A lookup reads and changes nothing, so it is a query string, not a
 * Server Action. That keeps the page linkable (a ticket can carry the
 * exact query a colleague ran). The three Mission 015B mutations are the
 * opposite: each is a POST-shaped Server Action
 * (app/admin/actions.ts), rendered only where an entitlement's own
 * status actually permits it (components/admin/EntitlementActions.tsx).
 *
 * ## Every submitted search gets an answer (12-REC-02-B)
 *
 * Blank, repeated, malformed, unmatched or failed: each has its own
 * message, shown right under the form. A failed read says so and is never
 * worded as "no result"; its log line carries no searched value.
 *
 * `dynamic = "force-dynamic"` because the answer depends on who is
 * asking: a cached render of this page would be a cached render of
 * somebody's support record.
 */
export const dynamic = "force-dynamic";

type SearchParam = string | string[] | undefined;

type Outcome =
  | { status: "found"; record: AdminSupportRecord }
  | { status: "message"; tone: "info" | "alert"; title: string; detail?: string };

function alertMessage(title: string, detail?: string): Outcome {
  return { status: "message", tone: "alert", title, detail };
}

/** `null` only for the initial load, when nothing has been submitted. */
async function resolveOutcome(rawKind: SearchParam, q: SearchParam): Promise<Outcome | null> {
  if (rawKind === undefined && q === undefined) return null;

  // An absent `kind` is the form's own default. A present one must name a
  // supported mode: an unrecognised one is refused, never silently re-run
  // as a search nobody asked for.
  const kind = rawKind === undefined ? "ownerEmail" : parseAdminSupportQueryKind(rawKind);
  if (kind === null) return alertMessage("Ce type de recherche n’est pas valide.");
  if (Array.isArray(q)) {
    return alertMessage("Une seule valeur peut être recherchée à la fois.");
  }
  if (q === undefined || q.trim() === "") {
    return alertMessage("Saisissez une valeur à rechercher.");
  }

  let outcome: Awaited<ReturnType<typeof runAdminSupportSearch>>;
  try {
    outcome = await runAdminSupportSearch({ kind, value: q });
  } catch (error) {
    unstable_rethrow(error);
    // The code only: a database message can quote the searched value.
    const code = (error as { code?: unknown } | null)?.code;
    console.error("Admin support search failed:", kind, typeof code === "string" ? code : "no code");
    return alertMessage(
      "La recherche est momentanément indisponible.",
      "Aucune conclusion ne peut être tirée sur ce dossier. Réessayez dans quelques instants.",
    );
  }

  // Unreachable in practice, since the page gate already ran, but the
  // service refuses on its own account and no record is rendered then.
  if (outcome.status === "denied") return alertMessage("Accès refusé.");

  const { result } = outcome;
  switch (result.status) {
    case "found":
      return result;
    case "notFound":
      return {
        status: "message",
        tone: "info",
        title: "Aucun résultat pour cette recherche.",
        detail: NOT_FOUND_HINTS[kind],
      };
    case "invalidQuery":
      return alertMessage(
        result.reason === "empty" ? "Saisissez une valeur à rechercher." : MALFORMED_MESSAGES[kind],
      );
  }
}

function Field({ label, mono = false, wide = mono, children }: {
  label: string;
  mono?: boolean;
  /** Long unbroken values take the full row on mobile. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={wide ? `${styles.fieldRow} ${styles.wide}` : styles.fieldRow}>
      <dt>{label}</dt>
      <dd className={mono ? styles.mono : undefined}>{children}</dd>
    </div>
  );
}

function OwnerCard({ owner }: { owner: OwnerSupportSummary | null }) {
  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>Propriétaire</h3>
      {owner ? (
        <>
          <dl className={styles.fields}>
            <Field label="Email" wide>{owner.email}</Field>
            {/* The auth user id itself is never transported this far: the
                repository already reduced it to this boolean (Mission
                011B's "unlinked owner" case), see OwnerSupportSummary. */}
            <Field label="Compte connecté">
              {owner.hasAuthAccount ? "Oui" : "Non, jamais connecté"}
            </Field>
            <Field label="Créé le">{formatDate(owner.createdAt)}</Field>
          </dl>
          <details className={styles.details}>
            <summary>Références techniques</summary>
            <dl className={styles.fields}>
              <Field label="Identifiant du propriétaire" mono>{owner.id}</Field>
            </dl>
          </details>
        </>
      ) : (
        <p className={styles.muted}>Aucun propriétaire : ce droit n’a jamais été activé.</p>
      )}
    </section>
  );
}

function MemorialFields({ memorial }: { memorial: MemorialSupportSummary }) {
  return (
    <dl className={styles.fields}>
      <Field label={isCollectionId(memorial.skin) ? "Collection" : "Identité"}>
        {SKIN_LABELS[memorial.skin]}
      </Field>
      {/* The ambiance really rendered: Épure ships in light only, whatever is stored. */}
      <Field label="Ambiance">
        {VARIANT_LABELS[effectiveVariant(memorial.skin, memorial.skinVariant)]}
      </Field>
      <Field label="Contexte">
        {memorial.editorialContext ? CONTEXT_LABELS[memorial.editorialContext] : "Non choisi"}
      </Field>
      <Field label="Langue">{memorial.language ? LANGUAGE_LABELS[memorial.language] : "Non choisie"}</Field>
      <Field label="Première publication">
        {memorial.firstPublishedAt ? formatDate(memorial.firstPublishedAt) : "Jamais publié"}
      </Field>
      {memorial.visibleUntil ? (
        <Field label="Fin de visibilité">{formatDate(memorial.visibleUntil)}</Field>
      ) : null}
      <Field label="Dernière modification">{formatDate(memorial.updatedAt)}</Field>
    </dl>
  );
}

function EntitlementCard({ entitlement, memorial }: EntitlementSupportView) {
  // The memorial's own level wins: a free tribute can become Premium.
  const level = memorial?.accessLevel ?? entitlement.accessLevel;

  return (
    <section className={styles.card}>
      <h3 className={styles.cardTitle}>
        {memorial ? `Hommage ${SKIN_LABELS[memorial.skin]}` : "Droit sans hommage"}
      </h3>
      <ul className={styles.badges} role="list" aria-label="Statuts">
        <li data-level={level ?? undefined}>{level ? LEVEL_LABELS[level] : "Niveau non renseigné"}</li>
        {memorial ? (
          <li data-publication={memorial.publicationState}>{PUBLICATION_LABELS[memorial.publicationState]}</li>
        ) : null}
        <li>{RIGHT_LABELS[entitlement.status]}</li>
      </ul>

      {memorial ? (
        <MemorialFields memorial={memorial} />
      ) : (
        <p className={styles.muted}>
          {/* A key spent on converting an existing tribute is redeemed, but
              that tribute stays attached to its original right. */}
          {entitlement.status === "redeemed"
            ? "Aucun hommage créé par ce droit. Il a pu servir à passer un hommage existant en Premium."
            : "Aucun hommage : ce droit n’a jamais été activé."}
        </p>
      )}

      <h4 className={styles.subTitle}>Origine du droit</h4>
      <dl className={styles.fields}>
        <Field label="Provenance">{SOURCE_LABELS[entitlement.source]}</Field>
        {entitlement.externalOrderId ? (
          <Field label="Numéro de commande">{entitlement.externalOrderId}</Field>
        ) : null}
        <Field label="Créé le">{formatDate(entitlement.createdAt)}</Field>
        <Field label="Activé le">
          {entitlement.redeemedAt ? formatDate(entitlement.redeemedAt) : "Non activé"}
        </Field>
      </dl>

      <details className={styles.details}>
        <summary>Références techniques</summary>
        <dl className={styles.fields}>
          <Field label="Identifiant du droit" mono>{entitlement.id}</Field>
          <Field label="Offre d’origine" mono>{entitlement.offerId}</Field>
          {memorial ? (
            <>
              <Field label="Identifiant de l’hommage" mono>{memorial.id}</Field>
              <Field label="Type" mono>{memorial.memorialType}</Field>
              <Field label="Adresse publique (slug)" mono>{memorial.slug ?? "Aucune"}</Field>
            </>
          ) : null}
        </dl>
      </details>

      {/* Mission 015B — only ever offers what this right's OWN status
          currently permits; the component itself hides on a non-`available`
          right (see its own docstring). */}
      <EntitlementActions entitlementId={entitlement.id} status={entitlement.status} />
    </section>
  );
}

function countLabel(count: number): string {
  return count === 1 ? "1 dossier trouvé" : `${count} dossiers trouvés`;
}

function Results({ outcome }: { outcome: Outcome }) {
  if (outcome.status === "message") {
    return (
      <div className={styles.message} data-tone={outcome.tone} role={outcome.tone === "alert" ? "alert" : "status"}>
        <p className={styles.messageTitle}>{outcome.title}</p>
        {outcome.detail ? <p>{outcome.detail}</p> : null}
      </div>
    );
  }

  const { owner, entitlements } = outcome.record;

  return (
    <>
      <h2 className={styles.resultsTitle}>
        {entitlements.length === 0 ? "Propriétaire trouvé" : countLabel(entitlements.length)}
      </h2>
      <OwnerCard owner={owner} />
      {entitlements.length === 0 ? (
        <p className={styles.message} role="status">
          Ce propriétaire existe mais ne détient aucun droit.
        </p>
      ) : (
        entitlements.map((view) => <EntitlementCard key={view.entitlement.id} {...view} />)
      )}
    </>
  );
}

export default async function AdminSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string | string[]; q?: string | string[] }>;
}) {
  // The gate runs before anything is read or rendered, and it resolves
  // the session itself — nothing about who is asking comes from the URL.
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") {
    notFound();
  }

  const { kind: rawKind, q } = await searchParams;
  const outcome = await resolveOutcome(rawKind, q);

  return (
    <AdminShell current="/admin" title="Recherche support">
      <div className={styles.flow}>
        {/* The fragment brings the answer into view after the GET, on mobile above all. */}
        <form className={styles.form} method="get" action="/admin#resultats">
          <label className={styles.field}>
            <span>Rechercher par</span>
            {/* Purely a display default for the widget itself: an invalid
                `kind` in the URL still shows a valid selection here, but
                that never feeds back into what was searched. */}
            <select name="kind" defaultValue={parseAdminSupportQueryKind(rawKind) ?? "ownerEmail"}>
              {(Object.keys(QUERY_LABELS) as AdminSupportQueryKind[]).map((option) => (
                <option key={option} value={option}>
                  {QUERY_LABELS[option]}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span>Valeur exacte</span>
            <input
              name="q"
              type="text"
              defaultValue={typeof q === "string" ? q : ""}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="aide-recherche"
            />
          </label>

          <button type="submit">Rechercher</button>

          <p className={styles.hint} id="aide-recherche">
            La recherche porte sur une valeur complète et ne modifie rien. Les textes, photos et
            messages des familles ne sont jamais affichés ici.
          </p>
        </form>

        {outcome ? (
          <section className={styles.results} id="resultats" aria-label="Résultat de la recherche">
            <Results outcome={outcome} />
          </section>
        ) : null}

        {/* Mission 019B — the guest recovery. Rendered inside the same
            Admin gate as everything else on this page: this component is
            never reachable by a non-admin, and the Server Action behind it
            re-checks that on its own account anyway. */}
        <EtsyOrderProvision />
      </div>
    </AdminShell>
  );
}
