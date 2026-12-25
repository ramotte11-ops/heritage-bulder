import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { verifyAdminCapability, type VerifiedAdmin } from "@/lib/admin/commerce-access";
import {
  COMMERCE_PRICE_MANAGE_CAPABILITY, listPriceVersions, priceErrorMessage, readActivePrice, readPriceChange,
  type AdminPriceChangeView, type AdminPriceVersionView,
} from "@/lib/admin/price-access";
import type { PriceNextStep, PriceVersionState } from "@/lib/commerce/pricing/price-registry";
import { EnvironmentBadge, Facts, Notice, SALES_ROOT, SalesShell, SalesTable } from "../components";
import { denySales } from "../denied";
import { date, money, uuid } from "../display";
import type { SearchParameters } from "../query";
import styles from "../page.module.css";
import { allowedChangeOperations, sealIntent, type Operation } from "./intent";
import { TariffForm } from "./tariff-form";

export const dynamic = "force-dynamic";

const path = SALES_ROOT + "/tarification";
const PAGE_SIZE = 20;
const CURSOR_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

const states: Readonly<Record<PriceVersionState, string>> = {
  prepared: "Préparé",
  provider_pending: "Vérification en cours",
  provider_unknown: "Vérification interrompue",
  verified: "Vérifié",
  activating: "Activation interrompue ou en cours",
  active: "En vigueur",
  retired: "Ancien tarif",
  failed: "Modification refusée",
  abandoned: "Abandonné",
};

const sources = {
  create: "Nouveau montant",
  reuse: "Retour à un ancien tarif",
  adopt: "Amorçage ou rapprochement",
} as const;

const nextSteps: Readonly<Record<PriceNextStep, string>> = {
  create_at_provider: "Préparation du tarif à poursuivre",
  verify_at_provider: "Vérification du tarif à poursuivre",
  confirm_provider_result: "Résultat de vérification à confirmer",
  reconcile_provider: "Vérification complémentaire nécessaire",
  verify_again: "Nouvelle vérification requise",
  confirm_activation: "Confirmation du tarif requise",
  resume_activation: "Activation à reprendre ou à annuler",
  none: "Changement terminé",
};

function versionPath(id: string) {
  return path + "?" + new URLSearchParams({ version: id });
}

function cursorOf(after: unknown, key: unknown) {
  const id = uuid(key);
  if (!id || typeof after !== "string" || !CURSOR_DATE.test(after) || !Number.isFinite(Date.parse(after))) return null;
  return { afterCreatedAt: after, afterId: id };
}

function historyPath(cursor?: { afterCreatedAt: string; afterId: string }) {
  const query = new URLSearchParams({ historique: "1" });
  if (cursor) {
    query.set("apres", cursor.afterCreatedAt);
    query.set("id", cursor.afterId);
  }
  return path + "?" + query;
}

function isOpen({ state }: AdminPriceVersionView) {
  return state === "prepared" || state === "provider_pending" || state === "provider_unknown"
    || state === "verified" || state === "activating";
}

function Workspace({ children }: { children: ReactNode }) {
  return (
    <SalesShell section="tarification">
      <EnvironmentBadge />
      <nav className={styles.actions} aria-label="Navigation tarifaire">
        <a href={path}>Tarif en vigueur</a>
        <a href={historyPath()}>Historique des tarifs</a>
        <a href={path + "/instantanes"}>Instantanés des commandes</a>
      </nav>
      {children}
    </SalesShell>
  );
}

function ChangeActions({ admin, detail }: { admin: VerifiedAdmin; detail: AdminPriceChangeView }) {
  const { change } = detail;
  const { versionId } = change;
  const token = (operation: Operation) => sealIntent(admin, { type: "operation", operation });
  return allowedChangeOperations(detail).map((kind) => {
    switch (kind) {
      case "verify":
        return <TariffForm key={kind} token={token({ kind, versionId })} label="Relancer la vérification" />;
      case "confirm":
        return <TariffForm key={change.confirmation} token={token({ kind, versionId, confirmation: change.confirmation! })}
          label="Activer ce tarif"
          confirmation="Je confirme le nouveau montant TTC pour les prochaines commandes." />;
      case "resume":
        return <TariffForm key={kind} token={token({ kind, versionId })} label="Reprendre l’activation" />;
      case "cancel":
        return <TariffForm key={kind} token={token({ kind, versionId })} label="Annuler l’activation"
          confirmation="Je confirme l’annulation de cette activation." secondary />;
      case "abandon":
        return <TariffForm key={kind} token={token({ kind, versionId })} label="Abandonner ce changement"
          confirmation="Je confirme l’abandon de cette modification." secondary />;
      case "reuse":
        return <TariffForm key={kind} token={token({ kind, versionId, amountMinor: change.amountMinor, requestId: randomUUID() })}
          label="Préparer le retour à ce tarif" />;
    }
  });
}

function Change({ detail, admin, activeId }: { detail: AdminPriceChangeView; admin: VerifiedAdmin; activeId?: string }) {
  const { change, nextStep } = detail;
  return (
    <section className={styles.notice}>
      <h2>{nextStep === "confirm_activation" ? "Confirmer le tarif"
        : change.state === "active" && change.versionId === activeId ? "Tarif activé"
        : isOpen(change) ? "Changement en cours" : "Détail du changement"}</h2>
      <Facts items={[
        [nextStep === "confirm_activation" ? "Nouveau tarif" : "Montant de cette version", money(change.amountMinor, change.currency) + " TTC"],
        ["État", states[change.state]],
        ["Nature de la décision", sources[change.source]],
        ["Tarif précédent", change.previousAmountMinor === null ? "Aucun précédent" : money(change.previousAmountMinor, change.currency) + " TTC"],
        ["Création (heure de Paris)", date(change.createdAt)],
        ["Activation (heure de Paris)", change.activatedAt ? date(change.activatedAt) : "Pas encore activé"],
      ]} />
      {isOpen(change) && <p>{nextSteps[nextStep]}. Le nouveau montant s’applique aux nouvelles commandes après activation.</p>}
      {change.failureCode && <p>{priceErrorMessage(change.failureCode)}</p>}
      <ChangeActions detail={detail} admin={admin} />
    </section>
  );
}

