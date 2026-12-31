import type { PartnerRecord, PartnerSettings } from "@/lib/partners/types";
import styles from "./page.module.css";

const percent = (basisPoints: number) => String(basisPoints / 100).replace(".", ",");

/** Les champs d'une fiche, à la création comme à la modification. */
export function PartnerFields({ partner, settings }: { partner?: PartnerRecord; settings: PartnerSettings }) {
  return (
    <>
      <div className={styles.grid}>
        <label className={styles.field}>Nom affiché<input name="display_name" maxLength={80} defaultValue={partner?.display_name} autoComplete="off" required /></label>
        <label className={styles.field}>Adresse e-mail de connexion<input name="contact_email" type="email" maxLength={254} defaultValue={partner?.contact_email} autoComplete="off" required /></label>
        <label className={styles.field}>Code promotionnel<input name="code" className={styles.codeInput} maxLength={24} defaultValue={partner?.code} autoComplete="off" autoCapitalize="characters" spellCheck={false} required /></label>
        <label className={styles.field}>Remise pour les familles (%)<input name="discount" inputMode="decimal" defaultValue={percent(partner?.discount_basis_points ?? settings.default_discount_basis_points)} required /></label>
        <label className={styles.field}>Commission du partenaire (%)<input name="commission" inputMode="decimal" defaultValue={percent(partner?.commission_basis_points ?? settings.default_commission_basis_points)} required /></label>
        <label className={styles.field}>Profil public (facultatif)<input name="profile_url" type="url" maxLength={300} placeholder="https://" defaultValue={partner?.profile_url ?? ""} autoComplete="off" /></label>
      </div>
      <fieldset className={styles.choices}>
        <legend>Identité professionnelle</legend>
        <p className={styles.muted}>Réservé aux professionnels déclarés. Nécessaire avant l’activation, pour le contrat et la facturation. Ne demandez ni pièce d’identité, ni coordonnées bancaires.</p>
        <label className={styles.check}><input type="checkbox" name="established_in_france" value="yes" defaultChecked={partner?.established_in_france ?? true} />Activité déclarée en France</label>
        <div className={styles.grid}>
          <label className={styles.field}>Nom ou raison sociale déclarés<input name="legal_name" maxLength={160} defaultValue={partner?.legal_name ?? ""} autoComplete="off" /></label>
          <label className={styles.field}>SIRET, ou numéro d’entreprise à l’étranger<input name="business_id" maxLength={60} defaultValue={partner?.business_id ?? ""} autoComplete="off" /></label>
          <label className={`${styles.field} ${styles.wide}`}>Adresse de facturation<textarea name="billing_address" rows={3} maxLength={400} defaultValue={partner?.billing_address ?? ""} /></label>
        </div>
      </fieldset>
      <details className={styles.more} open={Boolean(partner?.internal_note)}>
        <summary>Note interne</summary>
        <div className={styles.grid}>
          <label className={`${styles.field} ${styles.wide}`}>Jamais montrée au partenaire<textarea name="internal_note" rows={3} maxLength={1000} defaultValue={partner?.internal_note ?? ""} /></label>
        </div>
      </details>
    </>
  );
}
