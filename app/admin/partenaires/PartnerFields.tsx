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
        <label className={styles.field}>Commission sur le HT (%)<input name="commission" inputMode="decimal" defaultValue={percent(partner?.commission_basis_points ?? settings.default_commission_basis_points)} required /></label>
        <label className={styles.field}>Profil public (facultatif)<input name="profile_url" type="url" maxLength={300} placeholder="https://" defaultValue={partner?.profile_url ?? ""} autoComplete="off" /></label>
      </div>
      <details className={styles.more} open={Boolean(partner?.legal_name || partner?.business_id || partner?.billing_address || partner?.internal_note)}>
        <summary>Facturation et note interne</summary>
        <div className={styles.grid}>
          <label className={styles.field}>Raison sociale<input name="legal_name" maxLength={160} defaultValue={partner?.legal_name ?? ""} autoComplete="off" /></label>
          <label className={styles.field}>SIRET ou numéro d’entreprise<input name="business_id" maxLength={60} defaultValue={partner?.business_id ?? ""} autoComplete="off" /></label>
          <label className={`${styles.field} ${styles.wide}`}>Adresse de facturation<textarea name="billing_address" rows={3} maxLength={400} defaultValue={partner?.billing_address ?? ""} /></label>
          <label className={`${styles.field} ${styles.wide}`}>Note interne, jamais montrée au partenaire<textarea name="internal_note" rows={3} maxLength={1000} defaultValue={partner?.internal_note ?? ""} /></label>
        </div>
      </details>
    </>
  );
}