function History({ items, next }: {
  items: AdminPriceVersionView[];
  next: { afterCreatedAt: string; afterId: string } | null;
}) {
  if (!items.length) return <Notice title="Aucun tarif historique">Cette page du registre ne contient aucune version.</Notice>;
  return (
    <>
      <SalesTable title="Historique des tarifs" headings={[
        "Tarif TTC", "État", "Création (heure de Paris)", "Activation (heure de Paris)", "Tarif précédent", "Auteur",
      ]} lines={items.map((item) => [
        <a key={item.versionId} href={versionPath(item.versionId)} style={{ whiteSpace: "nowrap" }}>{money(item.amountMinor, item.currency)} TTC</a>,
        states[item.state],
        date(item.createdAt),
        item.activatedAt ? date(item.activatedAt) : "—",
        item.previousAmountMinor === null ? "—" : money(item.previousAmountMinor, item.currency) + " TTC",
        "Administration HERITAGE",
      ])} />
      {next && <nav className={styles.actions} aria-label="Pagination"><a href={historyPath(next)}>Page suivante</a></nav>}
    </>
  );
}

export default async function PricingPage({ searchParams }: { searchParams?: Promise<SearchParameters> } = {}) {
  const active = await readActivePrice();
  if (active.status === "denied") return denySales();
  if (active.status !== "ok") {
    return <SalesShell section="tarification"><Notice title="Tarification indisponible">{active.message}</Notice></SalesShell>;
  }

  const query = (await searchParams) ?? {};
  const history = query.historique === "1";
  const version = uuid(query.version);
  const cursor = cursorOf(query.apres, query.id);
  if ((query.version !== undefined && (!version || history))
    || ((query.apres !== undefined || query.id !== undefined) && (!history || !cursor))) {
    return <Workspace><Notice title="Consultation invalide">Ouvrez une version ou une page depuis l’historique.</Notice></Workspace>;
  }

  const gate = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  if (gate.status === "denied") return denySales();
  if (gate.status !== "granted") {
    return <SalesShell section="tarification"><Notice title="Consultation suspendue">{priceErrorMessage(gate.status)}</Notice></SalesShell>;
  }
  const { admin } = gate;
  let details: ReactNode;
  if (version) {
    const result = await readPriceChange(version);
    if (result.status === "denied") return denySales();
    if (result.status === "recovery_locked") {
      return <SalesShell section="tarification"><Notice title="Consultation suspendue">{result.message}</Notice></SalesShell>;
    }
    details = result.status === "ok" ? <Change key={version} detail={result.data} admin={admin} activeId={active.data?.versionId} />
      : <Notice title="Changement indisponible">{result.message}</Notice>;
  } else {
    const result = await listPriceVersions(PAGE_SIZE, cursor);
    if (result.status === "denied") return denySales();
    if (result.status === "recovery_locked") {
      return <SalesShell section="tarification"><Notice title="Consultation suspendue">{result.message}</Notice></SalesShell>;
    }
    if (result.status !== "ok") {
      details = <Notice title="Historique indisponible">{result.message}</Notice>;
    } else if (history) {
      details = <History items={result.data.items} next={result.data.nextCursor} />;
    } else {
      const open = result.data.items.find(isOpen);
      details = open && (
        <section className={styles.notice}>
          <h2>Changement en cours</h2>
          <p>{money(open.amountMinor, open.currency)} TTC · {states[open.state]}</p>
          <div className={styles.actions}><a href={versionPath(open.versionId)}>Consulter le changement</a></div>
        </section>
      );
      if (!open) {
        const token = (operation: Operation) => sealIntent(admin, { type: "operation", operation });
        details = active.data ? (
          <section className={styles.notice}>
            <h2>Préparer un nouveau tarif</h2>
            <p>Le tarif en vigueur reste applicable jusqu’à la confirmation et l’activation du nouveau montant.</p>
            <TariffForm amount label="Préparer et vérifier" token={token({ kind: "prepare", requestId: randomUUID() })} />
          </section>
        ) : (
          <section className={styles.notice}>
            <h2>Initialiser le registre</h2>
            <p>Préparez l’inscription du tarif déjà désigné pour les nouvelles commandes. Vous pourrez le vérifier avant de le confirmer.</p>
            <TariffForm label="Préparer le tarif désigné" token={token({ kind: "adopt", requestId: randomUUID() })} />
          </section>
        );
      }
    }
  }

  return (
    <Workspace>
      {active.data ? (
        <section className={styles.notice}>
          <h2>Tarif actuellement en vigueur</h2>
          <p className={styles.price}>{money(active.data.amountMinor, active.data.currency)} TTC</p>
          <p>Paiement unique. Montant enregistré pour les nouvelles commandes.</p>
        </section>
      ) : <Notice title="Tarif courant absent">Le registre ne contient aucun tarif en vigueur.</Notice>}
      {details}
      {!version && !history && active.data && <section className={styles.notice}>
        <h2>Contrôler le tarif appliqué</h2>
        <TariffForm label="Vérifier la cohérence du tarif" secondary
          token={sealIntent(admin, { type: "operation", operation: { kind: "inspect" } })} />
      </section>}
    </Workspace>
  );
}
