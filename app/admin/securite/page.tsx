import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireAdminForRequest } from "@/lib/admin/admin-session";
import { FACTOR_NAMES, readSecurityState, type SecurityState } from "@/lib/admin/second-factor";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { AdminShell } from "../_components/AdminShell";
import { Notice } from "../ventes/components";
import { date } from "../ventes/display";
import sales from "../ventes/page.module.css";
import styles from "./page.module.css";
import { SecurityForm } from "./security-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

function Devices({ state }: { state: SecurityState }) {
  const { factors, recent } = state;
  return (
    <section className={sales.notice}>
      <h2>Vos appareils</h2>
      {factors.length < FACTOR_NAMES.length && (
        <p><strong>Ajoutez un appareil de secours.</strong> En cas de perte du téléphone, vous garderez ainsi l’accès. Choisissez un second appareil, rangé ailleurs.</p>
      )}
      {factors.map(({ id, name, createdAt }) => (
        <div key={id} className={styles.device}>
          <h3>{name}</h3>
          <p>Ajouté le {date(createdAt)}</p>
          {recent && factors.length > 1 && (
            <SecurityForm op="remove" factor={id} label="Retirer cet appareil"
              confirmation="Je confirme : cet appareil ne permettra plus de me connecter." />
          )}
        </div>
      ))}
      {recent
        ? factors.length < FACTOR_NAMES.length && <SecurityForm op="enroll" label="Ajouter un appareil de secours" />
        : <><p>Pour ajouter ou retirer un appareil, confirmez avec un nouveau code.</p><SecurityForm op="verify" label="Vérifier mon identité" manage /></>}
    </section>
  );
}

export default async function AdminSecurityPage() {
  if ((await requireAdminForRequest()).status !== "granted") notFound();
  const { auth } = await createServerSupabaseClient();
  const state = await readSecurityState(auth);

  return (
    <AdminShell current="/admin/securite" title="Sécurité">
      <div className={sales.flow}>
        {state === null ? (
          <Notice title="Vérification indisponible">Rechargez la page dans quelques instants.</Notice>
        ) : state.factors.length === 0 ? (
          <section className={sales.notice}>
            <h2>Activer la double authentification</h2>
            <p>Un code sur votre téléphone, en plus de votre mot de passe, protège les ventes et les tarifs. Installez d’abord une application d’authentification.</p>
            <SecurityForm op="enroll" label="Commencer" />
          </section>
        ) : !state.elevated ? (
          <section className={sales.notice}>
            <h2>Saisir votre code</h2>
            <p>Ouvrez votre application d’authentification, sur votre appareil principal ou de secours.</p>
            <SecurityForm op="verify" label="Continuer" />
          </section>
        ) : (
          <>
            {state.salesAccess ? (
              <section className={sales.notice}>
                <h2>Identité vérifiée</h2>
                <p>Vous pouvez consulter les ventes et gérer le tarif.</p>
                <div className={sales.actions}><a href="/admin/ventes">Ouvrir les ventes</a></div>
              </section>
            ) : (
              <Notice title="Droits à attribuer">Votre double authentification est active. L’accès aux ventes et aux tarifs doit encore être attribué à votre compte.</Notice>
            )}
            <Devices state={state} />
          </>
        )}
      </div>
    </AdminShell>
  );
}
