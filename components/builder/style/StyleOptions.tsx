"use client";

import type { ArtisticIdentity } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import styles from "./style.module.css";

/** One choice among a few, as real radio buttons. */
export function StyleOptions<Id extends string>({
  legend,
  name,
  value,
  options,
  disabled = false,
  onChange,
}: {
  legend: string;
  name: string;
  value: Id;
  options: readonly { id: Id; label: string }[];
  disabled?: boolean;
  onChange: (id: Id) => void;
}) {
  return (
    <fieldset className={styles.options} disabled={disabled}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.optionList}>
        {options.map(({ id, label }) => (
          <label key={id} className={styles.option}>
            <input type="radio" className={styles.optionInput} name={name} value={id} checked={value === id} onChange={() => onChange(id)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Clair / Sombre: only where the catalogue ships both. */
export function AmbianceChoice({
  language,
  identity,
  value,
  disabled,
  onChange,
}: {
  language: Language;
  identity: ArtisticIdentity;
  value: SkinVariant;
  disabled?: boolean;
  onChange: (variant: SkinVariant) => void;
}) {
  if (identity.ambiances.length < 2) return null;
  return (
    <StyleOptions
      legend={translate(language, "preview.ambiance")}
      name="style-ambiance"
      value={value}
      disabled={disabled}
      options={identity.ambiances.map((id) => ({
        id,
        label: translate(language, id === "light" ? "hero.ambianceLight" : "hero.ambianceDark"),
      }))}
      onChange={onChange}
    />
  );
}
